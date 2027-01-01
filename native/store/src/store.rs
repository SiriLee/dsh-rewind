//! Checkpoint store state machine.
//!
//! Each session owns a mutex held for a whole operation, so restore planning
//! and apply run under one lock. `loaded` is atomic because `isLoaded` is a
//! synchronous query that must not wait on I/O.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::sync::{Arc, Mutex, MutexGuard};

use indexmap::IndexMap;
use serde::Serialize;
use serde_json::Value;

use crate::format::{
    checkpoint_file_name, checkpoint_to_json, meta_to_json, parse_checkpoint, parse_meta,
    safe_session_id, version_file_name, FileState, CHECKPOINTS_DIR, CURRENT_STORE_VERSION,
    META_FILE, RETAINED_CHECKPOINTS, VERSIONS_DIR,
};
use crate::fs::{
    append_suffix, chmod_best_effort, compare_utf8, copy_exclusive, dir_size_and_last_active,
    is_enoent, is_trackable_file, is_unsafe_target, location_pin, mode_of, now_ms,
    parent_still_matches, path_to_string, remove_file_force, remove_path_force, same_file_bytes,
    write_json_atomic,
};

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum WarningCode {
    LegacyDataIgnored,
    MetaMissing,
    MetaCorrupt,
    StoreTooNew,
    StoreFormatUnsupported,
    SessionFormatMismatch,
    CheckpointCorrupt,
    ProbeFailed,
    NoLocationPin,
    CopyFailed,
    RemoveFailed,
}

