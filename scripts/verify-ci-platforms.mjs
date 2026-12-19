#!/usr/bin/env node
/** Verify the static CI platform matrix matches platforms.json. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ROOT, platforms } from './platforms.mjs'

const workflow = await readFile(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
const qualityStart = workflow.indexOf('\n  quality:\n')
const jobStart = workflow.indexOf('\n  platform:\n')
if (qualityStart === -1 || jobStart === -1) throw new Error('ci.yml: quality/platform job not found')
const qualityRunner = /runs-on:\s*(\S+)/.exec(workflow.slice(qualityStart, jobStart))?.[1]
const block = workflow.slice(jobStart)
const actual = [...block.matchAll(/-\s+target:\s*(\S+)\s+runner:\s*(\S+)/g)]
  .map(([, target, runner]) => `${target}:${runner}`)
  .sort()
const expected = Object.entries(platforms)
  .filter(([target]) => target !== 'linux-x64')
  .map(([target, { runner }]) => `${target}:${runner}`)
  .sort()
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  console.error(`ci.yml platform matrix mismatch\n  expected: ${expected.join(', ')}\n  actual:   ${actual.join(', ')}`)
  process.exit(1)
}
if (qualityRunner !== platforms['linux-x64']?.runner) {
  console.error(`ci.yml quality runner mismatch: expected ${platforms['linux-x64']?.runner}, actual ${qualityRunner}`)
  process.exit(1)
}
console.log(`ci platform matrix ok: ${actual.join(', ')}`)
