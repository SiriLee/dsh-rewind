#!/usr/bin/env node
/** Emit the Linux and non-Linux build matrices consumed by the publish workflow. */
import { platforms } from './platforms.mjs'

const entries = Object.entries(platforms).map(([target, { runner, container, artifact }]) => ({
  target,
  runner,
  ...(container ? { container } : {}),
  artifact,
}))
const linux = entries.filter(entry => entry.container !== undefined)
const native = entries.filter(entry => entry.container === undefined)
console.log(`linux=${JSON.stringify(linux)}`)
console.log(`native=${JSON.stringify(native)}`)
