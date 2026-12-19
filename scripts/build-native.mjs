#!/usr/bin/env node
/**
 * Build the current platform's checkpoint-store addon into native/prebuilds/.
 * Distribution builds run this per target in CI; the JS build then copies the
 * staged addons into lib/native/.
 */
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ROOT, currentTarget, platforms } from './platforms.mjs'

const target = currentTarget()
if (process.env.TARGET && process.env.TARGET !== target) {
  throw new Error(`native build target mismatch: expected ${process.env.TARGET}, running on ${target}`)
}
const artifact = platforms[target].artifact
if (!artifact) {
  throw new Error(`platforms.json is missing artifact for ${target}`)
}
execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', join(ROOT, 'native', 'store', 'Cargo.toml')], {
  cwd: ROOT,
  stdio: 'inherit',
})

const targetDir = process.env.CARGO_TARGET_DIR
  ? resolve(ROOT, process.env.CARGO_TARGET_DIR)
  : join(ROOT, 'native', 'store', 'target')
const source = join(targetDir, 'release', artifact)
const destinationDir = join(ROOT, 'native', 'prebuilds', target)
await mkdir(destinationDir, { recursive: true })
await copyFile(source, join(destinationDir, 'store.node'))
console.log(`native build ok: native/prebuilds/${target}/store.node`)
