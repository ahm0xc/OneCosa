// OneCosa is a macOS-only Tauri app. The opaque window setup is configured in
// tauri.conf.json and almost all app logic lives in the React frontend. The Rust
// side adds the native "Settings…" menu item (Cmd+,), the window it opens and the
// menu bar (tray) icon.

use tauri::{
    AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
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

/// Brings the main board window back, whether it was hidden, minimized or buried.
fn show_main(app: &AppHandle) {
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

    TrayIconBuilder::with_id("main")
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
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .menu(|app| build_menu(app))
        .setup(|app| {
            build_tray(app.handle())?;
            Ok(())
        })
        // Closing the board hides it instead of quitting, so the menu bar icon keeps
        // working. Cmd+Q and the tray's Quit still exit.
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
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
