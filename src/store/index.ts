/**
 * Checkpoint store facade — the only module the host half imports.
 *
 * The store is a host-free unit: it works on plain session ids, message ids,
 * paths and the per-file cap. The implementation is the Rust Node-API core
 * under `native/store/`, loaded through `rust.ts`; the host shell owns DSH
 * session semantics, path roots and policy, and hands them in as arguments.
 *
 * @module dsh-rewind/store
 */

export {
  DEFAULT_MAX_FILE_BYTES,
  STORE_VERSION_UNSUPPORTED,
  UnknownStoreVersionError,
  isUnknownStoreVersionError,
} from './contract.ts'
export { SnapshotStore } from './rust.ts'
export type {
  Checkpoint,
  DeleteSessionReport,
  FileImpact,
  FileState,
  PruneStaleReport,
  RestoreOutcome,
  SkippedPath,
  StoreSession,
  StoreWarning,
  StoreWarningCode,
} from './contract.ts'
