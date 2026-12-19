// OneCosa is a macOS-only Tauri app. The opaque window setup is configured in
// tauri.conf.json and all app logic lives in the React frontend.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .run(tauri::generate_context!())
        .expect("error while running OneCosa");
}
