/**
 * v3 store fixture: what a reader must still be able to open after the store
 * implementation changes. The recorded workspace never existed, so only
 * reading and planning are exercised here — never a restore.
 */
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { SnapshotStore } from '../src/store/index.ts'

const fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'store-v3')
const sessionId = 'fixture-session'
const workspace = '/__rewind_fixture_ws__'
const session = { id: sessionId, version: 4, messageIds: ['m1', 'm2'] }

it('reads and plans a v3 store fixture without rewriting it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-rewind-fixture-'))
  try {
    const storeRoot = join(root, 'store')
    await cp(fixture, storeRoot, { recursive: true })
    const store = new SnapshotStore(storeRoot)
    const loaded = await store.loadSession(session)
    expect(loaded.warnings).toEqual([])
    expect(await store.readStoreVersion(sessionId)).toBe(3)
    const preview = await store.preview(sessionId, 'm1')
    expect(preview).toEqual({
      files: [{ path: `${workspace}/notes.txt`, action: 'restore' }],
      skipped: [],
      noCheckpoint: false,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
