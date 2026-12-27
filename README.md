# OneCosa

A calm task manager for macOS and Windows, built around three fixed views: **Later**, **This Week**, and **Today**. The window has an opaque black-and-white background, and a floating composer sits above the board at the bottom center.

Built with Tauri 2, React 19, TypeScript, and Vite. Drag and drop is handled by Atlassian's [Pragmatic drag and drop](https://github.com/atlassian/pragmatic-drag-and-drop), with its auto-scroll package for long columns.

## What it does

### Three fixed columns
- **Later** — new tasks land here first. It holds undated ideas and anything scheduled beyond this week.
- **This Week** — tasks dated after today but no later than Sunday.
- **Today** — tasks dated today.

The columns share the window background and are separated only by two soft hairline rules. Column titles use the small sans heading, and tasks sit directly on the background — no card fill or border, just light dashed rules with clear gaps between cards.

Drag and drop uses [Pragmatic drag and drop](https://github.com/atlassian/pragmatic-drag-and-drop):
- Drop a task at **any position** in any column — top, middle, bottom, or into an empty column.
- Drag **up and down inside a column** to reorder it.
- While dragging, the lifted card shows a solid card background and soft shadow (resting cards stay flat and transparent), and a dashed anchor the height of the held card marks exactly where it will land between rows or in an empty column. The anchor glides smoothly between slots and across columns as the target changes. The column itself never highlights.
- A long column auto-scrolls when the drag nears its top or bottom edge.
- `Esc` or dropping outside the columns cancels without changing anything.
- Clicking a card's `⋯` button or right-clicking the card opens the same **native macOS context menu** in the OneCosa app (Tauri's native menu API, not an HTML menu). It offers **Move to This Week / Today / Later** for the other columns, **Edit details**, **Mark complete**, and **Delete task**, separated into groups. A quick move places the task at the top of that column. In browser previews, where native menus are unavailable, the same actions appear in the built-in web menu at the button or pointer.

Moving a task to another column keeps its date consistent with that column:
- Moving to **Today** sets the due date to today.
- Moving to **This Week** gives an undated task the first remaining day of this week.
- Moving to **Later** clears a date that belonged to Today or This Week; far-future dates are kept as they are.

