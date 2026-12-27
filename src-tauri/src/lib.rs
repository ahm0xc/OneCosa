// OneCosa is a Tauri app for macOS and Windows. The window setup is configured in
// tauri.conf.json (tauri.windows.conf.json holds the Windows overrides) and almost all
// app logic lives in the React frontend. The Rust side adds the Settings window, the
// menu bar / system tray icon, and the preferences that control where the app shows up.
//
// macOS: "Settings…" (Cmd+,) sits in the app menu, and closing the board hides it while
// the app keeps running in the menu bar and, optionally, the Dock.
// Windows: there is no menu bar. The frontend draws its own title bar and opens Settings
// through the `open_settings_window` command; closing the board hides it to the system
// tray, or quits the app when the tray icon is turned off.
//
// Tasks and projects are saved to a file by store.rs. `onecosa --mcp` skips the app
// entirely and serves that file to AI assistants (mcp.rs).

mod board;
mod mcp;
mod store;

use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
#[cfg(target_os = "macos")]
use tauri::{RunEvent, image::Image, menu::MenuItemKind};

const MAIN_WINDOW: &str = "main";
const SETTINGS_WINDOW: &str = "settings";
#[cfg(target_os = "macos")]
const SETTINGS_MENU_ID: &str = "settings";
const TRAY_OPEN_ID: &str = "tray-open";
const TRAY_SETTINGS_ID: &str = "tray-settings";
const TRAY_QUIT_ID: &str = "tray-quit";
const TRAY_ID: &str = "main";
const SETTINGS_FILE: &str = "settings.json";
/// Sent to the board when something else, such as the MCP server, changed the tasks.
const STATE_CHANGED_EVENT: &str = "state-changed";
/// The argument that starts the MCP server instead of the app.
pub const MCP_FLAG: &str = "--mcp";
/// Windows shows one preference fewer (there is no Dock row), so its window is shorter.
const SETTINGS_HEIGHT: f64 = if cfg!(target_os = "macos") { 734.0 } else { 668.0 };

/// Preferences that live on the Rust side because they are applied at launch, before any
/// webview exists. The settings window reads and writes them through the commands below.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    /// Show the OneCosa icon in the macOS menu bar or the Windows system tray.
    show_menu_bar_icon: bool,
    /// Keep the Dock icon after the last window is closed. macOS only.
    keep_in_dock: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { show_menu_bar_icon: true, keep_in_dock: false }
    }
}

struct SettingsState(Mutex<Settings>);

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(SETTINGS_FILE))
}

fn load_settings(app: &AppHandle) -> Settings {
    settings_path(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn save_settings(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app).ok_or("no config directory")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    let raw = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
    fs::write(path, raw).map_err(|error| error.to_string())
}

fn current_settings(app: &AppHandle) -> Settings {
    app.state::<SettingsState>().0.lock().map(|guard| *guard).unwrap_or_default()
}

/// Whether one of the app's windows is on screen. A minimized window counts, because it
/// lives in the Dock and the Dock icon has to stay for it.
#[cfg(target_os = "macos")]
fn window_is_showing(app: &AppHandle, label: &str) -> bool {
    app.get_webview_window(label).is_some_and(|window| {
        window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false)
    })
}

/// Shows or hides the Dock icon to match the preferences and what is on screen.
///
/// The icon is always there while a window is open. Once the last one is closed it goes
/// away, unless the user chose to keep it. If the menu bar icon is off too, the Dock icon
/// stays no matter what, otherwise the running app could not be reached at all.
///
/// `closing` names a window that is on its way out and should not be counted, because
/// hide/destroy may not have taken effect yet when this runs.
#[cfg(target_os = "macos")]
fn sync_dock(app: &AppHandle, closing: Option<&str>) {
    let settings = current_settings(app);
    let any_window = [MAIN_WINDOW, SETTINGS_WINDOW]
        .into_iter()
        .filter(|label| Some(*label) != closing)
        .any(|label| window_is_showing(app, label));
    let visible = any_window || settings.keep_in_dock || !settings.show_menu_bar_icon;
    let _ = app.set_dock_visibility(visible);
}

/// Only macOS has a Dock icon to show and hide.
#[cfg(not(target_os = "macos"))]
fn sync_dock(_app: &AppHandle, _closing: Option<&str>) {}

/// Puts the Dock icon back before a window is shown, or macOS won't give it focus.
fn show_dock(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_dock_visibility(true);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

fn sync_tray(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_visible(current_settings(app).show_menu_bar_icon);
    }
}

