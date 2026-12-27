/**
 * Publish-layout guard tests: the prebuilt tarball must stay portable and complete:
 *
 *  - `files` carries every install-time artifact and no repository-only doc;
 *  - the host bundle `lib/index.js` is external-clean: it imports only
 *    `@deepseek-ai/*` peers and `node:` builtins — no relative paths, no
 *    bare third-party dependencies that would break outside a checkout;
 *  - every `exports` subpath target exists on disk (prebuilt portability);
 *  - `devDependencies` never carry machine-local paths;
 *  - metadata that installers and the DSH registry read (main/types/dsh
 *    bundle patch/peer range) stays intact.
 *
 * The two prebuilt-artifact checks need `lib/`. A clean checkout has none, so
 * they skip there; `npm run check` builds before running this suite.
 */
import { access, readdir, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// fileURLToPath: `URL.pathname` keeps a leading `/` on Windows (`/E:/...`),
// which `join` turns into a bogus `E:\E:\...` root.
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const hasPrebuiltLib = await access(join(root, 'lib/index.js')).then(() => true, () => false)
const pkg: {
  name: string
  private?: boolean
  version: string
  main?: string
  types?: string
  type?: string
  icon?: string
  files?: string[]
  exports?: Record<string, unknown>
  scripts?: Record<string, string>
  dsh?: { bundle?: { patch?: string }; client?: { platform?: string; inject?: string[] } }
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  engines?: Record<string, string>
} = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))

/** All specifiers imported by the prebuilt host entry. */
async function hostImports(): Promise<string[]> {
  const body = await readFile(join(root, pkg.main!), 'utf8')
  const specifiers: string[] = []
  for (const match of body.matchAll(/from\s+"([^"]+)"/g)) specifiers.push(match[1]!)
  return specifiers
}

async function exists(path: string): Promise<void> {
  await access(path)
}

/** Exact versions the official DSH packages declare for the host-provided vendor libraries. */
async function officialVendorVersions(): Promise<{ cordis: string; schemastery: string; cosmokit: string }> {
  const required = new Map<string, Set<string>>()
  for (const name of Object.keys(pkg.peerDependencies ?? {})) {
    if (!name.startsWith('@deepseek-ai/dsh-')) continue
    const manifest = JSON.parse(
      await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8'),
    ) as { peerDependencies?: Record<string, string>; dependencies?: Record<string, string> }
    for (const [vendor, id] of [
      ['@deepseek-ai/cordis', 'cordis'],
      ['@deepseek-ai/schemastery', 'schemastery'],
    ] as const) {
      const range = manifest.peerDependencies?.[vendor] ?? manifest.dependencies?.[vendor]
      if (range === undefined) continue
      const match = /^[~^]?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(range.trim())
      expect(match, `${name} declares an unexpected ${vendor} range: ${range}`).not.toBeNull()
      const set = required.get(id) ?? new Set<string>()
      set.add(match![1]!)
      required.set(id, set)
    }
  }
  const single = (id: string): string => {
    const set = required.get(id)
    expect(set?.size, `official DSH packages must agree on one ${id} version`).toBe(1)
    return [...set!][0]!
  }
  const cordis = single('cordis')
  const schemastery = single('schemastery')
  const cordisManifest = JSON.parse(
    await readFile(join(root, 'node_modules', '@deepseek-ai/cordis', 'package.json'), 'utf8'),
  ) as { dependencies?: Record<string, string> }
  const cosmokitRange = cordisManifest.dependencies?.['@deepseek-ai/cosmokit']
  const cosmokitMatch = /^[~^]?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec((cosmokitRange ?? '').trim())
  expect(cosmokitMatch, `@deepseek-ai/cordis declares an unexpected cosmokit range: ${String(cosmokitRange)}`).not.toBeNull()
  return { cordis, schemastery, cosmokit: cosmokitMatch![1]! }
}

