//! Filesystem primitives.
//!
//! Path helpers follow Node's path rules (including Windows root-relative and
//! verbatim prefixes). Writes remain temp+rename with no fsync, matching the
//! store's crash model.

use std::ffi::OsString;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const COMPARE_CHUNK_BYTES: usize = 64 * 1024;

pub fn path_to_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

pub fn compare_utf8(a: &str, b: &str) -> std::cmp::Ordering {
    a.as_bytes().cmp(b.as_bytes())
}

pub fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name: OsString = path.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

pub fn is_enoent(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::NotFound
}

pub fn is_absolute_path(path: &str) -> bool {
    #[cfg(windows)]
    {
        let bytes = path.as_bytes();
        if bytes.is_empty() {
            return false;
        }
        if bytes[0] == b'/' || bytes[0] == b'\\' {
            return true;
        }
        bytes.len() > 2
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && (bytes[2] == b'/' || bytes[2] == b'\\')
    }
    #[cfg(not(windows))]
    {
        path.starts_with('/')
    }
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let absolute = path.is_absolute() || path.has_root();
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() && !absolute {
                    out.push("..");
                }
            }
            _ => out.push(component.as_os_str()),
        }
    }
    out
}

fn absolute_normalized(path: &Path) -> Option<PathBuf> {
    std::path::absolute(path)
        .ok()
        .map(|path| normalize_lexical(&path))
}

#[cfg(windows)]
fn strip_verbatim(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path
}

#[cfg(not(windows))]
fn strip_verbatim(path: PathBuf) -> PathBuf {
    path
}

pub fn realpath(path: &Path) -> io::Result<PathBuf> {
    fs::canonicalize(path).map(strip_verbatim)
}

fn parent_dir(path: &Path) -> PathBuf {
    match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent.to_path_buf(),
        Some(_) => PathBuf::from("."),
        None => path.to_path_buf(),
    }
}

fn nearest_existing_ancestor(dir: &Path) -> Option<PathBuf> {
    let mut current = dir.to_path_buf();
    loop {
        if fs::symlink_metadata(&current).is_ok() {
            return Some(current);
        }
        let parent = parent_dir(&current);
        if parent == current {
            return None;
        }
        current = parent;
    }
}

fn strip_prefix_paths(base: &Path, path: &Path) -> Option<PathBuf> {
    let base_components: Vec<Component<'_>> = base.components().collect();
    let path_components: Vec<Component<'_>> = path.components().collect();
    if path_components.len() < base_components.len() {
        return None;
    }
    for (base_component, path_component) in base_components.iter().zip(path_components.iter()) {
        let equal = if cfg!(windows) {
            base_component.as_os_str().to_string_lossy().to_lowercase()
                == path_component.as_os_str().to_string_lossy().to_lowercase()
        } else {
            base_component == path_component
        };
        if !equal {
            return None;
        }
    }
    let mut suffix = PathBuf::new();
    for component in &path_components[base_components.len()..] {
        suffix.push(component.as_os_str());
    }
    Some(suffix)
}

pub fn location_pin(path: &Path) -> Option<String> {
    // Node's `realpath(dirname(path))`, falling back to the nearest surviving
    // ancestor plus the missing segments when the directory does not exist yet.
    let dir = parent_dir(path);
    match realpath(&dir) {
        Ok(real) => return Some(path_to_string(&real)),
        Err(error) if is_enoent(&error) => {}
        Err(_) => return None,
    }
    let ancestor = nearest_existing_ancestor(&dir)?;
    let real = realpath(&ancestor).ok()?;
    let relative = absolute_normalized(&dir)?
        .strip_prefix(&absolute_normalized(&ancestor)?)
        .ok()?
        .to_path_buf();
    Some(path_to_string(&normalize_lexical(&real.join(relative))))
}

pub fn parent_still_matches(path: &Path, recorded: Option<&str>) -> bool {
    // A missing parent chain is allowed only while recorded stays strictly
    // inside the surviving ancestor it was pinned under.
    let Some(recorded) = recorded else {
        return false;
    };
    let dir = parent_dir(path);
    match realpath(&dir) {
        Ok(real) => return path_to_string(&real) == recorded,
        Err(error) if is_enoent(&error) => {}
        Err(_) => return false,
    }
    let Some(ancestor) = nearest_existing_ancestor(&dir) else {
        return false;
    };
    let Ok(real) = realpath(&ancestor) else {
        return false;
    };
    let Some(real) = absolute_normalized(&real) else {
        return false;
    };
    let Some(recorded) = absolute_normalized(Path::new(recorded)) else {
        return false;
    };
    strip_prefix_paths(&real, &recorded).is_some_and(|inside| !inside.as_os_str().is_empty())
}

