// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `onecosa --mcp` is the MCP server an AI assistant starts. It has to be picked out
    // before the app starts, or a second launch would only bring the running window forward.
    if std::env::args().skip(1).any(|arg| arg == onecosa_lib::MCP_FLAG) {
        onecosa_lib::run_mcp();
    } else {
        onecosa_lib::run();
    }
}
