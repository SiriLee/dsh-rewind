/**
 * The checkpoint store is a host-free unit. This test is the executable form of
 * that boundary: nothing under `src/store/` may import the host, a DSH package,
 * or the harness home; the host may reach the store only through its facade.
 */
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')
const storeDir = join(srcDir, 'store')

/** Every `from '…'` specifier in a source file. */
function importSpecifiers(source: string): string[] {
  return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]!)
}

describe('store boundary', () => {
  it('store modules import only node builtins and store-local modules', async () => {
    const files = (await readdir(storeDir)).filter(name => name.endsWith('.ts'))
    const violations: string[] = []
    for (const file of files) {
      for (const specifier of importSpecifiers(await readFile(join(storeDir, file), 'utf8'))) {
        if (specifier.startsWith('node:') || specifier.startsWith('./')) continue
        violations.push(`${file}: ${specifier}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('host modules reach the store only through its facade', async () => {
    const files = (await readdir(srcDir, { withFileTypes: true }))
      .filter(entry => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
      .map(entry => entry.name)
    const violations: string[] = []
    for (const file of files) {
      for (const specifier of importSpecifiers(await readFile(join(srcDir, file), 'utf8'))) {
        if (specifier.startsWith('./store/') && specifier !== './store/index.ts') {
          violations.push(`${file}: ${specifier}`)
        }
      }
    }
    expect(violations).toEqual([])
  })
})
