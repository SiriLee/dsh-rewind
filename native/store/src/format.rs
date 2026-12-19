//! v3 naming, JSON codecs and structural validation.
//!
//! Number checks mirror JS `JSON.parse`/`Number.isSafeInteger`; id sanitization
//! runs over UTF-16 code units so it matches the JS regex.

use indexmap::IndexMap;
use serde::{Serialize, Serializer};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use crate::fs::is_absolute_path;

pub const CURRENT_STORE_VERSION: u64 = 3;
pub const CHECKPOINTS_DIR: &str = "checkpoints";
pub const VERSIONS_DIR: &str = "versions";
pub const META_FILE: &str = "meta.json";
pub const RETAINED_CHECKPOINTS: usize = 100;

const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

#[derive(Clone, Debug, Serialize)]
pub struct FileState {
    pub v: u64,
    pub blob: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
}

#[derive(Clone, Debug)]
pub struct Checkpoint {
    pub message_id: String,
    pub time: f64,
    pub files: IndexMap<String, FileState>,
}

#[derive(Clone, Debug)]
pub struct StoreMeta {
    pub store: u64,
    pub session_format: f64,
}

fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(DIGITS[(byte >> 4) as usize] as char);
        out.push(DIGITS[(byte & 0x0f) as usize] as char);
    }
    out
}

fn short_hash(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    hex(&digest)[..8].to_string()
}

fn path_hash(path: &str) -> String {
    let digest = Sha256::digest(path.as_bytes());
    hex(&digest)[..16].to_string()
}

fn sanitize_id(value: &str) -> String {
    let mut out = String::new();
    for unit in value.encode_utf16() {
        let replacement = if unit <= 0x7f {
            let ch = unit as u8 as char;
            (ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-')).then_some(ch)
        } else {
            None
        };
        out.push(replacement.unwrap_or('_'));
    }
    out
}

pub fn safe_file_id(value: &str) -> String {
    sanitize_id(value)
}

pub fn safe_session_id(session_id: &str) -> String {
    let safe = sanitize_id(session_id);
    if safe.is_empty() || safe == "." || safe == ".." {
        "session".to_string()
    } else {
        safe
    }
}

pub fn checkpoint_file_name(message_id: &str) -> String {
    format!(
        "{}-{}.json",
        safe_file_id(message_id),
        short_hash(message_id)
    )
}

pub fn version_file_name(path: &str, version: u64) -> String {
    format!("{}@v{}", path_hash(path), version)
}

pub fn is_version_file_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    if bytes.len() < 19
        || !bytes[..16]
            .iter()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
    {
        return false;
    }
    if &bytes[16..18] != b"@v" || !(b'1'..=b'9').contains(&bytes[18]) {
        return false;
    }
    bytes[19..].iter().all(u8::is_ascii_digit)
}

fn number(value: &Value) -> Option<f64> {
    value.as_f64().filter(|value| value.is_finite())
}

fn safe_positive_integer(value: &Value) -> Option<u64> {
    let value = number(value)?;
    (value > 0.0 && value.fract() == 0.0 && value <= MAX_SAFE_INTEGER).then_some(value as u64)
}

fn safe_non_negative_integer(value: &Value) -> Option<u64> {
    let value = number(value)?;
    (value >= 0.0 && value.fract() == 0.0 && value <= MAX_SAFE_INTEGER).then_some(value as u64)
}

pub fn parse_meta(raw: &Value) -> Option<StoreMeta> {
    let record = raw.as_object()?;
    let store = safe_positive_integer(record.get("store")?)?;
    let session_format = number(record.get("sessionFormat")?)?;
    (session_format > 0.0 && session_format.fract() == 0.0 && session_format <= MAX_SAFE_INTEGER)
        .then_some(StoreMeta {
            store,
            session_format,
        })
}

fn parse_file_state(raw: &Value) -> Option<FileState> {
    let record = raw.as_object()?;
    let v = safe_positive_integer(record.get("v")?)?;
    let blob = match record.get("blob")? {
        Value::Null => None,
        Value::String(name) if is_version_file_name(name) => Some(name.clone()),
        _ => return None,
    };
    let size = if blob.is_none() {
        if record.contains_key("size") {
            return None;
        }
        None
    } else {
        Some(safe_non_negative_integer(record.get("size")?)?)
    };
    let mode = match record.get("mode") {
        None => None,
        Some(value) => {
            let mode = safe_non_negative_integer(value)?;
            if mode > 0o7777 {
                return None;
            }
            Some(mode as u32)
        }
    };
    let parent = match record.get("parent") {
        None => None,
        Some(Value::String(parent)) if !parent.is_empty() => Some(parent.clone()),
        Some(_) => return None,
    };
    Some(FileState {
        v,
        blob,
        size,
        mode,
        parent,
    })
}

pub fn parse_checkpoint(raw: &Value) -> Option<Checkpoint> {
    let record = raw.as_object()?;
    if number(record.get("store")?) != Some(CURRENT_STORE_VERSION as f64) {
        return None;
    }
    let message_id = match record.get("messageId")? {
        Value::String(value) if !value.is_empty() => value.clone(),
        _ => return None,
    };
    let time = number(record.get("time")?)?;
    if time < 0.0 {
        return None;
    }
    let raw_files: &Map<String, Value> = record.get("files")?.as_object()?;
    let mut files = IndexMap::with_capacity(raw_files.len());
    for (path, value) in raw_files {
        if !is_absolute_path(path) {
            return None;
        }
        files.insert(path.clone(), parse_file_state(value)?);
    }
    Some(Checkpoint {
        message_id,
        time,
        files,
    })
}

fn serialize_number<S: Serializer>(value: &f64, serializer: S) -> Result<S::Ok, S::Error> {
    // Keep integer fields in JSON.stringify's decimal form (no trailing `.0`).
    if !value.is_finite() {
        return serializer.serialize_unit();
    }
    if *value == 0.0 {
        return serializer.serialize_u64(0);
    }
    if value.fract() == 0.0 {
        if *value > 0.0 && *value <= MAX_SAFE_INTEGER {
            return serializer.serialize_u64(*value as u64);
        }
        if *value < 0.0 && *value >= -MAX_SAFE_INTEGER {
            return serializer.serialize_i64(*value as i64);
        }
    }
    serializer.serialize_f64(*value)
}

#[derive(Serialize)]
struct CheckpointJson<'a> {
    store: u64,
    #[serde(rename = "messageId")]
    message_id: &'a str,
    #[serde(serialize_with = "serialize_number")]
    time: f64,
    files: &'a IndexMap<String, FileState>,
}

pub fn checkpoint_to_json(checkpoint: &Checkpoint) -> Result<String, serde_json::Error> {
    serde_json::to_string(&CheckpointJson {
        store: CURRENT_STORE_VERSION,
        message_id: &checkpoint.message_id,
        time: checkpoint.time,
        files: &checkpoint.files,
    })
}

#[derive(Serialize)]
struct MetaJson {
    store: u64,
    #[serde(rename = "sessionFormat", serialize_with = "serialize_number")]
    session_format: f64,
}

pub fn meta_to_json(store: u64, session_format: f64) -> Result<String, serde_json::Error> {
    serde_json::to_string(&MetaJson {
        store,
        session_format,
    })
}
