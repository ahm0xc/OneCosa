// `onecosa --mcp`: a Model Context Protocol server over stdio, so an AI assistant can read
// and manage the board. It never opens a window or a network port: it answers JSON-RPC
// messages, one per line, and works on the same state file as the app (see store.rs).
// The app notices the changes and redraws, and it does not have to be running.

use std::{
    io::{self, BufRead, Write},
    path::Path,
};

use serde_json::{Map, Value, json};

use crate::{
    board,
    store::{self, AppState, Column, Project, Task},
};

/// Protocol revisions this server can speak; the first is offered when the client asks
/// for one it does not know.
const PROTOCOL_VERSIONS: [&str; 4] = ["2025-06-18", "2025-11-25", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS: &str = "OneCosa is the user's task board. It has three fixed columns: \
Later, This Week (\"week\") and Today. A task's due date decides its column: today -> Today, \
a later day this week (weeks end on Sunday) -> This Week, anything else or no date -> Later. \
Tasks can belong to one project. Call list_tasks first to get task ids. Dates are YYYY-MM-DD \
in the user's local time; list_tasks reports today's date.";

type Args = Map<String, Value>;

pub fn serve(dir: &Path) {
    let stdin = io::stdin();
    let mut stdout = io::stdout();

    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(message) => handle_message(dir, &message),
            Err(_) => Some(error_reply(Value::Null, -32700, "Parse error")),
        };
        if let Some(reply) = reply {
            if writeln!(stdout, "{reply}").and_then(|()| stdout.flush()).is_err() {
                break;
            }
        }
    }
}

fn error_reply(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Answers one message. Notifications (no id) get no reply.
fn handle_message(dir: &Path, message: &Value) -> Option<Value> {
    let id = message.get("id").filter(|id| !id.is_null()).cloned()?;
    let Some(method) = message.get("method").and_then(Value::as_str) else {
        return Some(error_reply(id, -32600, "Invalid request"));
    };
    let params = message.get("params").cloned().unwrap_or(Value::Null);

    let result = match method {
        "initialize" => {
            let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or_default();
            let version = PROTOCOL_VERSIONS.iter().find(|known| **known == asked).unwrap_or(&PROTOCOL_VERSIONS[0]);
            json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "onecosa", "title": "OneCosa", "version": env!("CARGO_PKG_VERSION") },
                "instructions": INSTRUCTIONS,
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": tool_list() }),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or_default();
            let empty = Map::new();
            let args = params.get("arguments").and_then(Value::as_object).unwrap_or(&empty);
            if !TOOL_NAMES.contains(&name) {
                return Some(error_reply(id, -32602, &format!("Unknown tool: {name}")));
            }
            match call_tool(dir, name, args) {
                Ok(value) => json!({ "content": [{ "type": "text", "text": value.to_string() }] }),
                Err(message) => json!({ "content": [{ "type": "text", "text": message }], "isError": true }),
            }
        }
        _ => return Some(error_reply(id, -32601, &format!("Method not found: {method}"))),
    };

    Some(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

const TOOL_NAMES: [&str; 10] = [
    "list_tasks",
    "create_task",
    "update_task",
    "move_task",
    "complete_task",
    "delete_task",
    "list_projects",
    "create_project",
    "update_project",
    "delete_project",
];

fn tool(name: &str, title: &str, description: &str, properties: Value, required: &[&str], annotations: Value) -> Value {
    json!({
        "name": name,
        "title": title,
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": properties,
            "required": required,
            "additionalProperties": false,
        },
        "annotations": annotations,
    })
}

fn tool_list() -> Value {
    let column = json!({ "type": "string", "enum": ["later", "week", "today"] });
    let task_id = json!({ "type": "string", "description": "The task's id, from list_tasks." });
    let project_ref = "A project's name or id.";
    let read_only = json!({ "readOnlyHint": true });
    let additive = json!({ "readOnlyHint": false, "destructiveHint": false });
    let destructive = json!({ "readOnlyHint": false, "destructiveHint": true });

    json!([
        tool(
            "list_tasks",
            "List tasks",
            "List the tasks on the board, with today's date. Tasks come column by column (Today, This Week, Later), each column in board order from the top.",
            json!({
                "column": { "type": "string", "enum": ["later", "week", "today"], "description": "Only this column." },
                "project": { "type": "string", "description": format!("Only this project's tasks. {project_ref}") },
                "query": { "type": "string", "description": "Only tasks whose title contains this text." },
                "status": { "type": "string", "enum": ["open", "completed", "all"], "description": "Defaults to open. Completed tasks are hidden on the board." },
            }),
            &[],
            read_only.clone(),
        ),
        tool(
            "create_task",
            "Create task",
            "Add a task at the top of its column. Give due_date to schedule it (the date decides the column), or column to place an undated idea; with neither it goes to Later.",
            json!({
                "title": { "type": "string" },
                "project": { "type": "string", "description": format!("{project_ref} Leave out for no project.") },
                "due_date": { "type": "string", "description": "YYYY-MM-DD." },
                "column": column.clone(),
            }),
            &["title"],
            additive.clone(),
        ),
        tool(
            "update_task",
            "Update task",
            "Change an open task's title, project or due date. Only the fields given change. A new due date moves the task to the column that date belongs in.",
            json!({
                "id": task_id.clone(),
                "title": { "type": "string" },
                "project": { "type": ["string", "null"], "description": format!("{project_ref} null removes the task from its project.") },
                "due_date": { "type": ["string", "null"], "description": "YYYY-MM-DD. null clears the date and moves the task to Later." },
            }),
            &["id"],
            additive.clone(),
        ),
        tool(
            "move_task",
            "Move task",
            "Move an open task to a column, or reorder it inside its column. The due date follows: Today sets it to today, This Week gives an undated task the next day of this week, Later clears a date from this week.",
            json!({
                "id": task_id.clone(),
                "column": column,
                "position": { "type": "integer", "minimum": 0, "description": "Place among the column's open tasks, 0 for the top. Defaults to the top." },
            }),
            &["id", "column"],
            additive.clone(),
        ),
        tool(
            "complete_task",
            "Complete task",
            "Mark a task complete. It leaves the board and cannot be reopened from the app.",
            json!({ "id": task_id.clone() }),
            &["id"],
            destructive.clone(),
        ),
        tool(
            "delete_task",
            "Delete task",
            "Delete a task for good.",
            json!({ "id": task_id }),
            &["id"],
            destructive.clone(),
        ),
        tool(
            "list_projects",
            "List projects",
            "List the projects with how many open tasks each has.",
            json!({}),
            &[],
            read_only,
        ),
        tool(
            "create_project",
            "Create project",
            "Create a project to group tasks.",
            json!({
                "name": { "type": "string" },
                "color": { "type": "string", "enum": board::PROJECT_COLORS, "description": "Defaults to the next color in the list." },
            }),
            &["name"],
            additive.clone(),
        ),
        tool(
            "update_project",
            "Update project",
            "Rename a project or change its color.",
            json!({
                "project": { "type": "string", "description": project_ref },
                "name": { "type": "string", "description": "The new name." },
                "color": { "type": "string", "enum": board::PROJECT_COLORS },
            }),
            &["project"],
            additive,
        ),
        tool(
            "delete_project",
            "Delete project",
            "Delete a project. Its tasks stay on the board with no project.",
            json!({ "project": { "type": "string", "description": project_ref } }),
            &["project"],
            destructive,
        ),
    ])
}

fn text<'a>(args: &'a Args, key: &str) -> Result<Option<&'a str>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(value)) => Ok(Some(value)),
        Some(_) => Err(format!("\"{key}\" must be text.")),
    }
}

