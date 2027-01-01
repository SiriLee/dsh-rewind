//! Node-API boundary.
//!
//! Blocking store work runs on N-API async tasks. Every result crosses as a
//! JSON frame (`{ok: true, value}` or `{ok: false, error}`) so the JS shell can
//! rehydrate the contract's error classes.

mod format;
mod fs;
mod store;

use std::path::PathBuf;
use std::sync::Arc;

use napi::bindgen_prelude::AsyncTask;
use napi::{Env, Result as NapiResult, Task};
use napi_derive::napi;
use serde::Serialize;

use store::{unsupported_message, StoreCore, StoreError, StoreResult};

struct JsonTask {
    job: Option<Box<dyn FnOnce() -> String + Send>>,
}

impl JsonTask {
    fn new(job: impl FnOnce() -> String + Send + 'static) -> Self {
        Self {
            job: Some(Box::new(job)),
        }
    }
}

impl Task for JsonTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> NapiResult<Self::Output> {
        let job = self.job.take().expect("store task runs once");
        Ok(job())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> NapiResult<Self::JsValue> {
        Ok(output)
    }
}

#[derive(Serialize)]
struct OkFrame<T> {
    ok: bool,
    value: T,
}

#[derive(Serialize)]
struct ErrorFrame<'a> {
    ok: bool,
    error: ErrorPayload<'a>,
}

#[derive(Serialize)]
struct ErrorPayload<'a> {
    kind: &'a str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<String>,
}

fn frame<T: Serialize>(result: StoreResult<T>) -> String {
    match result {
        Ok(value) => serde_json::to_string(&OkFrame { ok: true, value })
            .unwrap_or_else(|error| encode_error("error", error.to_string(), None, None)),
        Err(error) => match error {
            StoreError::Message(message) => encode_error("error", message, None, None),
            StoreError::Range(message) => encode_error("range", message, None, None),
            StoreError::UnsupportedVersion { version, source } => {
                let message = unsupported_message(version, &source);
                encode_error("unsupported-version", message, Some(version), Some(source))
            }
        },
    }
}

fn encode_error(
    kind: &str,
    message: String,
    version: Option<u64>,
    source: Option<String>,
) -> String {
    serde_json::to_string(&ErrorFrame {
        ok: false,
        error: ErrorPayload {
            kind,
            message,
            version,
            source,
        },
    })
    .unwrap_or_else(|_| {
        "{\"ok\":false,\"error\":{\"kind\":\"error\",\"message\":\"store bridge encoding failed\"}}"
            .to_string()
    })
}

#[napi(js_name = "SnapshotStore")]
struct NativeSnapshotStore {
    core: Arc<StoreCore>,
}

#[napi]
impl NativeSnapshotStore {
    #[napi(constructor)]
    pub fn new(root: String, max_file_bytes: f64) -> Self {
        Self {
            core: Arc::new(StoreCore::new(PathBuf::from(root), max_file_bytes)),
        }
    }

    #[napi]
    pub fn is_loaded(&self, session_id: String) -> bool {
        self.core.is_loaded(&session_id)
    }

    #[napi]
    pub fn exists(&self, path: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || frame(core.exists(&path))))
    }

    #[napi]
    pub fn load_session(
        &self,
        session_id: String,
        session_version: f64,
        message_ids: Vec<String>,
        force: bool,
    ) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.load_session(&session_id, session_version, &message_ids, force))
        }))
    }

    #[napi]
    pub fn create_checkpoints(
        &self,
        session_id: String,
        session_version: f64,
        message_ids: Vec<String>,
    ) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.create_checkpoints(&session_id, session_version, &message_ids))
        }))
    }

    #[napi]
    pub fn capture_first_touch(&self, session_id: String, path: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.capture_first_touch(&session_id, &path))
        }))
    }

    #[napi]
    pub fn stage_first_touch(&self, session_id: String, path: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.stage_first_touch(&session_id, &path))
        }))
    }

    #[napi]
    pub fn commit_first_touch(&self, session_id: String, token: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.commit_first_touch(&session_id, &token))
        }))
    }

    #[napi]
    pub fn discard_first_touch(&self, session_id: String, token: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.discard_first_touch(&session_id, &token))
        }))
    }

    #[napi]
    pub fn abandon_current(&self, session_id: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.abandon_current(&session_id))
        }))
    }

    #[napi]
    pub fn preview(&self, session_id: String, message_id: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.preview(&session_id, &message_id))
        }))
    }

    #[napi]
    pub fn restore_after(&self, session_id: String, message_id: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.restore_after(&session_id, &message_id))
        }))
    }

    #[napi]
    pub fn read_store_version(&self, session_id: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.read_store_version(&session_id))
        }))
    }

    #[napi]
    pub fn delete_session(&self, session_id: String) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.delete_session(&session_id))
        }))
    }

    #[napi]
    pub fn prune_stale(
        &self,
        keep_active_id: Option<String>,
        max_age_days: f64,
        dry_run: bool,
    ) -> AsyncTask<JsonTask> {
        let core = Arc::clone(&self.core);
        AsyncTask::new(JsonTask::new(move || {
            frame(core.prune_stale(keep_active_id.as_deref(), max_age_days, dry_run))
        }))
    }
}
