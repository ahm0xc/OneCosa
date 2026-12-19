// OneCosa is a macOS-only Tauri app. The opaque window setup is configured in
// tauri.conf.json and almost all app logic lives in the React frontend. The Rust
// side adds the native "Settings…" menu item (Cmd+,) and the window it opens.

use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder,
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem},
};

const SETTINGS_WINDOW: &str = "settings";
const SETTINGS_MENU_ID: &str = "settings";

/// Shows the settings window, creating it the first time and focusing it afterwards.
fn open_settings(app: &AppHandle) {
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
    .inner_size(460.0, 560.0)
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
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .menu(|app| build_menu(app))
        .on_menu_event(|app, event| {
            if event.id() == SETTINGS_MENU_ID {
                open_settings(app);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running OneCosa");
}
