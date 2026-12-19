#!/usr/bin/env node
/** Verify that a release carries native addons for every supported target. */
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TARGETS = ['linux-x64', 'linux-arm64', 'macos-arm64', 'macos-x64', 'win-x64']

const missing = []
for (const target of TARGETS) {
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
console.log(`native prebuilds ok: ${TARGETS.join(', ')}`)