fn required<'a>(args: &'a Args, key: &str) -> Result<&'a str, String> {
    text(args, key)?.ok_or_else(|| format!("\"{key}\" is required."))
}

/// For fields where null means "clear it": absent -> None, null or "" -> Some(None).
fn clearable<'a>(args: &'a Args, key: &str) -> Result<Option<Option<&'a str>>, String> {
    match args.get(key) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(value)) if value.trim().is_empty() => Ok(Some(None)),
        Some(Value::String(value)) => Ok(Some(Some(value))),
        Some(_) => Err(format!("\"{key}\" must be text or null.")),
    }
}

fn column(args: &Args, key: &str) -> Result<Option<Column>, String> {
    match text(args, key)? {
        None => Ok(None),
        Some("later") => Ok(Some(Column::Later)),
        Some("week") => Ok(Some(Column::Week)),
        Some("today") => Ok(Some(Column::Today)),
        Some(other) => Err(format!("\"{other}\" is not a column. Use later, week or today.")),
    }
}

fn task_view(state: &AppState, task: &Task) -> Value {
    let project = task
        .project_id
        .as_deref()
        .and_then(|id| state.projects.iter().find(|project| project.id == id))
        .map(|project| project.name.as_str());
    json!({
        "id": task.id,
        "title": task.title,
        "column": task.column,
        "dueDate": task.due_date,
        "project": project,
        "completed": task.completed_at.is_some(),
    })
}

