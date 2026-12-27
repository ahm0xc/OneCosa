// The board's rules, for the MCP server: how due dates map to columns and what each task
// and project action does. The app applies the same rules in the frontend
// (src/lib/dates.ts and the handlers in src/app.tsx); keep the two in step.

use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{Datelike, Days, Local, NaiveDate};

use crate::store::{AppState, Column, Project, Task};

pub const PROJECT_COLORS: [&str; 6] = ["ink", "charcoal", "graphite", "pewter", "ash", "silver"];

const DATE_FORMAT: &str = "%Y-%m-%d";

/// The local calendar day as YYYY-MM-DD.
pub fn today_key() -> String {
    Local::now().date_naive().format(DATE_FORMAT).to_string()
}

fn now_millis() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|elapsed| elapsed.as_millis() as i64).unwrap_or(0)
}

fn make_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4())
}

fn parse_date(key: &str) -> Option<NaiveDate> {
    if key.len() != 10 {
        return None;
    }
    NaiveDate::parse_from_str(key, DATE_FORMAT).ok()
}

fn checked_date(key: &str) -> Result<String, String> {
    parse_date(key)
        .map(|date| date.format(DATE_FORMAT).to_string())
        .ok_or_else(|| format!("\"{key}\" is not a date. Use YYYY-MM-DD, like 2026-01-19."))
}

/// The Sunday that ends the week `today` is in. Weeks run Monday through Sunday.
pub fn week_end(today: &str) -> String {
    let Some(date) = parse_date(today) else { return today.to_string() };
    let days_left = 6 - u64::from(date.weekday().num_days_from_monday());
    (date + Days::new(days_left)).format(DATE_FORMAT).to_string()
}

/// today -> Today, a later day this week -> This Week, anything else -> Later.
pub fn classify_date(date: &str, today: &str) -> Column {
    if date == today {
        Column::Today
    } else if date > today && date <= week_end(today).as_str() {
        Column::Week
    } else {
        Column::Later
    }
}

/// The first future day still inside the current week, or None on a Sunday.
fn first_week_day(today: &str) -> Option<String> {
    let tomorrow = (parse_date(today)? + Days::new(1)).format(DATE_FORMAT).to_string();
    (tomorrow <= week_end(today)).then_some(tomorrow)
}

/// Moving a task to another column keeps its due date in step with that column.
fn relocate(task: &mut Task, target: Column, today: &str) {
    if task.column == target {
        return;
    }
    match target {
        Column::Today => task.due_date = Some(today.to_string()),
        Column::Week => {
            let fits = task.due_date.as_deref().is_some_and(|date| classify_date(date, today) == Column::Week);
            if !fits {
                task.due_date = first_week_day(today);
            }
        }
        Column::Later => {
            let belongs_elsewhere =
                task.due_date.as_deref().is_some_and(|date| classify_date(date, today) != Column::Later);
            if belongs_elsewhere {
                task.due_date = None;
            }
        }
    }
    task.column = target;
}

/// Finds a project by id or, failing that, by name (ignoring case).
pub fn find_project<'a>(state: &'a AppState, reference: &str) -> Result<&'a Project, String> {
    let wanted = reference.trim();
    if let Some(project) = state.projects.iter().find(|project| project.id == wanted) {
        return Ok(project);
    }
    let lowered = wanted.to_lowercase();
    state
        .projects
        .iter()
        .find(|project| project.name.trim().to_lowercase() == lowered)
        .ok_or_else(|| {
            let names: Vec<&str> = state.projects.iter().map(|project| project.name.as_str()).collect();
            if names.is_empty() {
                format!("There is no project \"{wanted}\". There are no projects yet.")
            } else {
                format!("There is no project \"{wanted}\". Projects: {}.", names.join(", "))
            }
        })
}

fn open_task_index(state: &AppState, task_id: &str) -> Result<usize, String> {
    let index = state
        .tasks
        .iter()
        .position(|task| task.id == task_id)
        .ok_or_else(|| format!("There is no task with id \"{task_id}\"."))?;
    if state.tasks[index].completed_at.is_some() {
        return Err("That task is already completed.".into());
    }
    Ok(index)
}

fn move_to_front(state: &mut AppState, index: usize) {
    let task = state.tasks.remove(index);
    state.tasks.insert(0, task);
}

