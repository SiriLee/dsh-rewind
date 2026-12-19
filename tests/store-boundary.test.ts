/**
 * The checkpoint store is a host-free unit. Nothing under `src/store/` may
 * import the host, a DSH package or the harness home, and the host may reach
 * the store only through its facade.
 */
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = join(root, 'src')
const storeDir = join(srcDir, 'store')
const facade = resolve(storeDir, 'index.ts')

/** Static, side-effect, dynamic and require specifiers in a source file. */
function importSpecifiers(source: string): string[] {
  return [...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g)]
    .map(match => match[1]!)
}

/** Every TS source under `dir`, recursively. */
async function sources(dir: string): Promise<string[]> {
  const paths = await readdir(dir, { recursive: true })
  return paths.filter(path => /\.(ts|tsx)$/.test(path)).map(path => join(dir, path))
}

function within(dir: string, path: string): boolean {
  return path === dir || path.startsWith(dir + sep)
}

describe('store boundary', () => {
  it('store modules import only node builtins and store-local modules', async () => {
    const violations: string[] = []
    for (const file of await sources(storeDir)) {
      for (const specifier of importSpecifiers(await readFile(file, 'utf8'))) {
        if (specifier.startsWith('node:')) continue
        const target = resolve(dirname(file), specifier)
        if (specifier.startsWith('.') && within(storeDir, target)) continue
        violations.push(`${file.slice(srcDir.length + 1)}: ${specifier}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('host modules reach the store only through its facade', async () => {
    const violations: string[] = []
    for (const file of await sources(srcDir)) {
      if (within(storeDir, resolve(file))) continue
      for (const specifier of importSpecifiers(await readFile(file, 'utf8'))) {
        const target = resolve(dirname(file), specifier)
        if (specifier.startsWith('.') && within(storeDir, target) && target !== facade) {
          violations.push(`${file.slice(srcDir.length + 1)}: ${specifier}`)
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('native store crate stays independent of the host and DSH packages', async () => {
    const crateDir = join(root, 'native', 'store')
    const files = [
      join(crateDir, 'Cargo.toml'),
      join(crateDir, 'build.rs'),
      ...(await readdir(join(crateDir, 'src'))).filter(name => name.endsWith('.rs')).map(name => join(crateDir, 'src', name)),
    ]
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      expect(source, file).not.toMatch(/@deepseek-ai|\bcordis\b|deepseek[-_]harness|\bdsh-(?:agent|client|session|settings|tools)\b/i)
    }
  })
})
