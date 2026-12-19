#!/usr/bin/env node
/**
 * Compare the checkpoint store in this checkout with a baseline checkout.
 *
 * Usage:
 *   npm ci
 *   npm run build
 *   git worktree add --detach .tmp/pre-rust 8dd7596
 *   node docs/benchmarks/store.mjs --baseline .tmp/pre-rust
 *
 * Options:
 *   --baseline <path>  Baseline checkout to compare against (required)
 *   --trials <count>   Measured runs per scenario after warmup (default: 5)
 *   --work-dir <path>  Temporary workspace root (default: .tmp/bench)
 *
 * The script bundles each checkout's `src/store/index.ts` with this checkout's
 * esbuild and runs the two implementations in separate Node processes. The
 * current checkout must have its native addon built (`npm run build`).
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SESSION = 'bench-session'
const args = process.argv.slice(2)

if (args[0] === '--worker') {
  await worker(args[1], args[2], Number(args[3]))
} else {
  await main()
}

async function worker(bundlePath, workDir, trials) {
  const { SnapshotStore } = await import(pathToFileURL(bundlePath).href)
  const scenarios = {
    capture: () => captureFirstTouch(SnapshotStore, workDir),
    scan: () => checkpointScan(SnapshotStore, workDir),
    load: () => loadSession(SnapshotStore, workDir),
    restore: () => restoreChanged(SnapshotStore, workDir),
  }
  const results = {}
  for (const [name, run] of Object.entries(scenarios)) {
    await run()
    const runs = []
    for (let i = 0; i < trials; i++) runs.push(await run())
    runs.sort((a, b) => a - b)
    results[name] = { median: runs[Math.floor(runs.length / 2)], runs }
  }
  process.stdout.write(JSON.stringify(results))
}

function filePath(ws, index) {
  return join(ws, `f${String(index).padStart(4, '0')}.txt`)
}

async function makeFiles(ws, count, size, fill = 0x61) {
  const data = Buffer.alloc(size, fill)
  for (let i = 0; i < count; i++) await writeFile(filePath(ws, i), data)
}

async function withStore(Store, workDir, fn) {
  const root = await mkdtemp(join(workDir, 'case-'))
  const ws = join(root, 'ws')
  await mkdir(ws, { recursive: true })
  const store = new Store(join(root, 'store'))
  try {
    return await fn(store, ws)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function captureFirstTouch(Store, workDir) {
  return await withStore(Store, workDir, async (store, ws) => {
    await store.loadSession({ id: SESSION, version: 1, messageIds: ['m0'] })
    await store.createCheckpoints(SESSION, 1, ['m0'])
    await makeFiles(ws, 300, 1024)
    const start = performance.now()
    for (let i = 0; i < 300; i++) await store.captureFirstTouch(SESSION, filePath(ws, i))
    return performance.now() - start
  })
}

async function checkpointScan(Store, workDir) {
  return await withStore(Store, workDir, async (store, ws) => {
    await store.loadSession({ id: SESSION, version: 1, messageIds: ['m0'] })
    await store.createCheckpoints(SESSION, 1, ['m0'])
    await makeFiles(ws, 500, 1024)
    for (let i = 0; i < 500; i++) await store.captureFirstTouch(SESSION, filePath(ws, i))
    const start = performance.now()
    for (let i = 0; i < 20; i++) await store.createCheckpoints(SESSION, 1, [`m${i + 1}`])
    return performance.now() - start
  })
}

async function loadSession(Store, workDir) {
  const ids = ['m0', ...Array.from({ length: 80 }, (_, i) => `m${i + 1}`)]
  return await withStore(Store, workDir, async (store, ws) => {
    await store.loadSession({ id: SESSION, version: 1, messageIds: ids })
    await store.createCheckpoints(SESSION, 1, ['m0'])
    await makeFiles(ws, 200, 512)
    for (let i = 0; i < 200; i++) await store.captureFirstTouch(SESSION, filePath(ws, i))
    await store.createCheckpoints(SESSION, 1, ids.slice(1))
    const start = performance.now()
    for (let i = 0; i < 15; i++) {
      await store.loadSession({ id: SESSION, version: 1, messageIds: ids }, { force: true })
    }
    return performance.now() - start
  })
}

async function restoreChanged(Store, workDir) {
  return await withStore(Store, workDir, async (store, ws) => {
    await store.loadSession({ id: SESSION, version: 1, messageIds: ['m0'] })
    await store.createCheckpoints(SESSION, 1, ['m0'])
    await makeFiles(ws, 100, 64 * 1024)
    for (let i = 0; i < 100; i++) await store.captureFirstTouch(SESSION, filePath(ws, i))
    const changed = Buffer.alloc(64 * 1024, 0x62)
    for (let i = 0; i < 100; i++) await writeFile(filePath(ws, i), changed)
    const start = performance.now()
    const outcome = await store.restoreAfter(SESSION, 'm0')
    const elapsed = performance.now() - start
    if (outcome.restored.length !== 100) {
      throw new Error(`expected 100 restored files, got ${outcome.restored.length}`)
    }
    return elapsed
  })
}

async function bundle(entry, outfile) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2024',
    logLevel: 'silent',
  })
}

function runWorker(bundlePath, workDir, trials) {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), '--worker', bundlePath, workDir, String(trials)],
    { encoding: 'utf8', maxBuffer: 1024 * 1024 },
  )
  if (result.status !== 0) throw new Error(`worker failed: ${result.stderr || result.stdout}`)
  return JSON.parse(result.stdout)
}

async function main() {
  let baseline
  let trials = 5
  let workDir = join(ROOT, '.tmp', 'bench')
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--baseline') baseline = resolve(process.cwd(), args[++i])
    else if (args[i] === '--trials') trials = Number(args[++i])
    else if (args[i] === '--work-dir') workDir = resolve(process.cwd(), args[++i])
    else throw new Error(`unknown argument: ${args[i]}`)
  }
  if (baseline === undefined) {
    throw new Error('usage: node docs/benchmarks/store.mjs --baseline <checkout> [--trials N] [--work-dir path]')
  }
  if (!Number.isInteger(trials) || trials < 1) throw new Error('--trials must be a positive integer')
  if (!existsSync(join(baseline, 'src/store/index.ts'))) {
    throw new Error(`baseline store not found under ${baseline}`)
  }
  if (!existsSync(join(ROOT, 'lib', 'native'))) {
    throw new Error('build the current native addon first: npm run build')
  }

  await mkdir(workDir, { recursive: true })
  await mkdir(join(ROOT, '.tmp'), { recursive: true })
  const runRoot = await mkdtemp(join(workDir, 'run-'))
  const bundleRoot = await mkdtemp(join(ROOT, '.tmp', 'bench-bundle-'))
  try {
    const baselineBundle = join(bundleRoot, 'baseline.mjs')
    const currentBundle = join(bundleRoot, 'current.mjs')
    await bundle(join(baseline, 'src/store/index.ts'), baselineBundle)
    await bundle(join(ROOT, 'src/store/index.ts'), currentBundle)

    const baselineResults = runWorker(baselineBundle, runRoot, trials)
    const currentResults = runWorker(currentBundle, runRoot, trials)
    const labels = {
      capture: 'capture first-touch (300 files x 1 KiB)',
      scan: 'checkpoint scan (500 files x 20)',
      load: 'load session (81 manifests x 200 files x 15)',
      restore: 'restore changed files (100 x 64 KiB)',
    }
    console.log(`baseline: ${baseline}`)
    console.log(`${'scenario'.padEnd(45)} ${'baseline'.padStart(11)} ${'current'.padStart(11)} ${'speedup'.padStart(8)}`)
    for (const key of Object.keys(labels)) {
      const old = baselineResults[key].median
      const current = currentResults[key].median
      console.log(
        `${labels[key].padEnd(45)} ${`${old.toFixed(1)} ms`.padStart(11)} ${`${current.toFixed(1)} ms`.padStart(11)} ${`${(old / current).toFixed(2)}x`.padStart(8)}`,
      )
    }
  } finally {
    await rm(runRoot, { recursive: true, force: true })
    await rm(bundleRoot, { recursive: true, force: true })
  }
}