/// A new task goes to the top of its column. A due date decides the column; without
/// one the task lands in `column`, or Later.
pub fn create_task(
    state: &mut AppState,
    today: &str,
    title: &str,
    project: Option<&str>,
    due_date: Option<&str>,
    column: Option<Column>,
) -> Result<Task, String> {
    let title = title.trim();
    if title.is_empty() {
        return Err("A task needs a title.".into());
    }
    let project_id = project.map(|reference| find_project(state, reference).map(|found| found.id.clone())).transpose()?;
    let due_date = due_date.map(checked_date).transpose()?;

    let mut task = Task {
        id: make_id("task"),
        title: title.to_string(),
        project_id,
        due_date: None,
        column: Column::Later,
        created_at: now_millis(),
        completed_at: None,
    };

    match (due_date, column) {
        (Some(date), wanted) => {
            let fits = classify_date(&date, today);
            if wanted.is_some_and(|column| column != fits) {
                return Err(format!(
                    "A task due {date} belongs in {}. Leave out the column or the due date.",
                    fits.label()
                ));
            }
            task.column = fits;
            task.due_date = Some(date);
        }
        (None, Some(column)) => relocate(&mut task, column, today),
        (None, None) => {}
    }

    state.tasks.insert(0, task.clone());
    Ok(task)
}

/// Changes an open task. `None` leaves a field alone; `Some(None)` clears the project or
/// the due date. A new due date moves the task to the column that date belongs in.
pub fn update_task(
    state: &mut AppState,
    today: &str,
    task_id: &str,
    title: Option<&str>,
    project: Option<Option<&str>>,
    due_date: Option<Option<&str>>,
) -> Result<Task, String> {
    let index = open_task_index(state, task_id)?;

    let title = title.map(str::trim);
    if title == Some("") {
        return Err("A task needs a title.".into());
    }
    let project_id = match project {
        Some(Some(reference)) => Some(Some(find_project(state, reference)?.id.clone())),
        Some(None) => Some(None),
        None => None,
    };
    let due_date = match due_date {
        Some(Some(date)) => Some(Some(checked_date(date)?)),
        Some(None) => Some(None),
        None => None,
    };

    let task = &mut state.tasks[index];
    if let Some(title) = title {
        task.title = title.to_string();
    }
    if let Some(project_id) = project_id {
        task.project_id = project_id;
    }

    let mut column_changed = false;
    if let Some(due_date) = due_date {
        if due_date != task.due_date {
            let column = due_date.as_deref().map_or(Column::Later, |date| classify_date(date, today));
            column_changed = column != task.column;
            task.column = column;
            task.due_date = due_date;
        }
    }

    let updated = task.clone();
    if column_changed {
        move_to_front(state, index);
    }
    Ok(updated)
}

/// Moves an open task to a column. `position` counts the open tasks already in that
/// column from the top, starting at 0; without it the task goes to the top.
pub fn move_task(
    state: &mut AppState,
    today: &str,
    task_id: &str,
    column: Column,
    position: Option<usize>,
) -> Result<Task, String> {
    let index = open_task_index(state, task_id)?;
    if state.tasks[index].column == column && position.is_none() {
        return Ok(state.tasks[index].clone());
    }

    let mut task = state.tasks.remove(index);
    relocate(&mut task, column, today);

    let neighbours: Vec<usize> = state
        .tasks
        .iter()
        .enumerate()
        .filter(|(_, entry)| entry.column == column && entry.completed_at.is_none())
        .map(|(position, _)| position)
        .collect();
    let slot = position.unwrap_or(0);
    let insert_at = match neighbours.get(slot) {
        Some(before) => *before,
        None => neighbours.last().map_or(0, |last| last + 1),
    };

    state.tasks.insert(insert_at, task.clone());
    Ok(task)
}

pub fn complete_task(state: &mut AppState, task_id: &str) -> Result<Task, String> {
    let index = open_task_index(state, task_id)?;
    state.tasks[index].completed_at = Some(now_millis());
    Ok(state.tasks[index].clone())
}

pub fn delete_task(state: &mut AppState, task_id: &str) -> Result<Task, String> {
    let index = state
        .tasks
        .iter()
        .position(|task| task.id == task_id)
        .ok_or_else(|| format!("There is no task with id \"{task_id}\"."))?;
    Ok(state.tasks.remove(index))
}

fn checked_color(color: &str) -> Result<String, String> {
    let lowered = color.trim().to_lowercase();
    if PROJECT_COLORS.contains(&lowered.as_str()) {
        Ok(lowered)
    } else {
        Err(format!("\"{color}\" is not a project color. Use one of: {}.", PROJECT_COLORS.join(", ")))
    }
}

