/**
 * Host-side rendering of store warnings. The store returns stable codes and raw
 * values; the log text lives here so the store stays language-neutral.
 */

import type { StoreWarning, StoreWarningCode } from './store/index.ts'

const TEXT: Record<StoreWarningCode, (warning: StoreWarning) => string> = {
  'legacy-data-ignored': warning => `legacy snapshot data ignored for ${warning.subject}`,
  'meta-missing': warning => `checkpoint metadata missing for ${warning.subject}; discarded new storage`,
  'meta-corrupt': warning => `checkpoint metadata corrupt for ${warning.subject}; discarded new storage`,
  'store-too-new': warning => `file restore disabled for ${warning.subject}: ${warning.detail ?? ''}`,
  'store-format-unsupported': warning => `checkpoint storage for ${warning.subject} discarded: store format ${warning.detail ?? ''} is not supported`,
  'session-format-mismatch': warning => `checkpoint storage for ${warning.subject} discarded: session format mismatch (current vs stored: ${warning.detail ?? ''})`,
  'checkpoint-corrupt': warning => `corrupt checkpoint ${warning.detail ?? ''} discarded for ${warning.subject}`,
  'gc-failed': warning => `checkpoint GC failed for ${warning.subject}: ${warning.detail ?? ''}`,
  'probe-failed': warning => `checkpoint probe failed for ${warning.subject}: ${warning.detail ?? ''}`,
  'no-location-pin': warning => `checkpoint skipped ${warning.subject}: no location pin`,
  'copy-failed': warning => `checkpoint copy failed for ${warning.subject}: ${warning.detail ?? ''}`,
  'remove-failed': warning => `failed to remove ${warning.subject}: ${warning.detail ?? ''}`,
}

/** Render one store warning as the host log line text (without the prefix). */
export function formatStoreWarning(warning: StoreWarning): string {
  const render: ((warning: StoreWarning) => string) | undefined = TEXT[warning.code]
  if (render !== undefined) return render(warning)
  // A code this host does not know means the store is newer; never let a
  // diagnostic line fail the checkpoint operation.
  return `checkpoint warning ${String(warning.code)} for ${warning.subject}${warning.detail === undefined ? '' : `: ${warning.detail}`}`
}
