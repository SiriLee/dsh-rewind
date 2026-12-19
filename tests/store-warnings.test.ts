import { expect, it } from 'vitest'
import { formatStoreWarning } from '../src/store-warnings.ts'
import type { StoreWarning } from '../src/store/index.ts'

it('renders a known store warning', () => {
  expect(formatStoreWarning({ code: 'meta-missing', subject: 's1' }))
    .toBe('checkpoint metadata missing for s1; discarded new storage')
})

it('falls back for an unknown warning code instead of throwing', () => {
  const warning = { code: 'future-code' as StoreWarning['code'], subject: 'p', detail: 'why' }
  expect(formatStoreWarning(warning)).toBe('checkpoint warning future-code for p: why')
})
