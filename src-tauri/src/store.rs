// Tasks and projects live in `state.json` in the app's config directory, next to
// `settings.json`. Two processes share it: the app itself and `onecosa --mcp`, the MCP
// server an AI assistant starts. Every write takes a lock, bumps `rev` and replaces the
// file in one rename, so neither side ever sees a half-written file.

use std::{
    env,
    fs::{self, File},
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};

const STATE_FILE: &str = "state.json";
const LOCK_FILE: &str = "state.lock";

/// Mirrors `ColumnId` in src/types.ts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Column {
    Later,
    Week,
    Today,
}

impl Column {
    pub fn label(self) -> &'static str {
        match self {
            Column::Later => "Later",
            Column::Week => "This Week",
            Column::Today => "Today",
        }
    }
}

/// Mirrors `Project` in src/types.ts.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub logo: Option<String>,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub created_at: i64,
}

/// Mirrors `Task` in src/types.ts.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub due_date: Option<String>,
    pub column: Column,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub completed_at: Option<i64>,
}

/// Mirrors `PersistedState` in src/types.ts, plus `rev`, which goes up by one on every
/// write and lets each side notice that the other one changed the file.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub rev: u64,
    #[serde(default)]
    pub projects: Vec<Project>,
    #[serde(default)]
    pub tasks: Vec<Task>,
    #[serde(default = "default_active_project")]
    pub active_project_id: String,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            version: default_version(),
            rev: 0,
            projects: Vec::new(),
            tasks: Vec::new(),
            active_project_id: default_active_project(),
        }
    }
}

fn default_version() -> u32 {
    1
}

fn default_color() -> String {
    "ink".into()
}

fn default_active_project() -> String {
    "all".into()
}

/// The folder Tauri calls `app_config_dir`: the platform's config folder plus the bundle
/// identifier. It is worked out by hand because the MCP server runs without a Tauri app,
/// and both sides must agree on it. `ONECOSA_DATA_DIR` overrides it, for tests.
pub fn data_dir(identifier: &str) -> Result<PathBuf, String> {
    if let Some(dir) = env::var_os("ONECOSA_DATA_DIR").filter(|value| !value.is_empty()) {
        return Ok(PathBuf::from(dir));
    }

    let var = |name: &str| env::var_os(name).filter(|value| !value.is_empty()).map(PathBuf::from);

    let base = if cfg!(target_os = "macos") {
        var("HOME").map(|home| home.join("Library").join("Application Support"))
    } else if cfg!(target_os = "windows") {
        var("APPDATA")
    } else {
        var("XDG_CONFIG_HOME").or_else(|| var("HOME").map(|home| home.join(".config")))
    };

    base.map(|dir| dir.join(identifier)).ok_or_else(|| "no config directory".to_string())
}

/// Holds the lock file for as long as it lives. Readers share it, writers own it.
struct Lock(#[allow(dead_code)] File);

fn lock(dir: &Path, exclusive: bool) -> Result<Lock, String> {
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let file = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOCK_FILE))
        .map_err(|error| error.to_string())?;
    if exclusive { file.lock() } else { file.lock_shared() }.map_err(|error| error.to_string())?;
    Ok(Lock(file))
}

fn read_unlocked(dir: &Path) -> Result<AppState, String> {
    let path = dir.join(STATE_FILE);
    let raw = match fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(AppState::default()),
        Err(error) => return Err(format!("couldn't read {}: {error}", path.display())),
    };
    serde_json::from_str(&raw).map_err(|error| format!("{} is damaged: {error}", path.display()))
}

fn write_unlocked(dir: &Path, state: &AppState) -> Result<(), String> {
    let raw = serde_json::to_string(state).map_err(|error| error.to_string())?;
    let temp = dir.join(format!("{STATE_FILE}.{}.tmp", std::process::id()));
    fs::write(&temp, raw).map_err(|error| error.to_string())?;
    fs::rename(&temp, dir.join(STATE_FILE)).map_err(|error| {
        let _ = fs::remove_file(&temp);
        error.to_string()
    })
}

/// The saved state, or an empty one when nothing was saved yet.
pub fn read(dir: &Path) -> Result<AppState, String> {
    let _lock = lock(dir, false)?;
    read_unlocked(dir)
}

/// Like `read`, but a damaged file is set aside as `state.damaged.json` and an empty state
/// is returned, so the app can still start.
pub fn read_or_reset(dir: &Path) -> Result<AppState, String> {
    let _lock = lock(dir, true)?;
    match read_unlocked(dir) {
        Ok(state) => Ok(state),
        Err(error) => {
            eprintln!("{error}");
            let path = dir.join(STATE_FILE);
            if path.exists() {
                fs::rename(&path, dir.join("state.damaged.json")).map_err(|error| error.to_string())?;
            }
            Ok(AppState::default())
        }
    }
}

/// Reads the state, lets `change` edit it, and saves it with the next `rev`. Nothing is
/// written when `change` fails.
pub fn mutate<T>(
    dir: &Path,
    change: impl FnOnce(&mut AppState) -> Result<T, String>,
) -> Result<T, String> {
    let _lock = lock(dir, true)?;
    let mut state = read_unlocked(dir)?;
    let result = change(&mut state)?;
    state.rev += 1;
    write_unlocked(dir, &state)?;
    Ok(result)
}

/// What the app gets back from a save: the new `rev`, or the newer state on disk when
/// someone else wrote in between and the save was dropped.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOutcome {
    pub rev: u64,
    pub conflict: Option<AppState>,
}

/// Saves the app's whole state, but only when the file is still at `base_rev`, the one
/// the app last saw.
pub fn save_if_current(dir: &Path, mut state: AppState, base_rev: u64) -> Result<SaveOutcome, String> {
    let _lock = lock(dir, true)?;
    let current = read_unlocked(dir)?;
    if current.rev != base_rev {
        return Ok(SaveOutcome { rev: current.rev, conflict: Some(current) });
    }
    state.rev = base_rev + 1;
    write_unlocked(dir, &state)?;
    Ok(SaveOutcome { rev: state.rev, conflict: None })
}

/// Adds the projects and tasks of `incoming` that are not saved yet. Used once, to bring
/// over the data older versions kept in the webview's local storage.
pub fn import(dir: &Path, incoming: AppState) -> Result<AppState, String> {
    let _lock = lock(dir, true)?;
    let mut state = read_or_default(dir);
    let fresh = state.rev == 0;

    for project in incoming.projects {
        if !state.projects.iter().any(|entry| entry.id == project.id) {
            state.projects.push(project);
        }
    }
    for task in incoming.tasks {
        if !state.tasks.iter().any(|entry| entry.id == task.id) {
            state.tasks.push(task);
        }
    }
    if fresh {
        state.active_project_id = incoming.active_project_id;
    }

    state.rev += 1;
    write_unlocked(dir, &state)?;
    Ok(state)
}

fn read_or_default(dir: &Path) -> AppState {
    read_unlocked(dir).unwrap_or_default()
}

/// When the state file was last written, used to spot changes without reading it.
pub fn modified(dir: &Path) -> Option<std::time::SystemTime> {
    fs::metadata(dir.join(STATE_FILE)).and_then(|meta| meta.modified()).ok()
}
