// OneCosa is a macOS-only Tauri app. The opaque window setup is configured in
// tauri.conf.json and almost all app logic lives in the React frontend. The Rust
// side adds the native "Settings…" menu item (Cmd+,), the window it opens and the
// menu bar (tray) icon, plus the two preferences that control where the app shows up
// (menu bar and Dock).

use std::{fs, path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    image::Image,
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const MAIN_WINDOW: &str = "main";
const SETTINGS_WINDOW: &str = "settings";
const SETTINGS_MENU_ID: &str = "settings";
const TRAY_OPEN_ID: &str = "tray-open";
const TRAY_SETTINGS_ID: &str = "tray-settings";
const TRAY_QUIT_ID: &str = "tray-quit";
const TRAY_ID: &str = "main";
const SETTINGS_FILE: &str = "settings.json";

/// Preferences that live on the Rust side because they are applied at launch, before any
/// webview exists. The settings window reads and writes them through the commands below.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    /// Show the OneCosa icon in the macOS menu bar.
    show_menu_bar_icon: bool,
    /// Keep the Dock icon after the last window is closed.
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
fn sync_dock(app: &AppHandle, closing: Option<&str>) {
    let settings = current_settings(app);
    let any_window = [MAIN_WINDOW, SETTINGS_WINDOW]
        .into_iter()
        .filter(|label| Some(*label) != closing)
        .any(|label| window_is_showing(app, label));
    let visible = any_window || settings.keep_in_dock || !settings.show_menu_bar_icon;
    let _ = app.set_dock_visibility(visible);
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
    Ok(settings)
}

/// Brings the main board window back, whether it was hidden, minimized or buried.
fn show_main(app: &AppHandle) {
    // The Dock icon has to be back before the window, or macOS won't give it focus.
    let _ = app.set_dock_visibility(true);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The menu bar icon. It is a template image (black plus alpha), so macOS tints it to
/// match the menu bar in light mode, dark mode and over any wallpaper.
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

    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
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
    let _ = app.set_dock_visibility(true);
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
    .inner_size(460.0, 650.0)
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
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    let settings = MenuItem::with_id(app, SETTINGS_MENU_ID, "Settings…", true, Some("CmdOrCtrl+,"))?;

    if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
        app_menu.insert_items(&[&PredefinedMenuItem::separator(app)?, &settings], 1)?;
    }

    Ok(menu)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .menu(|app| build_menu(app))
        .invoke_handler(tauri::generate_handler![get_settings, update_settings])
        .setup(|app| {
            let handle = app.handle();
            app.manage(SettingsState(Mutex::new(load_settings(handle))));
            build_tray(handle)?;
            sync_tray(handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            match (window.label(), event) {
                // Closing the board hides it instead of quitting, so the app keeps
                // running. Cmd+Q and the tray's Quit still exit.
                (MAIN_WINDOW, WindowEvent::CloseRequested { api, .. }) => {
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
        .on_menu_event(|app, event| {
            if event.id() == SETTINGS_MENU_ID {
                open_settings(app);
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building OneCosa");

    app.run(|app, event| {
        // Clicking the Dock icon while the board is hidden brings it back.
        if let RunEvent::Reopen { has_visible_windows: false, .. } = event {
            show_main(app);
        }
    });
}
