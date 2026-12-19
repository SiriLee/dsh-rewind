#!/usr/bin/env node
/** Verify that a release carries native addons for every supported target. */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ROOT, platforms } from './platforms.mjs'

const targets = Object.keys(platforms)

function checkBinary(target, bytes) {
  if (target === 'linux-x64' || target === 'linux-arm64') {
    if (bytes.length < 20 || bytes.readUInt32BE(0) !== 0x7f454c46 || bytes[4] !== 2) {
      return 'not a 64-bit ELF addon'
    }
    const expected = target === 'linux-x64' ? 0x3e : 0xb7
    return bytes.readUInt16LE(18) === expected ? undefined : 'ELF architecture mismatch'
  }
  if (target === 'macos-arm64' || target === 'macos-x64') {
    if (bytes.length < 8 || bytes.readUInt32LE(0) !== 0xfeedfacf) {
      return 'not a 64-bit Mach-O addon'
    }
    const expected = target === 'macos-arm64' ? 0x0100000c : 0x01000007
    return bytes.readUInt32LE(4) === expected ? undefined : 'Mach-O architecture mismatch'
  }
  if (target === 'win-x64') {
    if (bytes.length < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) {
      return 'not a PE addon'
    }
    const peOffset = bytes.readUInt32LE(0x3c)
    if (bytes.length < peOffset + 6 || bytes.readUInt32BE(peOffset) !== 0x50450000) {
      return 'not a PE addon'
    }
    return bytes.readUInt16LE(peOffset + 4) === 0x8664 ? undefined : 'PE architecture mismatch'
  }
  return 'unsupported target'
}

const missing = []
const invalid = []
for (const target of targets) {
  const file = join(ROOT, 'native', 'prebuilds', target, 'store.node')
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size === 0) {
      missing.push(target)
      continue
    }
    const problem = checkBinary(target, await readFile(file))
    if (problem) invalid.push(`${target}: ${problem}`)
  } catch {
    missing.push(target)
  }
}
if (missing.length > 0 || invalid.length > 0) {
  if (missing.length > 0) console.error(`native prebuilds missing or empty: ${missing.join(', ')}`)
  if (invalid.length > 0) console.error(`native prebuilds invalid: ${invalid.join('; ')}`)
  process.exit(1)
}
console.log(`native prebuilds ok: ${targets.join(', ')}`)