### The date picker decides the column
Every task can have an optional due date (set from the composer or from a card's edit dialog). Clicking the due-date field opens a custom calendar popover — Monday-first month grid, previous/next month arrows, today marked with an ink ring, the selected day filled black (white in dark mode), and **Today** / **Clear** shortcuts — rather than the browser's native date input; arrow keys move between days and Esc closes it.
- Date is **today** → the task goes to **Today**.
- Date is **later this week** → the task goes to **This Week**.
- Date is **next week or beyond** → the task keeps its date and sits in **Later**.

Weeks run Monday–Sunday in local time. On a Sunday there is no later day left in the current week, so a date picker selection can only produce Today or Later; dragging a task into This Week still works and leaves it undated until you give it a date.

### Projects
- A project groups tasks. Tasks can also have **No project**.
- The project filter and switcher live in the **title bar**, beside the traffic lights. It is one row of icon-only buttons: an **All tasks** icon, then each project's logo image. A project without a logo shows a single dot of its monochrome color instead.
- The active icon (All tasks or a project) gets a **light neutral fill with no outline**, never a bold or accent-colored fill.
- Hovering or keyboard-focusing any title-bar icon shows its name in a **zero-delay tooltip** (custom portaled tooltip, not the delayed native one). When the strip overflows, it scrolls horizontally and keeps the active icon in view.
- Selecting a project filters the board **and** sets the project for new tasks from the composer. Selecting **All tasks** filters nothing and makes new tasks unassigned (**No project**).
- The project filter icons and the `+` new-project button are compact 26px squares centered with the traffic lights; there is no extra `⋯` button beside `+`.
- Right-clicking a project icon opens a context menu with **Edit project…**, **New project…**, and **Delete project…**; right-clicking the **All tasks** icon offers **New project…**. These use the native macOS menu in the Tauri app and a web menu in browser previews.
- The `+` icon in the title bar opens the **New project** dialog for name, logo, and color, then selects the new project.
- Each project can have its own **logo** — uploaded as PNG, JPG, SVG, or WebP, or dropped onto the logo well in the project dialog. Logos are the only images in the app; tasks do not support images.
- Uploaded raster logos are center-cropped to a 256px square WebP so they stay sharp and compact. SVG logos stay vector. The maximum file size is 8 MB (512 KB for SVG).
- A project also has a monochrome color (Ink, Charcoal, Graphite, Pewter, Ash, or Silver) shown on its swatches and as the dot in the title bar when it has no logo (the logo replaces the dot once uploaded).
- Use **Edit project…** from a project's right-click menu to rename it, replace/remove its logo, or change its color; **Delete project…** opens the delete confirmation. Deleting a project never deletes its tasks; they stay on the board under No project.

### Composer
The compact floating bar at the bottom center adds tasks and is also the place where tasks are edited — there is no separate task dialog. Its width tracks the middle column plus 24px (`(100vw - 48px) / 3 + 24px`), so it stays slightly wider than the column at every window size; it is clamped to a 324px minimum, with 28px corners. Its top row is the title field; its lower row holds a round ghost project button (a grid icon when no project is selected, or the selected project's image when one is), a round ghost due-date button (calendar icon when empty; when a date is chosen it becomes a pill with the calendar icon and the day plus uppercase month, adding the year only when it differs from the current year, with no inline cancel button — click it and clear the date from the calendar popover's **Clear** button), and a full-round **Create** pill on the right.

Choose **Edit details** from a task's `⋯` menu or right-click menu to put the composer into **edit mode**. The task's card gets a quiet surface, the composer gets a dashed border, moves focus to its title field with the whole title selected, and loads that task's title, project, and due date. The action changes to **Save**; Enter or **Save** applies the changes, and `Esc` leaves edit mode. Any unfinished new-task draft in the composer is kept while editing and restored afterward.

New tasks start with the project selected in the title-bar filter, or **No project** when **All tasks** is selected. The composer's project button opens the project menu, so a new task can be assigned to any project (or **No project**) before it is created. In edit mode the same button reassigns the task.

Press Enter or **Create** to add the task. The date resets after each add, and focus returns to the title field.

`⌘K` focuses the composer from anywhere in the app. While the composer is focused, `⌘P` (`Ctrl+P` on Windows) opens the project selector: arrow keys move, Enter selects, Esc dismisses, and focus returns to the task title.

### Finishing and tidying
- Click the circle on a card (or use **Mark complete** in its menu) to complete it. The title is struck through with a sweeping line, then the card fades and collapses out before it is removed.
- Deleting a task removes it immediately. Creating, completing, moving, and deleting tasks or projects all finish quietly — no toast notifications appear.
- Choose **Edit details** from a task's menu to edit its title, project, or due date in the composer's edit mode. `Esc` closes menus and popovers, cancels an edit, or closes dialogs.

The title bar shows the **OneCosa** name on the left and the project filter on the right, ending with the `+` new-project button. It has no brand icon, date, progress meter, Done button, or extra edit button; the empty space between the name and the filter stays a draggable strip. Project actions live in the project filter's right-click menu.

## First launch

On first launch OneCosa starts empty — no starter project or tasks.

All data stays on your computer. Tasks and projects are saved to `state.json` in the app's data folder, next to `settings.json`: `~/Library/Application Support/io.somossa.onecosa/` on macOS and `%APPDATA%\io.somossa.onecosa\` on Windows. Nothing is sent over the network.

Versions before 0.1.8 kept the board in the webview's local storage (`onecosa.state.v1`, or the older `morrow.state.v1`). The first launch of a newer version copies it into `state.json` and leaves the old entry in place as a backup.

## AI assistants (MCP)

OneCosa includes a [Model Context Protocol](https://modelcontextprotocol.io) server, so Claude and other AI assistants can read and manage your board. The server is the app itself, started with `--mcp`: it talks to the assistant over stdin and stdout, opens no window and no network port, and works on the same `state.json`. OneCosa does not have to be running, and when it is, the board updates within a second of each change.

### Connecting an assistant

The app needs to be installed, but it does not need to be open.

1. Open **Settings** in OneCosa (`⌘,` on macOS, the gear or `Ctrl+,` on Windows) and click **Copy config**. This copies the entry below with the right path for your computer.

   ```json
   {
     "mcpServers": {
       "onecosa": {
         "command": "/Applications/OneCosa.app/Contents/MacOS/onecosa",
         "args": ["--mcp"]
       }
     }
   }
   ```

2. Add it to your assistant:

   - **Claude Code** — run this in a terminal, using the `command` path from the copied config. `--scope user` makes it available in every project.

     ```bash
     claude mcp add --scope user onecosa -- /Applications/OneCosa.app/Contents/MacOS/onecosa --mcp
     ```

   - **Claude Desktop** — open **Settings → Developer → Edit Config** and paste the entry into `claude_desktop_config.json` (`~/Library/Application Support/Claude/` on macOS, `%APPDATA%\Claude\` on Windows). Then quit and reopen Claude Desktop.
   - **Cursor** — paste the entry into `~/.cursor/mcp.json`, or `.cursor/mcp.json` inside one project.
   - **Any other MCP client** — add a local (stdio) server with the copied `command` and the single argument `--mcp`.

   If the file already has an `mcpServers` block, add only the `"onecosa": { … }` part inside it.

3. Ask the assistant something like "What's on my OneCosa board today?" or "Add 'Send the invoice' to OneCosa for Friday". It should call `list_tasks` or `create_task`, and the board updates if it is open.

On Windows the path is normally `%LOCALAPPDATA%\OneCosa\onecosa.exe`. In JSON, write each backslash twice (`"C:\\Users\\you\\AppData\\Local\\OneCosa\\onecosa.exe"`); **Copy config** does this for you.

### If it does not connect

- **The assistant shows no OneCosa tools.** Restart the assistant after editing its config. In Claude Code, `claude mcp list` shows whether the server started.
- **"Command not found" or the server fails to start.** The path is wrong, usually because the app was moved. Click **Copy config** again and replace the entry.
- **Check the server by hand.** Run the command in a terminal and paste the line below. A JSON reply listing ten tools means the server works and the problem is in the assistant's config.

  ```bash
  echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | /Applications/OneCosa.app/Contents/MacOS/onecosa --mcp
  ```

- **A development build shows a different board.** `bun run tauri dev` uses its own data folder (`io.somossa.onecosa.dev`), and its **Copy config** points at the dev binary.

### Tools

| Tool | What it does |
| --- | --- |
| `list_tasks` | Lists tasks with today's date; filters by column, project, title text, and open or completed |
| `create_task` | Adds a task at the top of its column; a due date decides the column |
| `update_task` | Changes an open task's title, project, or due date |
| `move_task` | Moves a task to a column or a position in it; the due date follows, as it does when dragging |
| `complete_task` | Marks a task complete |
| `delete_task` | Deletes a task |
| `list_projects` | Lists projects with their open task counts |
| `create_project` | Creates a project with a name and color |
| `update_project` | Renames a project or changes its color |
| `delete_project` | Deletes a project; its tasks stay, with no project |

Projects can be named or given by id. Logos can only be set in the app.

If you and an assistant change the board in the same second, the assistant's change is kept and yours is dropped; the board then shows what was saved.

## Development

Requirements: Rust and Bun, plus

- **macOS**: macOS 13 or newer and the Xcode Command Line Tools.
- **Windows**: Windows 10 or 11 with the [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) ("Desktop development with C++") and the WebView2 runtime (preinstalled on Windows 11 and current Windows 10).

```bash
bun install
bun run tauri dev
```

Type-check and build the frontend only:

```bash
bun run build
```

Build the release bundles (`.app` and `.dmg` on macOS, an NSIS installer on Windows):

```bash
bun run tauri build
```

Artifacts are written to `src-tauri/target/release/bundle/`: `macos/OneCosa.app` and `dmg/` on macOS, `nsis/OneCosa_<version>_x64-setup.exe` on Windows.

Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds both platforms and attaches the `.dmg`, the Windows installer, the signed updater bundles and a shared `latest.json` to one draft GitHub Release.

## Native window details

The macOS window is configured in `src-tauri/tauri.conf.json` with bundle identifier `io.somossa.onecosa`:

- `transparent: false`, `titleBarStyle: "Overlay"`, `hiddenTitle: true`, and custom traffic-light placement give a frameless-feeling header on a normal opaque window while keeping real macOS window controls and drag regions.
- There is no native vibrancy, desktop blur, or glass effect: the window background is a solid black-and-white tone (`#ffffff` light, `#161616` dark) that fills the frame. Soft alpha tints are only used for separators, hover states, and small controls layered over that opaque surface, and the composer is solid rather than blurred.
- The interface uses Geist Sans everywhere (no serif faces), a black-and-white neutral ramp, and one high-contrast ink accent (black in light mode, white in dark mode) reserved for primary actions and date emphasis. Columns have no backgrounds of their own.
- `dragDropEnabled: false` lets the webview handle HTML5 drag-and-drop, which powers both dragging cards between columns and dropping logo files onto the uploader.
- The bundle targets are `.app` and `.dmg` on macOS; Windows overrides them with an NSIS installer (see below).

Light and dark appearances are both supported and follow the system setting.

### Windows

Tauri merges `src-tauri/tauri.windows.conf.json` over the base config on Windows. The board and every dialog are the same as on macOS; only the window chrome differs:

- The window is frameless (`decorations: false`) and the app draws its own 48px title bar: **OneCosa** on the left, then the project filter, `+`, a **Settings** gear, and minimize / maximize / close buttons flush with the top-right corner. The empty strip still drags the window, and double-clicking it maximizes.
- There is no menu bar. Settings opens from the gear, from `Ctrl+,`, or from the tray icon's menu. `Ctrl+K` focuses the composer.
- The tray icon lives in the system tray (notification area). With **Keep in system tray** on (the default), closing the window hides it and OneCosa keeps running; click the tray icon to bring it back. With it off, closing the window quits. There is no Dock setting.
- Starting OneCosa again while it is running brings the existing window forward instead of opening a second copy.
- Task and project menus use native Windows context menus.
- Release builds turn off WebView2's browser behaviour (the Back / Refresh / Print right-click menu and shortcuts like `Ctrl+R` and `Ctrl+P`).
- The installer is a per-user NSIS setup (`installMode: currentUser`), so it needs no administrator rights, and it is also what the in-app updater downloads.

## Project layout

```
src/
  App.tsx                 app state, persistence, task/project actions
  styles.css              design tokens, opaque background, layout, motion
  types.ts                Project, Task, and Column types
  lib/dates.ts            local-date helpers and the date ↔ column rules
  lib/state.ts            saved-data checks, local storage (browser preview), logo processing
  lib/sync.ts             loads and saves the state file, takes over outside changes
  lib/nativeMenu.ts       native OS menu helper (Tauri) with web fallback
  lib/platform.ts         macOS / Windows detection and Windows-only webview guards
  lib/nativeTaskMenu.ts   task card menu entries (three-dot button, right-click)
  components/
    Header.tsx            title-bar project filter, context menu, New project
    Tooltip.tsx           zero-delay portaled tooltip
    WindowControls.tsx    minimize / maximize / close buttons for the Windows title bar
    Board.tsx             fixed columns, cards, Pragmatic drag/drop, landing slot
    Composer.tsx          floating task composer (title, project selector, due-date ghost icon, Create)
    Dialogs.tsx           task edit, project create/edit, and delete confirm
    DateField.tsx         custom calendar popover for due dates (chip + composer icon)
    ProjectSelect.tsx     project dropdown with logos
    LogoUploader.tsx      project logo upload / drop well
    ColorSwatches.tsx     project color picker
    FloatingMenu.tsx      portal-based anchored menus
    Modal.tsx             focus-trapped dialog shell
    Brand.tsx             project avatars
src-tauri/
  tauri.conf.json         window material, title bar, bundle config
  tauri.windows.conf.json Windows overrides: frameless window, NSIS installer
  src/lib.rs              settings window, tray icon, per-platform close behaviour
  src/store.rs            the state file: locking, revisions, atomic writes
  src/board.rs            date ↔ column rules and task/project actions for the MCP server
  src/mcp.rs              the MCP server (`onecosa --mcp`), JSON-RPC over stdio
```
