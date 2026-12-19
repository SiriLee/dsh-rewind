/** Shared reader for the root native platform matrix. */
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const platforms = JSON.parse(await readFile(join(ROOT, 'platforms.json'), 'utf8'))

for (const [target, entry] of Object.entries(platforms)) {
  for (const field of ['baseline', 'runner', 'artifact']) {
    if (typeof entry?.[field] !== 'string' || entry[field].length === 0) {
      throw new Error(`platforms.json: ${target}.${field} must be a non-empty string`)
    }
  }
  const linux = target.startsWith('linux-')
  if (linux !== (typeof entry.container === 'string' && entry.container.length > 0)) {
    throw new Error(`platforms.json: ${target} must ${linux ? 'define' : 'not define'} container`)
  }
}

/** The matrix key for the running host, or an error for an unsupported host. */
export function currentTarget() {
  const platform = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'win' : process.platform
  const target = `${platform}-${process.arch}`
  if (!Object.hasOwn(platforms, target)) {
    throw new Error(`unsupported native target: ${process.platform}-${process.arch}`)
  }
  return target
}