/// Logos are left out: they are images stored as long data URLs.
fn project_view(state: &AppState, project: &Project) -> Value {
    let open_tasks = state
        .tasks
        .iter()
        .filter(|task| task.completed_at.is_none() && task.project_id.as_deref() == Some(project.id.as_str()))
        .count();
    json!({
        "id": project.id,
        "name": project.name,
        "color": project.color,
        "hasLogo": project.logo.is_some(),
        "openTasks": open_tasks,
    })
}

fn call_tool(dir: &Path, name: &str, args: &Args) -> Result<Value, String> {
    let today = board::today_key();

    match name {
        "list_tasks" => {
            let state = store::read(dir)?;
            let only_column = column(args, "column")?;
            let only_project =
                text(args, "project")?.map(|reference| board::find_project(&state, reference).map(|found| found.id.clone())).transpose()?;
            let query = text(args, "query")?.map(|query| query.trim().to_lowercase()).filter(|query| !query.is_empty());
            let status = text(args, "status")?.unwrap_or("open");
            if !["open", "completed", "all"].contains(&status) {
                return Err(format!("\"{status}\" is not a status. Use open, completed or all."));
            }

            let mut tasks = Vec::new();
            for wanted in [Column::Today, Column::Week, Column::Later] {
                if only_column.is_some_and(|only| only != wanted) {
                    continue;
                }
                for task in state.tasks.iter().filter(|task| task.column == wanted) {
                    let done = task.completed_at.is_some();
                    if (status == "open" && done) || (status == "completed" && !done) {
                        continue;
                    }
                    if only_project.is_some() && task.project_id != only_project {
                        continue;
                    }
                    if query.as_deref().is_some_and(|query| !task.title.to_lowercase().contains(query)) {
                        continue;
                    }
                    tasks.push(task_view(&state, task));
                }
            }
            Ok(json!({ "today": today, "weekEnds": board::week_end(&today), "tasks": tasks }))
        }
        "create_task" => {
            let title = required(args, "title")?;
            let project = text(args, "project")?.filter(|value| !value.trim().is_empty());
            let due_date = text(args, "due_date")?.filter(|value| !value.trim().is_empty());
            let column = column(args, "column")?;
            store::mutate(dir, |state| {
                let task = board::create_task(state, &today, title, project, due_date, column)?;
                Ok(task_view(state, &task))
            })
        }
        "update_task" => {
            let id = required(args, "id")?;
            let title = text(args, "title")?;
            let project = clearable(args, "project")?;
            let due_date = clearable(args, "due_date")?;
            if title.is_none() && project.is_none() && due_date.is_none() {
                return Err("Give a title, project or due_date to change.".into());
            }
            store::mutate(dir, |state| {
                let task = board::update_task(state, &today, id, title, project, due_date)?;
                Ok(task_view(state, &task))
            })
        }
        "move_task" => {
            let id = required(args, "id")?;
            let column = column(args, "column")?.ok_or("\"column\" is required.")?;
            let position = match args.get("position") {
                None | Some(Value::Null) => None,
                Some(value) => Some(
                    value.as_u64().map(|slot| slot as usize).ok_or("\"position\" must be a whole number, 0 or more.")?,
                ),
            };
            store::mutate(dir, |state| {
                let task = board::move_task(state, &today, id, column, position)?;
                Ok(task_view(state, &task))
            })
        }
        "complete_task" => {
            let id = required(args, "id")?;
            store::mutate(dir, |state| {
                let task = board::complete_task(state, id)?;
                Ok(task_view(state, &task))
            })
        }
        "delete_task" => {
            let id = required(args, "id")?;
            store::mutate(dir, |state| {
                let task = board::delete_task(state, id)?;
                Ok(json!({ "deleted": task_view(state, &task) }))
            })
        }
        "list_projects" => {
            let state = store::read(dir)?;
            let projects: Vec<Value> = state.projects.iter().map(|project| project_view(&state, project)).collect();
            Ok(json!({ "projects": projects }))
        }
        "create_project" => {
            let name = required(args, "name")?;
            let color = text(args, "color")?;
            store::mutate(dir, |state| {
                let project = board::create_project(state, name, color)?;
                Ok(project_view(state, &project))
            })
        }
        "update_project" => {
            let reference = required(args, "project")?;
            let name = text(args, "name")?;
            let color = text(args, "color")?;
            if name.is_none() && color.is_none() {
                return Err("Give a name or color to change.".into());
            }
            store::mutate(dir, |state| {
                let project = board::update_project(state, reference, name, color)?;
                Ok(project_view(state, &project))
            })
        }
        "delete_project" => {
            let reference = required(args, "project")?;
            store::mutate(dir, |state| {
                let (project, released) = board::delete_project(state, reference)?;
                Ok(json!({ "deleted": project.name, "tasksLeftWithoutProject": released }))
            })
        }
        _ => Err(format!("Unknown tool: {name}")),
    }
}
