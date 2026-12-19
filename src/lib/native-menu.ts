import { isTauri } from "@tauri-apps/api/core";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import {
  Menu,
  type MenuItemOptions,
  type PredefinedMenuItemOptions,
} from "@tauri-apps/api/menu";

export type NativeMenuEntry =
  | { separator: true }
  | { text: string; action: () => void };

let openNativeMenu: Menu | null = null;

/**
 * Shows a native macOS NSMenu at a webview-relative point inside Tauri.
 * Returns false outside Tauri (or if native menus are unavailable), letting the
 * caller fall back to the built-in web menu for browser previews.
 */
export async function showNativeMenu(
  x: number,
  y: number,
  entries: NativeMenuEntry[],
): Promise<boolean> {
  if (!isTauri()) return false;

  try {
    const previous = openNativeMenu;
    openNativeMenu = null;
    if (previous) await previous.close().catch(() => undefined);

    let menu: Menu | null = null;
    const run = (action: () => void) => () => {
      action();
      if (menu) {
        if (openNativeMenu === menu) openNativeMenu = null;
        void menu.close().catch(() => undefined);
      }
    };

    const items: Array<MenuItemOptions | PredefinedMenuItemOptions> = entries.map((entry) =>
      "separator" in entry
        ? { item: "Separator" }
        : { text: entry.text, action: run(entry.action) },
    );

    menu = await Menu.new({ items });
    openNativeMenu = menu;
    await menu.popup(new LogicalPosition(x, y));
    return true;
  } catch (error) {
    console.error("Failed to open the native menu", error);
    return false;
  }
}