fn checked_project_name(state: &AppState, name: &str, except_id: Option<&str>) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A project needs a name.".into());
    }
    let lowered = name.to_lowercase();
    let taken = state
        .projects
        .iter()
        .any(|project| Some(project.id.as_str()) != except_id && project.name.trim().to_lowercase() == lowered);
    if taken {
        return Err(format!("There is already a project named \"{name}\"."));
    }
    Ok(name.to_string())
}

pub fn create_project(state: &mut AppState, name: &str, color: Option<&str>) -> Result<Project, String> {
    let name = checked_project_name(state, name, None)?;
    let color = match color {
        Some(color) => checked_color(color)?,
        None => PROJECT_COLORS[state.projects.len() % PROJECT_COLORS.len()].to_string(),
    };
    let project = Project { id: make_id("project"), name, logo: None, color, created_at: now_millis() };
    state.projects.push(project.clone());
    Ok(project)
}

pub fn update_project(
    state: &mut AppState,
    reference: &str,
    name: Option<&str>,
    color: Option<&str>,
) -> Result<Project, String> {
    let id = find_project(state, reference)?.id.clone();
    let name = name.map(|name| checked_project_name(state, name, Some(&id))).transpose()?;
    let color = color.map(checked_color).transpose()?;

    let project = state.projects.iter_mut().find(|project| project.id == id).ok_or("project not found")?;
    if let Some(name) = name {
        project.name = name;
    }
    if let Some(color) = color {
        project.color = color;
    }
    Ok(project.clone())
}

/// Deleting a project keeps its tasks; they become tasks with no project. Returns the
/// project and how many tasks it had.
pub fn delete_project(state: &mut AppState, reference: &str) -> Result<(Project, usize), String> {
    let id = find_project(state, reference)?.id.clone();
    let index = state.projects.iter().position(|project| project.id == id).ok_or("project not found")?;
    let project = state.projects.remove(index);

    let mut released = 0;
    for task in state.tasks.iter_mut().filter(|task| task.project_id.as_deref() == Some(id.as_str())) {
        task.project_id = None;
        released += 1;
    }
    if state.active_project_id == id {
        state.active_project_id = "all".into();
    }
    Ok((project, released))
}

#[cfg(test)]
mod tests {
    use super::*;

    // 2026-01-14 is a Wednesday, so that week ends on Sunday 2026-01-18.
    const WEDNESDAY: &str = "2026-01-14";
    const SUNDAY: &str = "2026-01-18";

    fn titles(state: &AppState, column: Column) -> Vec<&str> {
        state
            .tasks
            .iter()
            .filter(|task| task.column == column && task.completed_at.is_none())
            .map(|task| task.title.as_str())
            .collect()
    }

    #[test]
    fn dates_map_to_columns() {
        assert_eq!(week_end(WEDNESDAY), SUNDAY);
        assert_eq!(week_end("2026-01-12"), SUNDAY);
        assert_eq!(week_end(SUNDAY), SUNDAY);
        assert_eq!(classify_date(WEDNESDAY, WEDNESDAY), Column::Today);
        assert_eq!(classify_date("2026-01-15", WEDNESDAY), Column::Week);
        assert_eq!(classify_date(SUNDAY, WEDNESDAY), Column::Week);
        assert_eq!(classify_date("2026-01-19", WEDNESDAY), Column::Later);
        assert_eq!(classify_date("2026-01-13", WEDNESDAY), Column::Later);
        assert_eq!(first_week_day(WEDNESDAY).as_deref(), Some("2026-01-15"));
        assert_eq!(first_week_day(SUNDAY), None);
    }