#[derive(Clone, Debug, Serialize)]
pub struct StoreWarning {
    pub code: WarningCode,
    pub subject: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SkipReason {
    Oversized,
    Unsafe,
    Parent,
    Missing,
}

#[derive(Clone, Debug, Serialize)]
pub struct SkippedPath {
    pub path: String,
    pub reason: SkipReason,
}

#[derive(Clone, Debug, Serialize)]
pub struct FileImpact {
    pub path: String,
    pub action: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct PathFailure {
    pub path: String,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadResult {
    pub warnings: Vec<StoreWarning>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub recorded: bool,
    pub warnings: Vec<StoreWarning>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageResult {
    pub staged: bool,
    pub token: Option<String>,
    pub warnings: Vec<StoreWarning>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewResult {
    pub files: Vec<FileImpact>,
    pub skipped: Vec<SkippedPath>,
    pub no_checkpoint: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreOutcome {
    pub restored: Vec<String>,
    pub deleted: Vec<String>,
    pub skipped: Vec<SkippedPath>,
    pub failed: Vec<PathFailure>,
    pub no_checkpoint: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PruneStaleReport {
    pub scanned: u64,
    pub deleted: u64,
    pub freed_bytes: u64,
    pub kept: u64,
    pub remaining_bytes: u64,
    pub skipped_active: u64,
    pub dry_run: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSessionReport {
    pub removed: bool,
}

#[derive(Debug)]
pub enum StoreError {
    Message(String),
    Range(String),
    UnsupportedVersion { version: u64, source: String },
}

impl StoreError {
    pub fn message(message: impl Into<String>) -> Self {
        Self::Message(message.into())
    }
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Message(message) | Self::Range(message) => formatter.write_str(message),
            Self::UnsupportedVersion { version, source } => {
                write!(formatter, "{}", unsupported_message(*version, source))
            }
        }
    }
}

impl From<io::Error> for StoreError {
    fn from(error: io::Error) -> Self {
        Self::Message(error.to_string())
    }
}

impl From<serde_json::Error> for StoreError {
    fn from(error: serde_json::Error) -> Self {
        Self::Message(error.to_string())
    }
}

pub type StoreResult<T> = Result<T, StoreError>;

#[derive(Clone, Debug)]
struct StoredCheckpoint {
    checkpoint: crate::format::Checkpoint,
    file: PathBuf,
}

#[derive(Clone)]
struct StagedCapture {
    checkpoint_file: PathBuf,
    path: String,
    row: FileState,
}

#[derive(Default)]
struct SessionState {
    unavailable: Option<(u64, String)>,
    order: Vec<StoredCheckpoint>,
    current_file: Option<PathBuf>,
    last_time: f64,
    staged: HashMap<String, StagedCapture>,
    stage_seq: u64,
}

struct Session {
    state: Mutex<SessionState>,
    loaded: AtomicBool,
}

impl Session {
    fn new() -> Self {
        Self {
            state: Mutex::new(SessionState::default()),
            loaded: AtomicBool::new(false),
        }
    }
}

pub struct StoreCore {
    root: PathBuf,
    max_file_bytes: f64,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    legacy_warned: Mutex<HashSet<String>>,
}

enum PlannedAction {
    Restore {
        path: String,
        source: PathBuf,
        size: u64,
        mode: Option<u32>,
        parent: String,
    },
    Delete {
        path: String,
        parent: String,
    },
}

impl PlannedAction {
    fn path(&self) -> &str {
        match self {
            Self::Restore { path, .. } | Self::Delete { path, .. } => path,
        }
    }

    fn parent(&self) -> &str {
        match self {
            Self::Restore { parent, .. } | Self::Delete { parent, .. } => parent,
        }
    }

    fn is_delete(&self) -> bool {
        matches!(self, Self::Delete { .. })
    }
}

struct RestorePlan {
    actions: Vec<PlannedAction>,
    skipped: Vec<SkippedPath>,
    failed: Vec<PathFailure>,
    no_checkpoint: bool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

fn warning(code: WarningCode, subject: impl Into<String>, detail: Option<String>) -> StoreWarning {
    StoreWarning {
        code,
        subject: subject.into(),
        detail,
    }
}

pub(crate) fn unsupported_message(version: u64, source: &str) -> String {
    format!("checkpoint store version {version} is newer than this plugin understands ({source})")
}

fn has_legacy_members(names: &[String]) -> bool {
    names.iter().any(|name| {
        (!name.is_empty() && name.bytes().all(|byte| byte.is_ascii_digit()))
            || matches!(name.as_str(), "store" | "format" | "rescue" | ".pending")
            || name.starts_with("journal-")
            || name.starts_with("restore-journal-")
    })
}

impl StoreCore {
    pub fn new(root: PathBuf, max_file_bytes: f64) -> Self {
        Self {
            root,
            max_file_bytes,
            sessions: Mutex::new(HashMap::new()),
            legacy_warned: Mutex::new(HashSet::new()),
        }
    }

    fn session_dir(&self, session_id: &str) -> PathBuf {
        self.root.join(safe_session_id(session_id))
    }

    fn checkpoints_dir(&self, session_id: &str) -> PathBuf {
        self.session_dir(session_id).join(CHECKPOINTS_DIR)
    }

    fn versions_dir(&self, session_id: &str) -> PathBuf {
        self.session_dir(session_id).join(VERSIONS_DIR)
    }

    fn session(&self, session_id: &str) -> Arc<Session> {
        let mut sessions = lock(&self.sessions);
        sessions
            .entry(session_id.to_string())
            .or_insert_with(|| Arc::new(Session::new()))
            .clone()
    }

    fn reset_state(state: &mut SessionState) {
        state.order.clear();
        state.current_file = None;
        state.unavailable = None;
        state.last_time = 0.0;
        state.staged.clear();
    }

    fn assert_usable(
        &self,
        session: &Session,
        state: &SessionState,
        capture_id: Option<&str>,
    ) -> StoreResult<()> {
        if !session.loaded.load(AtomicOrdering::Acquire) {
            let message = match capture_id {
                Some(session_id) => format!("checkpoint store for {session_id} is not loaded"),
                None => "checkpoint store session is not loaded".to_string(),
            };
            return Err(StoreError::message(message));
        }
        if let Some((version, source)) = &state.unavailable {
            return Err(StoreError::UnsupportedVersion {
                version: *version,
                source: source.clone(),
            });
        }
        Ok(())
    }

    fn is_over_file_cap(&self, size: Option<u64>) -> bool {
        self.max_file_bytes > 0.0 && size.is_some_and(|size| size as f64 > self.max_file_bytes)
    }

    pub fn is_loaded(&self, session_id: &str) -> bool {
        let sessions = lock(&self.sessions);
        sessions
            .get(session_id)
            .is_some_and(|session| session.loaded.load(AtomicOrdering::Acquire))
    }

    pub fn exists(&self, path: &str) -> StoreResult<bool> {
        match fs::metadata(path) {
            Ok(_) => Ok(true),
            Err(error) if is_enoent(&error) => Ok(false),
            Err(error) => Err(error.into()),
        }
    }

    pub fn load_session(
        &self,
        session_id: &str,
        session_version: f64,
        message_ids: &[String],
        force: bool,
    ) -> StoreResult<LoadResult> {
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        if session.loaded.load(AtomicOrdering::Acquire) && !force {
            return Ok(LoadResult {
                warnings: Vec::new(),
            });
        }
        session.loaded.store(false, AtomicOrdering::Release);
        Self::reset_state(&mut state);
        let mut warnings = Vec::new();
        self.load_locked(
            session_id,
            &mut state,
            session_version,
            message_ids,
            &mut warnings,
        )?;
        session.loaded.store(true, AtomicOrdering::Release);
        Ok(LoadResult { warnings })
    }

    fn load_locked(
        &self,
        session_id: &str,
        state: &mut SessionState,
        session_version: f64,
        message_ids: &[String],
        warnings: &mut Vec<StoreWarning>,
    ) -> StoreResult<()> {
        let dir = self.session_dir(session_id);
        let mut names = Vec::new();
        match fs::read_dir(&dir) {
            Ok(entries) => {
                for entry in entries.flatten() {
                    names.push(entry.file_name().to_string_lossy().into_owned());
                }
            }
            Err(error) if is_enoent(&error) => return Ok(()),
            Err(error) => return Err(error.into()),
        }

        if has_legacy_members(&names) {
            let mut legacy_warned = lock(&self.legacy_warned);
            if legacy_warned.insert(session_id.to_string()) {
                warnings.push(warning(WarningCode::LegacyDataIgnored, session_id, None));
            }
        }

        let meta_path = dir.join(META_FILE);
        let raw = match fs::read(&meta_path) {
            Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            Err(error) if is_enoent(&error) => {
                if names
                    .iter()
                    .any(|name| name == CHECKPOINTS_DIR || name == VERSIONS_DIR)
                {
                    warnings.push(warning(WarningCode::MetaMissing, session_id, None));
                    self.discard_new_storage(session_id)?;
                }
                return Ok(());
            }
            Err(error) => return Err(error.into()),
        };

        let parsed: Value = match serde_json::from_str(&raw) {
            Ok(value) => value,
            Err(_) => {
                warnings.push(warning(WarningCode::MetaCorrupt, session_id, None));
                self.discard_new_storage(session_id)?;
                return Ok(());
            }
        };
        let Some(meta) = parse_meta(&parsed) else {
            warnings.push(warning(WarningCode::MetaCorrupt, session_id, None));
            self.discard_new_storage(session_id)?;
            return Ok(());
        };
        if meta.store > CURRENT_STORE_VERSION {
            let source = path_to_string(&meta_path);
            let message = unsupported_message(meta.store, &source);
            state.unavailable = Some((meta.store, source));
            warnings.push(warning(WarningCode::StoreTooNew, session_id, Some(message)));
            return Ok(());
        }
        if meta.store != CURRENT_STORE_VERSION {
            warnings.push(warning(
                WarningCode::StoreFormatUnsupported,
                session_id,
                Some(meta.store.to_string()),
            ));
            self.discard_new_storage(session_id)?;
            return Ok(());
        }
        if meta.session_format != session_version {
            warnings.push(warning(
                WarningCode::SessionFormatMismatch,
                session_id,
                Some(format!("{session_version} vs {}", meta.session_format)),
            ));
            self.discard_new_storage(session_id)?;
            return Ok(());
        }

        let message_ids: HashSet<&str> = message_ids.iter().map(String::as_str).collect();
        let checkpoint_dir = self.checkpoints_dir(session_id);
        let mut checkpoint_entries = Vec::new();
        match fs::read_dir(&checkpoint_dir) {
            Ok(entries) => {
                for entry in entries.flatten() {
                    checkpoint_entries.push(entry.file_name().to_string_lossy().into_owned());
                }
            }
            Err(error) if is_enoent(&error) => {}
            Err(error) => return Err(error.into()),
        }

        for name in checkpoint_entries {
            if !name.ends_with(".json") {
                continue;
            }
            let file = checkpoint_dir.join(&name);
            let metadata = fs::symlink_metadata(&file).ok();
            let Some(metadata) = metadata else {
                warnings.push(warning(
                    WarningCode::CheckpointCorrupt,
                    session_id,
                    Some(name),
                ));
                let _ = remove_path_force(&file, true);
                continue;
            };
            if !metadata.is_file() {
                warnings.push(warning(
                    WarningCode::CheckpointCorrupt,
                    session_id,
                    Some(name),
                ));
                let _ = remove_path_force(&file, true);
                continue;
            }
            let bytes = match fs::read(&file) {
                Ok(bytes) => bytes,
                Err(error) if is_enoent(&error) => continue,
                Err(error) => return Err(error.into()),
            };
            let raw = String::from_utf8_lossy(&bytes);
            let checkpoint = serde_json::from_str::<Value>(&raw)
                .ok()
                .and_then(|value| parse_checkpoint(&value));
            let Some(checkpoint) = checkpoint else {
                warnings.push(warning(
                    WarningCode::CheckpointCorrupt,
                    session_id,
                    Some(name),
                ));
                let _ = remove_file_force(&file);
                continue;
            };
            if !message_ids.contains(checkpoint.message_id.as_str())
                || name != checkpoint_file_name(&checkpoint.message_id)
            {
                let _ = remove_file_force(&file);
                continue;
            }
            state.order.push(StoredCheckpoint { checkpoint, file });
        }

        state.order.sort_by(|a, b| {
            a.checkpoint
                .time
                .partial_cmp(&b.checkpoint.time)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| compare_utf8(&path_to_string(&a.file), &path_to_string(&b.file)))
        });
        self.trim_retained(state);
        if let Some(latest) = state.order.last() {
            state.last_time = latest.checkpoint.time;
        }
        state.current_file = None;
        warnings.extend(self.gc(session_id, state));
        Ok(())
    }

    fn discard_new_storage(&self, session_id: &str) -> StoreResult<()> {
        let dir = self.session_dir(session_id);
        for name in [META_FILE, CHECKPOINTS_DIR, VERSIONS_DIR] {
            remove_path_force(&dir.join(name), true)?;
        }
        Ok(())
    }

    fn trim_retained(&self, state: &mut SessionState) {
        if state.order.len() > RETAINED_CHECKPOINTS {
            let evicted = state.order.len() - RETAINED_CHECKPOINTS;
            state.order.drain(..evicted);
        }
    }

    fn gc(&self, session_id: &str, state: &SessionState) -> Vec<StoreWarning> {
        let mut warnings = Vec::new();
        let retained_files: HashSet<PathBuf> = state
            .order
            .iter()
            .map(|checkpoint| checkpoint.file.clone())
            .collect();
        let mut keep = HashSet::new();
        for checkpoint in &state.order {
            for row in checkpoint.checkpoint.files.values() {
                if let Some(blob) = &row.blob {
                    keep.insert(blob.clone());
                }
            }
        }
        for stage in state.staged.values() {
            if let Some(blob) = &stage.row.blob {
                keep.insert(blob.clone());
            }
        }

        let checkpoint_dir = self.checkpoints_dir(session_id);
        if let Ok(entries) = fs::read_dir(&checkpoint_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !name.ends_with(".json") && !name.ends_with(".tmp") {
                    continue;
                }
                let file = checkpoint_dir.join(&name);
                if !name.ends_with(".tmp") && retained_files.contains(&file) {
                    continue;
                }
                if let Err(error) = remove_file_force(&file) {
                    warnings.push(warning(
                        WarningCode::RemoveFailed,
                        path_to_string(&file),
                        Some(error.to_string()),
                    ));
                }
            }
        }

        let versions_dir = self.versions_dir(session_id);
        if let Ok(entries) = fs::read_dir(&versions_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !name.ends_with(".tmp") && keep.contains(&name) {
                    continue;
                }
                let file = versions_dir.join(&name);
                if let Err(error) = remove_file_force(&file) {
                    warnings.push(warning(
                        WarningCode::RemoveFailed,
                        path_to_string(&file),
                        Some(error.to_string()),
                    ));
                }
            }
        }

        let _ = remove_file_force(
            &self
                .session_dir(session_id)
                .join(format!("{META_FILE}.tmp")),
        );
        warnings
    }

    fn ensure_meta(&self, session_id: &str, session_version: f64) -> StoreResult<()> {
        let dir = self.session_dir(session_id);
        let meta_path = dir.join(META_FILE);
        fs::create_dir_all(self.checkpoints_dir(session_id))?;
        match fs::metadata(&meta_path) {
            Ok(_) => return Ok(()),
            Err(error) if is_enoent(&error) => {}
            Err(error) => return Err(error.into()),
        }
        fs::create_dir_all(&dir)?;
        write_json_atomic(
            &meta_path,
            &meta_to_json(CURRENT_STORE_VERSION, session_version)?,
        )?;
        Ok(())
    }

    fn scan_files(
        &self,
        session_id: &str,
        previous: &IndexMap<String, FileState>,
        warnings: &mut Vec<StoreWarning>,
    ) -> IndexMap<String, FileState> {
        let mut next = IndexMap::with_capacity(previous.len());
        for (path, row) in previous {
            next.insert(
                path.clone(),
                self.recheck_row(session_id, path, row, warnings),
            );
        }
        next
    }

    fn recheck_row(
        &self,
        session_id: &str,
        path: &str,
        previous: &FileState,
        warnings: &mut Vec<StoreWarning>,
    ) -> FileState {
        let live = match fs::symlink_metadata(path) {
            Ok(metadata) => Some(metadata),
            Err(error) if is_enoent(&error) => None,
            Err(error) => {
                warnings.push(warning(
                    WarningCode::ProbeFailed,
                    path,
                    Some(error.to_string()),
                ));
                return previous.clone();
            }
        };
        let parent = location_pin(Path::new(path));
        if let Some(metadata) = &live {
            if !is_trackable_file(Path::new(path), metadata) {
                return previous.clone();
            }
            if self.is_over_file_cap(Some(metadata.len())) {
                return previous.clone();
            }
            let Some(parent) = parent else {
                warnings.push(warning(WarningCode::NoLocationPin, path, None));
                return previous.clone();
            };
            let unchanged = self.content_unchanged(session_id, path, previous, metadata);
            if unchanged {
                return FileState {
                    mode: Some(mode_of(metadata)),
                    parent: Some(parent),
                    ..previous.clone()
                };
            }
            let written = match self.write_version(session_id, path, previous.v + 1) {
                Ok(written) => written,
                Err(error) => {
                    warnings.push(warning(
                        WarningCode::CopyFailed,
                        path,
                        Some(error.to_string()),
                    ));
                    return previous.clone();
                }
            };
            return FileState {
                v: previous.v + 1,
                blob: Some(written.0),
                size: Some(written.1),
                mode: Some(mode_of(metadata)),
                parent: Some(parent),
            };
        }
        if previous.blob.is_none() {
            return previous.clone();
        }
        let Some(parent) = parent else {
            warnings.push(warning(WarningCode::NoLocationPin, path, None));
            return previous.clone();
        };
        FileState {
            v: previous.v + 1,
            blob: None,
            size: None,
            mode: None,
            parent: Some(parent),
        }
    }

    fn content_unchanged(
        &self,
        session_id: &str,
        path: &str,
        previous: &FileState,
        live: &fs::Metadata,
    ) -> bool {
        let (Some(blob), Some(size)) = (&previous.blob, previous.size) else {
            return false;
        };
        let version_path = self.versions_dir(session_id).join(blob);
        let version = match fs::symlink_metadata(&version_path) {
            Ok(metadata) if metadata.is_file() && metadata.len() == size => metadata,
            _ => return false,
        };
        if live.len() == size
            && live
                .modified()
                .ok()
                .zip(version.modified().ok())
                .is_some_and(|(live, version)| live < version)
        {
            return true;
        }
        same_file_bytes(&version_path, Path::new(path)).unwrap_or(false)
    }

    fn write_version(
        &self,
        session_id: &str,
        path: &str,
        version: u64,
    ) -> StoreResult<(String, u64)> {
        let dir = self.versions_dir(session_id);
        fs::create_dir_all(&dir)?;
        let name = version_file_name(path, version);
        let destination = dir.join(&name);
        let temp = append_suffix(&destination, ".tmp");
        let result = (|| -> io::Result<u64> {
            let _ = remove_file_force(&temp);
            copy_exclusive(Path::new(path), &temp)?;
            let metadata = fs::metadata(&temp)?;
            let size = metadata.len();
            // Version files are store-internal and must stay deletable by GC.
            chmod_best_effort(&temp, mode_of(&metadata) | 0o200);
            fs::rename(&temp, &destination)?;
            Ok(size)
        })();
        let _ = remove_file_force(&temp);
        result.map(|size| (name, size)).map_err(StoreError::from)
    }

    pub fn create_checkpoints(
        &self,
        session_id: &str,
        session_version: f64,
        message_ids: &[String],
    ) -> StoreResult<LoadResult> {
        if message_ids.is_empty() {
            return Ok(LoadResult {
                warnings: Vec::new(),
            });
        }
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        self.assert_usable(&session, &state, None)?;
        state.current_file = None;
        let mut warnings = Vec::new();
        let files = match state.order.last() {
            Some(previous) => {
                self.scan_files(session_id, &previous.checkpoint.files, &mut warnings)
            }
            None => IndexMap::new(),
        };
        self.ensure_meta(session_id, session_version)?;
        let mut created: Vec<StoredCheckpoint> = Vec::new();
        let mut last_time = state.last_time;
        for message_id in message_ids {
            let time = now_ms().max(last_time + 1.0);
            last_time = time;
            let checkpoint = crate::format::Checkpoint {
                message_id: message_id.clone(),
                time,
                files: files.clone(),
            };
            let file = self
                .checkpoints_dir(session_id)
                .join(checkpoint_file_name(message_id));
            let json = match checkpoint_to_json(&checkpoint) {
                Ok(json) => json,
                Err(error) => {
                    for checkpoint in &created {
                        remove_file_force(&checkpoint.file)?;
                    }
                    return Err(error.into());
                }
            };
            if let Err(error) = write_json_atomic(&file, &json) {
                for checkpoint in &created {
                    remove_file_force(&checkpoint.file)?;
                }
                return Err(error.into());
            }
            created.push(StoredCheckpoint { checkpoint, file });
        }
        let current_file = created.last().map(|checkpoint| checkpoint.file.clone());
        state.order.extend(created);
        state.last_time = last_time;
        state.current_file = current_file;
        self.trim_retained(&mut state);
        warnings.extend(self.gc(session_id, &state));
        Ok(LoadResult { warnings })
    }

    pub fn abandon_current(&self, session_id: &str) -> StoreResult<()> {
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        state.current_file = None;
        let staged: Vec<StagedCapture> = state.staged.drain().map(|(_, stage)| stage).collect();
        for stage in staged {
            if let Some(blob) = stage.row.blob.as_deref() {
                self.cleanup_orphan_blob(session_id, &state, blob);
            }
        }
        Ok(())
    }

    pub fn capture_first_touch(&self, session_id: &str, path: &str) -> StoreResult<CaptureResult> {
        let stage = self.stage_first_touch(session_id, path)?;
        let Some(token) = stage.token else {
            return Ok(CaptureResult {
                recorded: false,
                warnings: stage.warnings,
            });
        };
        self.commit_first_touch(session_id, &token)
    }

    pub fn stage_first_touch(&self, session_id: &str, path: &str) -> StoreResult<StageResult> {
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        self.assert_usable(&session, &state, Some(session_id))?;
        let Some(current_file) = state.current_file.clone() else {
            return Ok(StageResult {
                staged: false,
                token: None,
                warnings: Vec::new(),
            });
        };
        let Some(index) = state
            .order
            .iter()
            .rposition(|checkpoint| checkpoint.file == current_file)
        else {
            return Ok(StageResult {
                staged: false,
                token: None,
                warnings: Vec::new(),
            });
        };
        if state.order[index].checkpoint.files.contains_key(path) {
            return Ok(StageResult {
                staged: false,
                token: None,
                warnings: Vec::new(),
            });
        }
        if let Some(row) = state
            .staged
            .values()
            .find(|stage| stage.path == path)
            .map(|stage| stage.row.clone())
        {
            state.stage_seq += 1;
            let token = format!("stage-{}", state.stage_seq);
            state.staged.insert(
                token.clone(),
                StagedCapture {
                    checkpoint_file: current_file,
                    path: path.to_string(),
                    row,
                },
            );
            return Ok(StageResult {
                staged: true,
                token: Some(token),
                warnings: Vec::new(),
            });
        }
        let mut warnings = Vec::new();
        let live = match fs::symlink_metadata(path) {
            Ok(metadata) => Some(metadata),
            Err(error) if is_enoent(&error) => None,
            Err(error) => {
                warnings.push(warning(
                    WarningCode::ProbeFailed,
                    path,
                    Some(error.to_string()),
                ));
                return Ok(StageResult {
                    staged: false,
                    token: None,
                    warnings,
                });
            }
        };
        if let Some(metadata) = &live {
            if !is_trackable_file(Path::new(path), metadata) {
                return Ok(StageResult {
                    staged: false,
                    token: None,
                    warnings,
                });
            }
            if self.is_over_file_cap(Some(metadata.len())) {
                return Ok(StageResult {
                    staged: false,
                    token: None,
                    warnings,
                });
            }
        }
        let Some(parent) = location_pin(Path::new(path)) else {
            warnings.push(warning(WarningCode::NoLocationPin, path, None));
            return Ok(StageResult {
                staged: false,
                token: None,
                warnings,
            });
        };
        let row = if let Some(metadata) = &live {
            let written = match self.write_version(session_id, path, 1) {
                Ok(written) => written,
                Err(error) => {
                    warnings.push(warning(
                        WarningCode::CopyFailed,
                        path,
                        Some(error.to_string()),
                    ));
                    return Ok(StageResult {
                        staged: false,
                        token: None,
                        warnings,
                    });
                }
            };
            FileState {
                v: 1,
                blob: Some(written.0),
                size: Some(written.1),
                mode: Some(mode_of(metadata)),
                parent: Some(parent),
            }
        } else {
            FileState {
                v: 1,
                blob: None,
                size: None,
                mode: None,
                parent: Some(parent),
            }
        };
        state.stage_seq += 1;
        let token = format!("stage-{}", state.stage_seq);
        state.staged.insert(
            token.clone(),
            StagedCapture {
                checkpoint_file: current_file,
                path: path.to_string(),
                row,
            },
        );
        Ok(StageResult {
            staged: true,
            token: Some(token),
            warnings,
        })
    }

    pub fn commit_first_touch(&self, session_id: &str, token: &str) -> StoreResult<CaptureResult> {
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        self.assert_usable(&session, &state, Some(session_id))?;
        let Some(stage) = state.staged.remove(token) else {
            return Ok(CaptureResult {
                recorded: false,
                warnings: Vec::new(),
            });
        };
        let Some(index) = state
            .order
            .iter()
            .rposition(|checkpoint| checkpoint.file == stage.checkpoint_file)
        else {
            if let Some(blob) = stage.row.blob.as_deref() {
                self.cleanup_orphan_blob(session_id, &state, blob);
            }
            return Ok(CaptureResult {
                recorded: false,
                warnings: Vec::new(),
            });
        };
        if state.order[index]
            .checkpoint
            .files
            .contains_key(&stage.path)
        {
            if let Some(blob) = stage.row.blob.as_deref() {
                self.cleanup_orphan_blob(session_id, &state, blob);
            }
            return Ok(CaptureResult {
                recorded: false,
                warnings: Vec::new(),
            });
        }
        state.order[index]
            .checkpoint
            .files
            .insert(stage.path.clone(), stage.row.clone());
        let json = match checkpoint_to_json(&state.order[index].checkpoint) {
            Ok(json) => json,
            Err(error) => {
                state.order[index]
                    .checkpoint
                    .files
                    .shift_remove(&stage.path);
                if let Some(blob) = stage.row.blob.as_deref() {
                    self.cleanup_orphan_blob(session_id, &state, blob);
                }
                return Err(error.into());
            }
        };
        if let Err(error) = write_json_atomic(&state.order[index].file, &json) {
            state.order[index]
                .checkpoint
                .files
                .shift_remove(&stage.path);
            if let Some(blob) = stage.row.blob.as_deref() {
                self.cleanup_orphan_blob(session_id, &state, blob);
            }
            return Err(error.into());
        }
        Ok(CaptureResult {
            recorded: true,
            warnings: Vec::new(),
        })
    }

    pub fn discard_first_touch(&self, session_id: &str, token: &str) -> StoreResult<()> {
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        if let Some(stage) = state.staged.remove(token) {
            if let Some(blob) = stage.row.blob.as_deref() {
                self.cleanup_orphan_blob(session_id, &state, blob);
            }
        }
        Ok(())
    }

    fn cleanup_orphan_blob(&self, session_id: &str, state: &SessionState, blob: &str) {
        let referenced = state.order.iter().any(|checkpoint| {
            checkpoint
                .checkpoint
                .files
                .values()
                .any(|row| row.blob.as_deref() == Some(blob))
        }) || state
            .staged
            .values()
            .any(|stage| stage.row.blob.as_deref() == Some(blob));
        if !referenced {
            let _ = remove_file_force(&self.versions_dir(session_id).join(blob));
        }
    }

    fn first_row_after(&self, state: &SessionState, time: f64, path: &str) -> Option<FileState> {
        for checkpoint in &state.order {
            if checkpoint.checkpoint.time <= time {
                continue;
            }
            if let Some(row) = checkpoint.checkpoint.files.get(path) {
                return Some(row.clone());
            }
        }
        None
    }

    fn plan_locked(&self, session_id: &str, state: &SessionState, message_id: &str) -> RestorePlan {
        let Some(target) = state
            .order
            .iter()
            .find(|checkpoint| checkpoint.checkpoint.message_id == message_id)
        else {
            return RestorePlan {
                actions: Vec::new(),
                skipped: Vec::new(),
                failed: Vec::new(),
                no_checkpoint: true,
            };
        };
        let latest = state.order.last().expect("target exists");
        let mut actions = Vec::new();
        let mut skipped = Vec::new();
        let mut failed = Vec::new();
        for path in latest.checkpoint.files.keys() {
            let row = target
                .checkpoint
                .files
                .get(path)
                .cloned()
                .or_else(|| self.first_row_after(state, target.checkpoint.time, path));
            let Some(row) = row else {
                skipped.push(SkippedPath {
                    path: path.clone(),
                    reason: SkipReason::Missing,
                });
                continue;
            };
            let Some(parent) = row.parent.clone() else {
                skipped.push(SkippedPath {
                    path: path.clone(),
                    reason: SkipReason::Parent,
                });
                continue;
            };
            let target_path = Path::new(path);
            if row.blob.is_none() {
                let live = match fs::symlink_metadata(target_path) {
                    Ok(metadata) => Some(Some(metadata)),
                    Err(error) if is_enoent(&error) => Some(None),
                    Err(_) => None,
                };
                if matches!(live, Some(None)) {
                    continue;
                }
                if let Some(Some(_)) = &live {
                    if !parent_still_matches(target_path, Some(&parent)) {
                        skipped.push(SkippedPath {
                            path: path.clone(),
                            reason: SkipReason::Parent,
                        });
                        continue;
                    }
                }
                if is_unsafe_target(target_path) {
                    skipped.push(SkippedPath {
                        path: path.clone(),
                        reason: SkipReason::Unsafe,
                    });
                    continue;
                }
                actions.push(PlannedAction::Delete {
                    path: path.clone(),
                    parent,
                });
                continue;
            }

            let source = self
                .versions_dir(session_id)
                .join(row.blob.as_ref().unwrap());
            let version = match fs::symlink_metadata(&source) {
                Ok(metadata) => metadata,
                Err(_) => {
                    failed.push(PathFailure {
                        path: path.clone(),
                        message: "recorded version is missing or has the wrong size".to_string(),
                    });
                    continue;
                }
            };
            let Some(size) = row.size else {
                failed.push(PathFailure {
                    path: path.clone(),
                    message: "recorded version is missing or has the wrong size".to_string(),
                });
                continue;
            };
            if !version.is_file() || version.len() != size {
                failed.push(PathFailure {
                    path: path.clone(),
                    message: "recorded version is missing or has the wrong size".to_string(),
                });
                continue;
            }
            if !parent_still_matches(target_path, Some(&parent)) {
                skipped.push(SkippedPath {
                    path: path.clone(),
                    reason: SkipReason::Parent,
                });
                continue;
            }
            if is_unsafe_target(target_path) {
                skipped.push(SkippedPath {
                    path: path.clone(),
                    reason: SkipReason::Unsafe,
                });
                continue;
            }
            let live = fs::symlink_metadata(target_path).ok();
            if let Some(live) = &live {
                if live.is_file() && self.is_over_file_cap(Some(live.len())) {
                    skipped.push(SkippedPath {
                        path: path.clone(),
                        reason: SkipReason::Oversized,
                    });
                    continue;
                }
            }
            if let Some(live) = &live {
                if live.is_file()
                    && live.len() == size
                    && live
                        .modified()
                        .ok()
                        .zip(version.modified().ok())
                        .is_some_and(|(live, version)| live < version)
                {
                    continue;
                }
                if live.is_file() {
                    match same_file_bytes(&source, target_path) {
                        Ok(true) => continue,
                        Ok(false) => {}
                        Err(error) => {
                            failed.push(PathFailure {
                                path: path.clone(),
                                message: error.to_string(),
                            });
                            continue;
                        }
                    }
                }
            }
            actions.push(PlannedAction::Restore {
                path: path.clone(),
                source,
                size,
                mode: row.mode,
                parent,
            });
        }
        actions.sort_by(|a, b| compare_utf8(a.path(), b.path()));
        RestorePlan {
            actions,
            skipped,
            failed,
            no_checkpoint: false,
        }
    }

    pub fn preview(&self, session_id: &str, message_id: &str) -> StoreResult<PreviewResult> {
        let session = self.session(session_id);
        let state = lock(&session.state);
        self.assert_usable(&session, &state, None)?;
        let plan = self.plan_locked(session_id, &state, message_id);
        let mut files: Vec<FileImpact> = plan
            .actions
            .iter()
            .map(|action| FileImpact {
                path: action.path().to_string(),
                action: if action.is_delete() {
                    "delete"
                } else {
                    "restore"
                },
            })
            .collect();
        files.sort_by(|a, b| compare_utf8(&a.path, &b.path));
        let mut skipped = plan.skipped;
        skipped.sort_by(|a, b| compare_utf8(&a.path, &b.path));
        Ok(PreviewResult {
            files,
            skipped,
            no_checkpoint: plan.no_checkpoint,
        })
    }

    pub fn restore_after(&self, session_id: &str, message_id: &str) -> StoreResult<RestoreOutcome> {
        let session = self.session(session_id);
        let state = lock(&session.state);
        self.assert_usable(&session, &state, None)?;
        let plan = self.plan_locked(session_id, &state, message_id);
        let mut restored = Vec::new();
        let mut deleted = Vec::new();
        let mut skipped = plan.skipped;
        let mut failed = plan.failed;
        if plan.no_checkpoint {
            return Ok(RestoreOutcome {
                restored,
                deleted,
                skipped,
                failed,
                no_checkpoint: true,
            });
        }
        for action in plan.actions {
            let path = action.path().to_string();
            let parent = action.parent().to_string();
            if !parent_still_matches(Path::new(&path), Some(&parent)) {
                skipped.push(SkippedPath {
                    path: path.clone(),
                    reason: SkipReason::Parent,
                });
                continue;
            }
            if is_unsafe_target(Path::new(&path)) {
                skipped.push(SkippedPath {
                    path: path.clone(),
                    reason: SkipReason::Unsafe,
                });
                continue;
            }
            if action.is_delete() {
                match fs::remove_file(&path) {
                    Ok(()) => deleted.push(path),
                    Err(error) if is_enoent(&error) => {}
                    Err(error) => failed.push(PathFailure {
                        path,
                        message: error.to_string(),
                    }),
                }
                continue;
            }
            let PlannedAction::Restore {
                source, size, mode, ..
            } = action
            else {
                unreachable!("delete was handled above");
            };
            match self.apply_restore(&path, &source, size, mode) {
                Ok(()) => restored.push(path),
                Err(error) => failed.push(PathFailure {
                    path,
                    message: error.to_string(),
                }),
            }
        }
        skipped.sort_by(|a, b| compare_utf8(&a.path, &b.path));
        failed.sort_by(|a, b| compare_utf8(&a.path, &b.path));
        Ok(RestoreOutcome {
            restored,
            deleted,
            skipped,
            failed,
            no_checkpoint: false,
        })
    }

    fn apply_restore(
        &self,
        path: &str,
        source: &Path,
        size: u64,
        mode: Option<u32>,
    ) -> StoreResult<()> {
        let target = Path::new(path);
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)?;
            }
        }
        let temp = append_suffix(target, ".rewind-tmp");
        let result = (|| -> io::Result<()> {
            let _ = remove_file_force(&temp);
            copy_exclusive(source, &temp)?;
            if fs::metadata(&temp)?.len() != size {
                let name = source
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default();
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("version {name} changed size during restore"),
                ));
            }
            if let Err(error) = fs::rename(&temp, target) {
                let Some(current) = fs::metadata(target).ok() else {
                    return Err(error);
                };
                if mode_of(&current) & 0o200 != 0 {
                    return Err(error);
                }
                chmod_best_effort(target, mode_of(&current) | 0o200);
                fs::rename(&temp, target)?;
            }
            if let Some(mode) = mode {
                chmod_best_effort(target, mode);
            }
            Ok(())
        })();
        let _ = remove_file_force(&temp);
        result.map_err(StoreError::from)
    }

    pub fn read_store_version(&self, session_id: &str) -> StoreResult<Option<u64>> {
        let path = self.session_dir(session_id).join(META_FILE);
        let Ok(bytes) = fs::read(&path) else {
            return Ok(None);
        };
        let raw = String::from_utf8_lossy(&bytes);
        let Ok(value) = serde_json::from_str::<Value>(&raw) else {
            return Ok(None);
        };
        Ok(parse_meta(&value).map(|meta| meta.store))
    }

    pub fn delete_session(&self, session_id: &str) -> StoreResult<DeleteSessionReport> {
        let session = self.session(session_id);
        let mut state = lock(&session.state);
        let removed = self.remove_session_directory(&safe_session_id(session_id));
        self.detach_session(session_id, &session, &mut state);
        Ok(DeleteSessionReport { removed: removed? })
    }

    pub fn prune_stale(
        &self,
        keep_active_id: Option<&str>,
        max_age_days: f64,
        dry_run: bool,
    ) -> StoreResult<PruneStaleReport> {
        if !max_age_days.is_finite() || max_age_days <= 0.0 {
            return Err(StoreError::Range(
                "pruneStale: maxAgeDays must be a positive finite number".to_string(),
            ));
        }
        let cutoff_ms = now_ms() - max_age_days * 86_400_000.0;
        let mut scanned = 0u64;
        let mut deleted = 0u64;
        let mut freed_bytes = 0u64;
        let mut kept = 0u64;
        let mut remaining_bytes = 0u64;
        let mut skipped_active = 0u64;
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(error) if is_enoent(&error) => {
                return Ok(PruneStaleReport {
                    scanned,
                    deleted,
                    freed_bytes,
                    kept,
                    remaining_bytes,
                    skipped_active,
                    dry_run,
                });
            }
            Err(error) => return Err(error.into()),
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let full = self.root.join(&name);
            match fs::symlink_metadata(&full) {
                Ok(metadata) if metadata.is_dir() => {}
                _ => continue,
            }
            scanned += 1;
            if keep_active_id.is_some_and(|active| safe_session_id(active) == name) {
                skipped_active += 1;
                remaining_bytes = remaining_bytes.saturating_add(dir_size_and_last_active(&full).0);
                continue;
            }
            let (size, last_active_ms) = dir_size_and_last_active(&full);
            if last_active_ms < cutoff_ms {
                deleted += 1;
                freed_bytes = freed_bytes.saturating_add(size);
                if !dry_run {
                    self.remove_session_directory(&name)?;
                }
            } else {
                kept += 1;
                remaining_bytes = remaining_bytes.saturating_add(size);
            }
        }
        if !dry_run {
            self.forget_missing_sessions();
        }
        Ok(PruneStaleReport {
            scanned,
            deleted,
            freed_bytes,
            kept,
            remaining_bytes,
            skipped_active,
            dry_run,
        })
    }

    fn remove_session_directory(&self, name: &str) -> StoreResult<bool> {
        let dir = self.root.join(name);
        match fs::symlink_metadata(&dir) {
            Ok(metadata) if metadata.is_dir() => {
                remove_path_force(&dir, true)?;
                Ok(true)
            }
            Ok(_) => Ok(false),
            Err(error) if is_enoent(&error) => Ok(false),
            Err(error) => Err(error.into()),
        }
    }

    fn detach_session(&self, session_id: &str, session: &Arc<Session>, state: &mut SessionState) {
        Self::reset_state(state);
        session.loaded.store(false, AtomicOrdering::Release);
        let mut sessions = lock(&self.sessions);
        if sessions
            .get(session_id)
            .is_some_and(|current| Arc::ptr_eq(current, session))
        {
            sessions.remove(session_id);
        }
    }

    fn forget_missing_sessions(&self) {
        let entries: Vec<(String, Arc<Session>)> = lock(&self.sessions)
            .iter()
            .map(|(session_id, session)| (session_id.clone(), Arc::clone(session)))
            .collect();
        for (session_id, session) in entries {
            let present = match fs::metadata(self.session_dir(&session_id)) {
                Ok(_) => true,
                Err(error) if is_enoent(&error) => false,
                Err(_) => true,
            };
            if present {
                continue;
            }
            let mut state = lock(&session.state);
            self.detach_session(&session_id, &session, &mut state);
        }
    }
}
