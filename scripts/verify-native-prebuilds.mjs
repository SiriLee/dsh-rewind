#!/usr/bin/env node
/** Verify that a release carries native addons for every supported target. */
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const platforms = JSON.parse(
  await readFile(join(ROOT, 'platforms.json'), 'utf8'),
)
const targets = Object.keys(platforms)

const missing = []
for (const target of targets) {
  const file = join(ROOT, 'native', 'prebuilds', target, 'store.node')
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size === 0) missing.push(target)
  } catch {
    missing.push(target)
  }
}
if (missing.length > 0) {
  console.error(`native prebuilds missing or empty: ${missing.join(', ')}`)
  process.exit(1)
}
console.log(`native prebuilds ok: ${targets.join(', ')}`)