#[tauri::command]
fn get_settings(state: State<SettingsState>) -> Settings {
    state.0.lock().map(|guard| *guard).unwrap_or_default()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<SettingsState>,
    settings: Settings,
) -> Result<Settings, String> {
    *state.0.lock().map_err(|error| error.to_string())? = settings;
    save_settings(&app, &settings)?;
    sync_tray(&app);
    sync_dock(&app, None);
    // Without a tray icon a hidden board could not be reached again on Windows.
    #[cfg(not(target_os = "macos"))]
    if !settings.show_menu_bar_icon {
        reveal_main_if_hidden(&app);
    }
    Ok(settings)
}

/// Where the tasks are saved, and the last `rev` of that file the board knows about.
struct BoardStore {
    dir: PathBuf,
    seen_rev: Mutex<u64>,
}

/// The state commands are async so the file work stays off the main thread.
#[tauri::command]
async fn load_state(store: State<'_, Arc<BoardStore>>) -> Result<store::AppState, String> {
    let mut seen = store.seen_rev.lock().map_err(|error| error.to_string())?;
    let state = store::read_or_reset(&store.dir)?;
    *seen = state.rev;
    Ok(state)
}

#[tauri::command]
async fn save_state(
    store: State<'_, Arc<BoardStore>>,
    state: store::AppState,
    base_rev: u64,
) -> Result<store::SaveOutcome, String> {
    let mut seen = store.seen_rev.lock().map_err(|error| error.to_string())?;
    let outcome = store::save_if_current(&store.dir, state, base_rev)?;
    *seen = outcome.rev;
    Ok(outcome)
}

/// Brings over the tasks an older version kept in the webview's local storage.
#[tauri::command]
async fn import_state(
    store: State<'_, Arc<BoardStore>>,
    state: store::AppState,
) -> Result<store::AppState, String> {
    let mut seen = store.seen_rev.lock().map_err(|error| error.to_string())?;
    let merged = store::import(&store.dir, state)?;
    *seen = merged.rev;
    Ok(merged)
}

/// How an AI assistant starts the MCP server: this same program with `--mcp`.
#[derive(Serialize)]
struct McpCommand {
    command: String,
    args: [&'static str; 1],
}

#[tauri::command]
fn mcp_command() -> Result<McpCommand, String> {
    let path = std::env::current_exe().map_err(|error| error.to_string())?;
    Ok(McpCommand { command: path.to_string_lossy().into_owned(), args: [MCP_FLAG] })
}

/// Tells the board when the state file was changed by someone else. The file is small and
/// only its modified time is checked, so polling is cheap and needs no file watcher.
fn watch_state(app: AppHandle, store: Arc<BoardStore>) {
    thread::spawn(move || {
        let mut last = store::modified(&store.dir);
        loop {
            thread::sleep(Duration::from_millis(700));
            let modified = store::modified(&store.dir);
            if modified == last {
                continue;
            }
            last = modified;
            let Ok(state) = store::read(&store.dir) else { continue };
            {
                let Ok(mut seen) = store.seen_rev.lock() else { continue };
                if *seen == state.rev {
                    continue;
                }
                *seen = state.rev;
            }
            let _ = app.emit_to(MAIN_WINDOW, STATE_CHANGED_EVENT, &state);
        }
    });
}

/// Opens the settings window from the frontend (the title-bar button and Ctrl+, on Windows).
/// It is async on purpose: a sync command runs on the main thread, and creating a window
/// from there deadlocks on Windows.
#[tauri::command]
async fn open_settings_window(app: AppHandle) {
    open_settings(&app);
}

#[cfg(not(target_os = "macos"))]
fn reveal_main_if_hidden(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        if !window.is_visible().unwrap_or(true) {
            let _ = window.show();
        }
    }
}

/// Brings the main board window back, whether it was hidden, minimized or buried.
fn show_main(app: &AppHandle) {
    show_dock(app);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The menu bar / system tray icon. On macOS it is a template image (black plus alpha),
/// so the system tints it to match the menu bar in light mode, dark mode and over any
/// wallpaper. Windows does not tint tray icons, so it gets the full-color app icon.
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, TRAY_OPEN_ID, "Open OneCosa", true, None::<&str>)?,
            &MenuItem::with_id(app, TRAY_SETTINGS_ID, "Settings…", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, TRAY_QUIT_ID, "Quit OneCosa", true, None::<&str>)?,
        ],
    )?;

    let builder = TrayIconBuilder::with_id(TRAY_ID);
    #[cfg(target_os = "macos")]
    let builder = builder.icon_templated(Image::from_bytes(include_bytes!("../icons/tray.png"))?);
    #[cfg(not(target_os = "macos"))]
    let builder = match app.default_window_icon() {
        Some(icon) => builder.icon(icon.clone()),
        None => builder,
    };

    builder
        .tooltip("OneCosa")
        .menu(&menu)
        // A left click opens the board; the menu is on right click.
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_OPEN_ID => show_main(app),
            TRAY_SETTINGS_ID => open_settings(app),
            TRAY_QUIT_ID => app.exit(0),
            _ => {}
        })
        .build(app)?;

    Ok(())
}