pub fn same_file_bytes(a_path: &Path, b_path: &Path) -> io::Result<bool> {
    let sizes = (fs::metadata(a_path)?.len(), fs::metadata(b_path)?.len());
    if sizes.0 != sizes.1 {
        return Ok(false);
    }
    let mut a = File::open(a_path)?;
    let mut b = File::open(b_path)?;
    let mut a_chunk = vec![0u8; COMPARE_CHUNK_BYTES];
    let mut b_chunk = vec![0u8; COMPARE_CHUNK_BYTES];
    loop {
        let a_read = a.read(&mut a_chunk)?;
        let b_read = b.read(&mut b_chunk)?;
        if a_read != b_read {
            return Ok(false);
        }
        if a_read == 0 {
            return Ok(true);
        }
        if a_chunk[..a_read] != b_chunk[..b_read] {
            return Ok(false);
        }
    }
}

pub fn write_json_atomic(file: &Path, json: &str) -> io::Result<()> {
    let temp = append_suffix(file, ".tmp");
    let _ = remove_file_force(&temp);
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)?;
    output.write_all(json.as_bytes())?;
    drop(output);
    fs::rename(&temp, file)
}

pub fn is_trackable_file(path: &Path, metadata: &Metadata) -> bool {
    metadata.is_file() && file_nlink(path, metadata).is_ok_and(|links| links == 1)
}

pub fn is_unsafe_target(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Err(error) => !is_enoent(&error),
        Ok(metadata) => !is_trackable_file(path, &metadata),
    }
}

pub fn mode_of(metadata: &Metadata) -> u32 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        (metadata.permissions().mode() & 0o7777) as u32
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_READONLY: u32 = 0x1;
        if metadata.file_attributes() & FILE_ATTRIBUTE_READONLY != 0 {
            0o444
        } else {
            0o666
        }
    }
}

#[cfg(unix)]
fn file_nlink(_path: &Path, metadata: &Metadata) -> io::Result<u64> {
    use std::os::unix::fs::MetadataExt;
    Ok(metadata.nlink())
}

#[cfg(windows)]
fn file_nlink(path: &Path, _metadata: &Metadata) -> io::Result<u64> {
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
    };

    let file = OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle() as HANDLE, &mut info) };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(info.nNumberOfLinks as u64)
}

pub fn chmod_best_effort(path: &Path, mode: u32) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode));
    }
    #[cfg(windows)]
    {
        if let Ok(metadata) = fs::metadata(path) {
            let mut permissions = metadata.permissions();
            permissions.set_readonly(mode & 0o200 == 0);
            let _ = fs::set_permissions(path, permissions);
        }
    }
}

pub fn system_time_ms(time: SystemTime) -> f64 {
    match time.duration_since(UNIX_EPOCH) {
        Ok(duration) => duration.as_secs_f64() * 1000.0,
        Err(error) => -error.duration().as_secs_f64() * 1000.0,
    }
}

pub fn now_ms() -> f64 {
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(duration) => duration.as_millis() as f64,
        Err(error) => -(error.duration().as_millis() as f64),
    }
}

pub fn dir_size_and_last_active(dir: &Path) -> (u64, f64) {
    let mut size = 0u64;
    let mut last_active_ms = 0.0f64;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let metadata = match fs::symlink_metadata(&current) {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        if let Ok(modified) = metadata.modified() {
            let modified_ms = system_time_ms(modified);
            if modified_ms > last_active_ms {
                last_active_ms = modified_ms;
            }
        }
        if !metadata.is_dir() {
            size = size.saturating_add(metadata.len());
            continue;
        }
        let entries = match fs::read_dir(&current) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().ends_with(".tmp") {
                continue;
            }
            stack.push(entry.path());
        }
    }
    (size, last_active_ms)
}

pub fn remove_file_force(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Err(error) if is_enoent(&error) => Ok(()),
        Err(error) => Err(error),
        Ok(metadata) if metadata.is_dir() => Err(io::Error::new(
            io::ErrorKind::IsADirectory,
            "Is a directory",
        )),
        Ok(_) => fs::remove_file(path),
    }
}

pub fn remove_path_force(path: &Path, recursive: bool) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Err(error) if is_enoent(&error) => Ok(()),
        Err(error) => Err(error),
        Ok(metadata) if recursive && metadata.is_dir() => fs::remove_dir_all(path),
        Ok(metadata) if metadata.is_dir() => Err(io::Error::new(
            io::ErrorKind::IsADirectory,
            "Is a directory",
        )),
        Ok(_) => fs::remove_file(path),
    }
}

pub fn copy_exclusive(source: &Path, destination: &Path) -> io::Result<u64> {
    // Node's copyFile carries the source permissions onto the destination.
    let mut input = File::open(source)?;
    let permissions = input.metadata()?.permissions();
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(destination)?;
    let copied = io::copy(&mut input, &mut output)?;
    output.set_permissions(permissions)?;
    drop(output);
    Ok(copied)
}
