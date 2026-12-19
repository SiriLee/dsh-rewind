#!/usr/bin/env node
/**
 * Build the current platform's checkpoint-store addon into native/prebuilds/.
 * Distribution builds run this per target in CI; the JS build then copies the
 * staged addons into lib/native/.
 */
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function targetName() {
  switch (`${process.platform}-${process.arch}`) {
    case 'linux-x64':
      return 'linux-x64'
    case 'linux-arm64':
      return 'linux-arm64'
    case 'darwin-arm64':
      return 'macos-arm64'
    case 'darwin-x64':
      return 'macos-x64'
    case 'win32-x64':
      return 'win-x64'
    default:
      throw new Error(`unsupported native build target: ${process.platform}-${process.arch}`)
  }
}

function artifactName() {
  if (process.platform === 'win32') return 'dsh_rewind_store.dll'
  if (process.platform === 'darwin') return 'libdsh_rewind_store.dylib'
  return 'libdsh_rewind_store.so'
}

const target = targetName()
execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', join(ROOT, 'native', 'store', 'Cargo.toml')], {
  cwd: ROOT,
  stdio: 'inherit',
})

const targetDir = process.env.CARGO_TARGET_DIR
  ? resolve(ROOT, process.env.CARGO_TARGET_DIR)
  : join(ROOT, 'native', 'store', 'target')
const source = join(targetDir, 'release', artifactName())
const destinationDir = join(ROOT, 'native', 'prebuilds', target)
await mkdir(destinationDir, { recursive: true })
await copyFile(source, join(destinationDir, 'store.node'))
console.log(`native build ok: native/prebuilds/${target}/store.node`)