    #[test]
    fn creating_follows_the_due_date() {
        let mut state = AppState::default();
        let undated = create_task(&mut state, WEDNESDAY, "  Idea  ", None, None, None).unwrap();
        assert_eq!((undated.title.as_str(), undated.column, undated.due_date), ("Idea", Column::Later, None));

        let dated = create_task(&mut state, WEDNESDAY, "Call", None, Some("2026-01-16"), None).unwrap();
        assert_eq!(dated.column, Column::Week);

        let placed = create_task(&mut state, WEDNESDAY, "Now", None, None, Some(Column::Today)).unwrap();
        assert_eq!(placed.due_date.as_deref(), Some(WEDNESDAY));

        let sunday = create_task(&mut state, SUNDAY, "Soon", None, None, Some(Column::Week)).unwrap();
        assert_eq!((sunday.column, sunday.due_date), (Column::Week, None));

        assert!(create_task(&mut state, WEDNESDAY, " ", None, None, None).is_err());
        assert!(create_task(&mut state, WEDNESDAY, "Bad", None, Some("2026-02-30"), None).is_err());
        assert!(create_task(&mut state, WEDNESDAY, "Bad", None, Some("2026-1-5"), None).is_err());
        assert!(create_task(&mut state, WEDNESDAY, "Bad", None, Some(WEDNESDAY), Some(Column::Later)).is_err());
        assert!(create_task(&mut state, WEDNESDAY, "Bad", Some("Nope"), None, None).is_err());
        assert_eq!(state.tasks.len(), 4);
        assert_eq!(state.tasks[0].title, "Soon");
    }

    #[test]
    fn moving_keeps_dates_in_step() {
        let mut state = AppState::default();
        let far = create_task(&mut state, WEDNESDAY, "Far", None, Some("2026-03-01"), None).unwrap();
        let near = create_task(&mut state, WEDNESDAY, "Near", None, Some("2026-01-16"), None).unwrap();

        let moved = move_task(&mut state, WEDNESDAY, &far.id, Column::Week, None).unwrap();
        assert_eq!(moved.due_date.as_deref(), Some("2026-01-15"));
        assert_eq!(titles(&state, Column::Week), ["Far", "Near"]);

        let moved = move_task(&mut state, WEDNESDAY, &far.id, Column::Week, Some(1)).unwrap();
        assert_eq!(moved.due_date.as_deref(), Some("2026-01-15"));
        assert_eq!(titles(&state, Column::Week), ["Near", "Far"]);

        let moved = move_task(&mut state, WEDNESDAY, &near.id, Column::Later, None).unwrap();
        assert_eq!(moved.due_date, None);

        let moved = move_task(&mut state, WEDNESDAY, &near.id, Column::Today, Some(9)).unwrap();
        assert_eq!(moved.due_date.as_deref(), Some(WEDNESDAY));
        assert_eq!(titles(&state, Column::Today), ["Near"]);
    }

    #[test]
    fn updating_and_finishing() {
        let mut state = AppState::default();
        let work = create_project(&mut state, "Work", None).unwrap();
        assert_eq!(work.color, "ink");
        assert!(create_project(&mut state, " work ", None).is_err());
        assert!(create_project(&mut state, "Home", Some("pink")).is_err());

        let first = create_task(&mut state, WEDNESDAY, "First", Some("work"), None, None).unwrap();
        let second = create_task(&mut state, WEDNESDAY, "Second", None, None, None).unwrap();
        assert_eq!(first.project_id.as_deref(), Some(work.id.as_str()));

        let updated =
            update_task(&mut state, WEDNESDAY, &first.id, Some("Renamed"), Some(None), Some(Some(WEDNESDAY))).unwrap();
        assert_eq!((updated.title.as_str(), updated.project_id, updated.column), ("Renamed", None, Column::Today));

        let cleared = update_task(&mut state, WEDNESDAY, &first.id, None, None, Some(None)).unwrap();
        assert_eq!((cleared.column, cleared.due_date), (Column::Later, None));
        assert_eq!(titles(&state, Column::Later), ["Renamed", "Second"]);

        complete_task(&mut state, &second.id).unwrap();
        assert!(complete_task(&mut state, &second.id).is_err());
        assert!(update_task(&mut state, WEDNESDAY, &second.id, Some("x"), None, None).is_err());
        delete_task(&mut state, &second.id).unwrap();
        assert!(delete_task(&mut state, &second.id).is_err());
    }

    #[test]
    fn deleting_a_project_keeps_its_tasks() {
        let mut state = AppState::default();
        let work = create_project(&mut state, "Work", Some("Ash")).unwrap();
        create_task(&mut state, WEDNESDAY, "Task", Some(&work.id), None, None).unwrap();
        state.active_project_id = work.id.clone();

        let renamed = update_project(&mut state, "work", Some("Office"), None).unwrap();
        assert_eq!((renamed.name.as_str(), renamed.color.as_str()), ("Office", "ash"));

        let (_, released) = delete_project(&mut state, "Office").unwrap();
        assert_eq!(released, 1);
        assert_eq!(state.tasks[0].project_id, None);
        assert_eq!(state.active_project_id, "all");
    }
}
