// Wrapper around the Tauri CLI so local runs never share an identifier with the
// installed production app.
//
//   bun run tauri dev | build   -> io.somossa.onecosa.dev ("OneCosa Dev")
//   CI (GitHub Actions)         -> io.somossa.onecosa     (plain tauri.conf.json)
//   TAURI_PROD=1 bun run tauri build -> force the production identifier locally
//
// The identifier decides where macOS keeps the app's data (the webview's
// localStorage, caches, preferences), so the dev app has its own separate data.
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const usesDevConfig =
  ["dev", "build"].includes(args[0]) &&
  !process.env.CI &&
  !process.env.TAURI_PROD &&
  !args.includes("--config") &&
  !args.includes("-c");

if (usesDevConfig) {
  args.push("--config", "src-tauri/tauri.dev.conf.json");
  console.log("[tauri] using dev identifier io.somossa.onecosa.dev");
}

const { status } = spawnSync("tauri", args, { stdio: "inherit" });
process.exit(status ?? 1);