/// Shows the settings window, creating it the first time and focusing it afterwards.
fn open_settings(app: &AppHandle) {
    // The settings window needs the Dock icon too while it is open.
    show_dock(app);
    if let Some(window) = app.get_webview_window(SETTINGS_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }

    // The same bundle serves both windows; `view=settings` makes the frontend render
    // the settings screen instead of the board.
    let result = WebviewWindowBuilder::new(
        app,
        SETTINGS_WINDOW,
        WebviewUrl::App("index.html?view=settings".into()),
    )
    .title("Settings")
    .inner_size(460.0, SETTINGS_HEIGHT)
    .resizable(false)
    .minimizable(false)
    .maximizable(false)
    .center()
    .build();

    if let Err(error) = result {
        eprintln!("failed to open the settings window: {error}");
    }
}

/// The stock macOS menu with "Settings…" (Cmd+,) added under the app menu's "About".
#[cfg(target_os = "macos")]
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    let settings = MenuItem::with_id(app, SETTINGS_MENU_ID, "Settings…", true, Some("CmdOrCtrl+,"))?;

    if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
        app_menu.insert_items(&[&PredefinedMenuItem::separator(app)?, &settings], 1)?;
    }

    Ok(menu)
}

fn context() -> tauri::Context {
    tauri::generate_context!()
}

/// Runs the MCP server on stdin and stdout until the assistant closes them.
pub fn run_mcp() {
    match store::data_dir(&context().config().identifier) {
        Ok(dir) => mcp::serve(&dir),
        Err(error) => {
            eprintln!("OneCosa can't find its data folder: {error}");
            std::process::exit(1);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Starting OneCosa again while it sits in the tray brings the running board back
    // instead of opening a second copy. macOS already does this on its own.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main(app);
    }));

    // Only macOS gets a menu bar; on Windows it would add a File/Edit/View strip to
    // every window.
    #[cfg(target_os = "macos")]
    let builder = builder.menu(|app| build_menu(app)).on_menu_event(|app, event| {
        if event.id() == SETTINGS_MENU_ID {
            open_settings(app);
        }
    });

    let app = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            open_settings_window,
            load_state,
            save_state,
            import_state,
            mcp_command
        ])
        .setup(|app| {
            let handle = app.handle();
            app.manage(SettingsState(Mutex::new(load_settings(handle))));
            build_tray(handle)?;
            sync_tray(handle);

            let store = Arc::new(BoardStore {
                dir: store::data_dir(&app.config().identifier)?,
                seen_rev: Mutex::new(0),
            });
            app.manage(store.clone());
            watch_state(handle.clone(), store);
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            match (window.label(), event) {
                // Closing the board hides it instead of quitting, so the app keeps
                // running. Cmd+Q and the tray's Quit still exit.
                (MAIN_WINDOW, WindowEvent::CloseRequested { api, .. }) => {
                    // Windows has no Dock to come back from: with the tray icon off,
                    // closing the board closes it for real and the app quits.
                    #[cfg(not(target_os = "macos"))]
                    if !current_settings(app).show_menu_bar_icon {
                        if let Some(settings) = app.get_webview_window(SETTINGS_WINDOW) {
                            let _ = settings.destroy();
                        }
                        return;
                    }
                    api.prevent_close();
                    let _ = window.hide();
                    sync_dock(app, Some(MAIN_WINDOW));
                }
                // The settings window really closes; the Dock icon may go with it.
                (SETTINGS_WINDOW, WindowEvent::Destroyed) => {
                    sync_dock(app, Some(SETTINGS_WINDOW));
                }
                _ => {}
            }
        })
        .build(context())
        .expect("error while building OneCosa");

    app.run(|_app, _event| {
        // Clicking the Dock icon while the board is hidden brings it back.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { has_visible_windows: false, .. } = _event {
            show_main(_app);
        }
    });
}