describe('package layout', () => {
  it('ships every artifact the plugin needs at install time', () => {
    expect(pkg.name).toBe('dsh-rewind-plugin')
    expect(pkg.private).not.toBe(true)
    for (const entry of [
      'lib',
      'cordis.patch.yml',
      'docs/DETAIL.md',
      'docs/DETAIL.zh.md',
      'SECURITY.md',
      // Read by the harness as package resources, not only by the repository.
      'locale/*.json',
      'assets/icon.svg',
    ]) {
      expect(pkg.files, `files must include ${entry}`).toContain(entry)
    }
  })

  it('keeps repository-only documentation out of the tarball', () => {
    // `files` is an allowlist; the npm page renders the README itself and its
    // relative links resolve against the repository, so these need no bytes here.
    for (const entry of ['docs', 'assets/screenshots', 'CONTRIBUTING.md', 'CHANGELOG.md']) {
      expect(pkg.files, `${entry} must stay out of the tarball`).not.toContain(entry)
    }
  })

  it('exposes only declared entry points', () => {
    expect(pkg.main).toBe('lib/index.js')
    expect(pkg.types).toBe('lib/types/index.d.ts')
    expect(Object.keys(pkg.exports ?? {}).sort())
      .toEqual(['.', './client', './locale/*.json', './package.json'])
  })

  it('declares the display metadata the Plugins page reads', async () => {
    // The harness reads `icon` (a manifest-relative file, at most 256 KiB, one
    // of SVG/PNG/JPEG/WebP) and, through the exports map, `locale/<lang>.json`
    // carrying `meta.title` / `meta.description`.
    const icon = pkg.icon
    expect(icon).toMatch(/^\.\/(?!.*\.\.).*\.(svg|png|jpe?g|webp)$/)
    const bytes = await readFile(join(root, icon!.slice(2)))
    expect(bytes.byteLength).toBeLessThanOrEqual(256 * 1024)

    // Every shipped locale file is discovered from disk, so adding a language
    // needs no edit here. The two baseline locales must always be present.
    const localeDir = join(root, 'locale')
    const files = (await readdir(localeDir)).filter(file => file.endsWith('.json')).sort()
    expect(files).toEqual(expect.arrayContaining(['en.json', 'zh.json']))
    for (const file of files) {
      const raw = await readFile(join(localeDir, file), 'utf8')
      const locale = JSON.parse(raw) as { meta?: { title?: string; description?: string } }
      expect(locale.meta?.title, `${file} title`).toBeTruthy()
      expect(locale.meta?.description, `${file} description`).toBeTruthy()
      // Keep the shipped metadata uniform: two-space JSON plus a final newline.
      expect(raw, `${file} formatting`).toBe(`${JSON.stringify(locale, null, 2)}\n`)
    }
  })

  it('declares the DSH bundle patch and client injection', () => {
    expect(pkg.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(pkg.dsh?.client?.platform).toBe('web')
    expect(pkg.dsh?.client?.inject?.length).toBeGreaterThan(0)
    expect(pkg.peerDependencies?.['@deepseek-ai/cordis']).toBeDefined()
  })

  it.skipIf(!hasPrebuiltLib)('keeps the host bundle external-clean (no relative or bare imports)', async () => {
    const specifiers = await hostImports()
    expect(specifiers.length).toBeGreaterThan(0)
    for (const specifier of specifiers) {
      const allowed = specifier.startsWith('@deepseek-ai/') || specifier.startsWith('node:')
      expect(allowed, `unexpected host import: ${specifier}`).toBe(true)
    }
  })

  it.skipIf(!hasPrebuiltLib)('ships prebuilt artifacts behind every export and dsh reference', async () => {
    await exists(join(root, 'lib/index.js'))
    await exists(join(root, 'lib/client.js'))
    await exists(join(root, 'lib/types/index.d.ts'))
    await exists(join(root, 'lib/types/client/index.d.ts'))
    await exists(join(root, pkg.dsh!.bundle!.patch!))
  })

  it.skipIf(!hasPrebuiltLib)('ships the native addon for the current target', async () => {
    const targets: Record<string, string> = {
      'linux-x64': 'linux-x64',
      'linux-arm64': 'linux-arm64',
      'darwin-arm64': 'macos-arm64',
      'darwin-x64': 'macos-x64',
      'win32-x64': 'win-x64',
    }
    const target = targets[`${process.platform}-${process.arch}`]
    expect(target, `unsupported platform target: ${process.platform}-${process.arch}`).toBeDefined()
    await exists(join(root, 'lib', 'native', target!, 'store.node'))
    const entries = await readdir(join(root, 'lib', 'native'), { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) await exists(join(root, 'lib', 'native', entry.name, 'store.node'))
    }
  })

  it('never pins machine-local devDependency paths', () => {
    for (const [name, specifier] of Object.entries(pkg.devDependencies ?? {})) {
      const local = isAbsolute(specifier)
        || /^(?:file|link):/u.test(specifier)
        || /^[A-Za-z]:[\\/]/u.test(specifier)
      expect(local, `devDependency ${name} must not use a machine-local path: ${specifier}`).toBe(false)
    }
  })

  it('declares the adapted DSH range on the peer tuple', () => {
    // release.md: since DSH 0.2.1-alpha.4 `engines.dsh` is the sole admission
    // criterion, so it declares the whole range — the floor on the peer tuple
    // plus that tuple's next caret line as an exclusive bound. Both sides are
    // read from the manifest, so the assertion survives a DSH line change
    // without an edit here.
    const tuples = Object.entries(pkg.peerDependencies ?? {})
      .filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
      .map(([, peerRange]) => /\d+\.\d+\.\d+/.exec(peerRange)?.[0])
    expect(new Set(tuples).size, 'every dsh peer must name one tuple').toBe(1)
    const tuple = tuples[0]
    const [major, minor] = (tuple ?? '').split('.')
    const ceiling = major === '0' ? `0.${Number(minor) + 1}.0-0` : `${Number(major) + 1}.0.0-0`
    const declared = pkg.engines?.dsh
    const parsed = /^>=(\d+\.\d+\.\d+)(?:-[0-9A-Za-z.-]+)? <(\d+\.\d+\.\d+-0)$/.exec(declared ?? '')
    expect(parsed, `engines.dsh must bound the peer tuple, found ${String(declared)}`).not.toBeNull()
    expect(parsed?.[1]).toBe(tuple)
    expect(parsed?.[2]).toBe(ceiling)
  })

  it('keeps vendor peers on the official DSH package versions', async () => {
    // cordis and schemastery are host-provided vendor libraries: their peer
    // ranges must name the same exact version the official DSH packages
    // declare (`~x.y.z`). This is a relation to those packages, not to
    // devDependency pins.
    const official = await officialVendorVersions()
    expect(
      pkg.peerDependencies?.['@deepseek-ai/cordis'],
      '@deepseek-ai/cordis peer must match the official DSH declaration',
    ).toBe(`^${official.cordis}`)
    expect(
      pkg.peerDependencies?.['@deepseek-ai/schemastery'],
      '@deepseek-ai/schemastery peer must match the official DSH declaration',
    ).toBe(`^${official.schemastery}`)
  })

  it('pins vendor devDependencies to the official DSH package versions', async () => {
    // Dev pins follow the verified DSH release like every other @deepseek-ai
    // dependency; cordis, cosmokit and schemastery are not exempt.
    const official = await officialVendorVersions()
    expect(
      pkg.devDependencies?.['@deepseek-ai/cordis'],
      '@deepseek-ai/cordis devDependency must match the official DSH version',
    ).toBe(official.cordis)
    expect(
      pkg.devDependencies?.['@deepseek-ai/schemastery'],
      '@deepseek-ai/schemastery devDependency must match the official DSH version',
    ).toBe(official.schemastery)
    expect(
      pkg.devDependencies?.['@deepseek-ai/cosmokit'],
      '@deepseek-ai/cosmokit devDependency must match the cordis dependency version',
    ).toBe(official.cosmokit)
  })

  it('pins every @deepseek-ai/dsh-* devDependency to one exact version', () => {
    const versions = Object.entries(pkg.devDependencies ?? {})
      .filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
      .map(([, version]) => version)
    expect(versions.length, 'the plugin must devDepend on official DSH packages').toBeGreaterThan(0)
    for (const version of versions) {
      expect(version, 'a DSH devDependency must pin one exact version')
        .toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u)
    }
    expect(new Set(versions).size, 'every @deepseek-ai/dsh-* devDependency must share one exact version').toBe(1)
  })
})
