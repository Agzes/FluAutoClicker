use std::collections::{HashMap, HashSet};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

use super::super::{clamp_u32, MAX_MACRO_ACTION_DURATION_MS, MIN_MACRO_ACTION_DURATION_MS};
use crate::engine::macro_engine::state::MacroFile;
use crate::engine::macro_engine::storage;
use crate::engine::macro_engine::types::{
    MacroAction, MacroActionConfig, MacroKeyboardAction, MacroMouseAction, MacroMouseButton,
    MacroMoveStyle, MacroPlayerState, MacroRecordingOptions, MacroRepeatMode,
};
use crate::engine::state::AppState;

pub(super) fn sanitize_macro_action_config(config: &mut MacroActionConfig) {
    match config {
        MacroActionConfig::Mouse {
            clicks,
            action: MacroMouseAction::Hold { duration_ms },
            ..
        } => {
            *clicks = (*clicks).clamp(1, 3);
            *duration_ms = clamp_u32(
                *duration_ms,
                MIN_MACRO_ACTION_DURATION_MS,
                MAX_MACRO_ACTION_DURATION_MS,
            );
        }
        MacroActionConfig::Mouse { clicks, .. } => {
            *clicks = (*clicks).clamp(1, 3);
        }
        MacroActionConfig::Keyboard {
            action: MacroKeyboardAction::Hold { duration_ms },
            ..
        } => {
            *duration_ms = clamp_u32(
                *duration_ms,
                MIN_MACRO_ACTION_DURATION_MS,
                MAX_MACRO_ACTION_DURATION_MS,
            );
        }
        MacroActionConfig::Move {
            style:
                MacroMoveStyle::Linear { duration_ms } | MacroMoveStyle::Smooth { duration_ms, .. },
            ..
        } => {
            *duration_ms = clamp_u32(
                *duration_ms,
                MIN_MACRO_ACTION_DURATION_MS,
                MAX_MACRO_ACTION_DURATION_MS,
            );
        }
        MacroActionConfig::Sleep { duration_ms } => {
            *duration_ms = clamp_u32(
                *duration_ms,
                MIN_MACRO_ACTION_DURATION_MS,
                MAX_MACRO_ACTION_DURATION_MS,
            );
        }
        _ => {}
    }
}

#[tauri::command]
pub async fn add_macro_action(
    state: State<'_, Arc<AppState>>,
    action_json: String,
) -> Result<(), String> {
    let mut config: MacroActionConfig =
        serde_json::from_str(&action_json).map_err(|e| format!("Failed to parse action: {}", e))?;
    sanitize_macro_action_config(&mut config);

    let id = state
        .macro_engine
        .action_id_counter
        .fetch_add(1, Ordering::SeqCst);

    let action = MacroAction {
        id,
        timestamp_ms: 0,
        config,
    };

    let mut actions = state.macro_engine.actions.lock().await;
    if actions.len() >= crate::engine::macro_engine::state::MAX_MACRO_ACTIONS {
        return Err(format!(
            "Macro cannot contain more than {} actions.",
            crate::engine::macro_engine::state::MAX_MACRO_ACTIONS
        ));
    }
    let snapshot = actions.clone();
    actions.push(action);

    drop(actions);

    state.macro_engine.push_undo_snapshot(snapshot).await;
    super::spawn_persist_macro(&state.macro_engine).await;

    Ok(())
}

#[tauri::command]
pub async fn update_macro_action(
    state: State<'_, Arc<AppState>>,
    action_id: u64,
    action_json: String,
) -> Result<(), String> {
    let mut config: MacroActionConfig =
        serde_json::from_str(&action_json).map_err(|e| format!("Failed to parse action: {}", e))?;
    sanitize_macro_action_config(&mut config);

    let mut actions = state.macro_engine.actions.lock().await;
    let snapshot = actions.clone();
    if let Some(action) = actions.iter_mut().find(|a| a.id == action_id) {
        action.config = config;
    } else {
        return Err("Action not found".to_string());
    }
    drop(actions);

    state.macro_engine.push_undo_snapshot(snapshot).await;
    super::spawn_persist_macro(&state.macro_engine).await;

    Ok(())
}

#[tauri::command]
pub async fn remove_macro_action(
    state: State<'_, Arc<AppState>>,
    action_id: u64,
) -> Result<(), String> {
    let mut actions = state.macro_engine.actions.lock().await;
    let snapshot = actions.clone();
    let before = actions.len();
    actions.retain(|a| a.id != action_id);
    let changed = actions.len() != before;
    drop(actions);

    if changed {
        state.macro_engine.push_undo_snapshot(snapshot).await;
        super::spawn_persist_macro(&state.macro_engine).await;
    }

    Ok(())
}

#[tauri::command]
pub async fn duplicate_macro_action(
    state: State<'_, Arc<AppState>>,
    action_id: u64,
) -> Result<(), String> {
    let mut actions = state.macro_engine.actions.lock().await;
    if actions.len() >= crate::engine::macro_engine::state::MAX_MACRO_ACTIONS {
        return Err(format!(
            "Macro cannot contain more than {} actions.",
            crate::engine::macro_engine::state::MAX_MACRO_ACTIONS
        ));
    }
    let Some(index) = actions.iter().position(|action| action.id == action_id) else {
        return Err("Macro action was not found.".to_string());
    };

    let id = state
        .macro_engine
        .action_id_counter
        .fetch_add(1, Ordering::SeqCst);
    let mut duplicated = actions[index].clone();
    duplicated.id = id;
    let snapshot = actions.clone();
    actions.insert(index + 1, duplicated);
    drop(actions);

    state.macro_engine.push_undo_snapshot(snapshot).await;
    super::spawn_persist_macro(&state.macro_engine).await;

    Ok(())
}

#[tauri::command]
pub async fn export_macro_actions(
    state: State<'_, Arc<AppState>>,
    action_ids: Vec<u64>,
) -> Result<Vec<String>, String> {
    if action_ids.is_empty() {
        return Ok(Vec::new());
    }

    let ids: HashSet<u64> = action_ids.into_iter().collect();
    let actions = state.macro_engine.actions.lock().await;
    let mut exported = Vec::new();
    for action in actions.iter().filter(|action| ids.contains(&action.id)) {
        let json = serde_json::to_string(&action.config)
            .map_err(|e| format!("Failed to export macro action: {}", e))?;
        exported.push(json);
    }
    Ok(exported)
}

#[tauri::command]
pub async fn add_macro_actions(
    state: State<'_, Arc<AppState>>,
    action_jsons: Vec<String>,
    after_id: Option<u64>,
    before_id: Option<u64>,
) -> Result<Vec<u64>, String> {
    if action_jsons.is_empty() {
        return Ok(Vec::new());
    }

    let mut configs = Vec::with_capacity(action_jsons.len());
    for action_json in action_jsons {
        let mut config: MacroActionConfig = serde_json::from_str(&action_json)
            .map_err(|e| format!("Failed to parse action: {}", e))?;
        sanitize_macro_action_config(&mut config);
        configs.push(config);
    }

    let mut actions = state.macro_engine.actions.lock().await;
    if actions.len() + configs.len() > crate::engine::macro_engine::state::MAX_MACRO_ACTIONS {
        return Err(format!(
            "Macro cannot contain more than {} actions.",
            crate::engine::macro_engine::state::MAX_MACRO_ACTIONS
        ));
    }

    let insert_at = if let Some(id) = before_id {
        actions
            .iter()
            .position(|action| action.id == id)
            .unwrap_or(0)
    } else {
        after_id
            .and_then(|id| actions.iter().position(|action| action.id == id))
            .map(|index| index + 1)
            .unwrap_or(actions.len())
    };

    let mut new_ids = Vec::with_capacity(configs.len());
    let new_actions: Vec<MacroAction> = configs
        .into_iter()
        .map(|config| {
            let id = state
                .macro_engine
                .action_id_counter
                .fetch_add(1, Ordering::SeqCst);
            new_ids.push(id);
            MacroAction {
                id,
                timestamp_ms: 0,
                config,
            }
        })
        .collect();
    let snapshot = actions.clone();
    actions.splice(insert_at..insert_at, new_actions);
    drop(actions);

    state.macro_engine.push_undo_snapshot(snapshot).await;
    super::spawn_persist_macro(&state.macro_engine).await;

    Ok(new_ids)
}

#[tauri::command]
pub async fn remove_macro_actions(
    state: State<'_, Arc<AppState>>,
    action_ids: Vec<u64>,
) -> Result<(), String> {
    if action_ids.is_empty() {
        return Ok(());
    }

    let ids: HashSet<u64> = action_ids.into_iter().collect();
    let mut actions = state.macro_engine.actions.lock().await;
    let snapshot = actions.clone();
    let before = actions.len();
    actions.retain(|action| !ids.contains(&action.id));
    let changed = actions.len() != before;
    drop(actions);

    if changed {
        state.macro_engine.push_undo_snapshot(snapshot).await;
        super::spawn_persist_macro(&state.macro_engine).await;
    }

    Ok(())
}

#[tauri::command]
pub async fn duplicate_macro_actions(
    state: State<'_, Arc<AppState>>,
    action_ids: Vec<u64>,
) -> Result<Vec<u64>, String> {
    if action_ids.is_empty() {
        return Ok(Vec::new());
    }

    let ids: HashSet<u64> = action_ids.into_iter().collect();
    let mut actions = state.macro_engine.actions.lock().await;
    let selected_count = actions
        .iter()
        .filter(|action| ids.contains(&action.id))
        .count();
    if actions.len() + selected_count > crate::engine::macro_engine::state::MAX_MACRO_ACTIONS {
        return Err(format!(
            "Macro cannot contain more than {} actions.",
            crate::engine::macro_engine::state::MAX_MACRO_ACTIONS
        ));
    }

    let snapshot = actions.clone();
    let mut next_actions = Vec::with_capacity(actions.len() + selected_count);
    let mut new_ids = Vec::with_capacity(selected_count);
    for action in actions.drain(..) {
        let selected = ids.contains(&action.id);
        next_actions.push(action.clone());
        if selected {
            let id = state
                .macro_engine
                .action_id_counter
                .fetch_add(1, Ordering::SeqCst);
            let mut duplicated = action;
            duplicated.id = id;
            next_actions.push(duplicated);
            new_ids.push(id);
        }
    }
    *actions = next_actions;
    drop(actions);

    if !new_ids.is_empty() {
        state.macro_engine.push_undo_snapshot(snapshot).await;
        super::spawn_persist_macro(&state.macro_engine).await;
    }

    Ok(new_ids)
}

#[tauri::command]
pub async fn reorder_macro_actions(
    state: State<'_, Arc<AppState>>,
    action_ids: Vec<u64>,
) -> Result<(), String> {
    let mut actions = state.macro_engine.actions.lock().await;

    if action_ids.len() != actions.len() {
        return Err("Macro action list changed. Refresh and try again.".to_string());
    }

    let existing_ids: HashSet<u64> = actions.iter().map(|action| action.id).collect();
    let requested_ids: HashSet<u64> = action_ids.iter().copied().collect();

    if requested_ids.len() != action_ids.len() || requested_ids != existing_ids {
        return Err("Macro action order does not match the current action list.".to_string());
    }

    let snapshot = actions.clone();
    let mut actions_by_id: HashMap<u64, MacroAction> = actions
        .drain(..)
        .map(|action| (action.id, action))
        .collect();

    *actions = action_ids
        .into_iter()
        .filter_map(|id| actions_by_id.remove(&id))
        .collect();

    drop(actions);

    state.macro_engine.push_undo_snapshot(snapshot).await;
    super::spawn_persist_macro(&state.macro_engine).await;

    Ok(())
}

const MAX_IMPORT_MACRO_BYTES: usize = 10 * 1024 * 1024;

pub(super) fn parse_macro_import_payload(contents: &str) -> Result<MacroFile, String> {
    let trimmed = contents.trim();
    if trimmed.is_empty() {
        return Err("Macro file is empty.".to_string());
    }
    if trimmed.len() > MAX_IMPORT_MACRO_BYTES {
        return Err("Macro file exceeds the 10 MB size limit.".to_string());
    }

    let mut macro_file = if let Ok(file) = serde_json::from_str::<MacroFile>(trimmed) {
        file
    } else if let Ok(actions) = serde_json::from_str::<Vec<MacroAction>>(trimmed) {
        MacroFile::new(
            actions,
            MacroRepeatMode::default(),
            MacroRecordingOptions::default(),
        )
    } else {
        return Err("Invalid macro file format. Expected .flumacro or JSON.".to_string());
    };

    macro_file = macro_file.migrate();
    for (idx, action) in macro_file.actions.iter_mut().enumerate() {
        action.id = (idx + 1) as u64;
        sanitize_macro_action_config(&mut action.config);
    }

    Ok(macro_file)
}

#[tauri::command]
pub async fn export_macro_json(state: State<'_, Arc<AppState>>) -> Result<String, String> {
    let actions = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();

    let macro_file = MacroFile::new(actions, repeat_mode, recording_options);
    serde_json::to_string_pretty(&macro_file).map_err(|e| format!("Failed to serialize macro: {e}"))
}

async fn apply_imported_macro_file(
    state: &Arc<AppState>,
    app: &AppHandle,
    macro_file: MacroFile,
) -> Result<usize, String> {
    let player_state = state.macro_engine.player_state.lock().await.clone();
    if player_state != MacroPlayerState::Stopped {
        return Err("Stop macro playback or recording before importing a macro.".to_string());
    }

    let imported_count = macro_file.actions.len();
    let next_id = imported_count as u64 + 1;

    let previous = state.macro_engine.actions.lock().await.clone();
    if !previous.is_empty() || !macro_file.actions.is_empty() {
        state.macro_engine.push_undo_snapshot(previous).await;
    }
    *state.macro_engine.actions.lock().await = macro_file.actions.clone();
    *state.macro_engine.repeat_mode.lock().await = macro_file.repeat_mode.clone();
    *state.macro_engine.recording_options.lock().await = macro_file.recording_options.clone();
    state
        .macro_engine
        .action_id_counter
        .store(next_id, Ordering::SeqCst);

    storage::save_macro(
        &macro_file.actions,
        &macro_file.repeat_mode,
        &macro_file.recording_options,
    )
    .await?;

    let _ = app.emit("macro-actions-changed", serde_json::json!({}));
    let _ = app.emit(
        "macro-imported",
        serde_json::json!({
            "count": imported_count,
            "repeat_mode": macro_file.repeat_mode,
            "recording_options": macro_file.recording_options,
        }),
    );

    Ok(imported_count)
}

#[tauri::command]
pub async fn import_macro_json(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    contents: String,
) -> Result<usize, String> {
    let macro_file = parse_macro_import_payload(&contents)?;
    apply_imported_macro_file(state.inner(), &app, macro_file).await
}

#[tauri::command]
pub async fn import_macro_file(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    path: String,
) -> Result<usize, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Import path is empty.".to_string());
    }
    let parsed = std::path::Path::new(trimmed);
    let ext = parsed
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "json" && ext != "flumacro" {
        return Err("Import file must use a .json or .flumacro extension.".to_string());
    }
    let metadata = tokio::fs::metadata(parsed)
        .await
        .map_err(|e| format!("Failed to inspect macro file: {e}"))?;
    if metadata.len() > MAX_IMPORT_MACRO_BYTES as u64 {
        return Err("Macro file exceeds the 10 MB size limit.".to_string());
    }
    let contents = tokio::fs::read_to_string(parsed)
        .await
        .map_err(|e| format!("Failed to read macro file: {e}"))?;
    let macro_file = parse_macro_import_payload(&contents)?;
    apply_imported_macro_file(state.inner(), &app, macro_file).await
}

#[tauri::command]
pub async fn clear_macros(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let mut actions = state.macro_engine.actions.lock().await;
    let snapshot = actions.clone();
    actions.clear();
    drop(actions);

    if !snapshot.is_empty() {
        state.macro_engine.push_undo_snapshot(snapshot).await;
    }

    *state.macro_engine.player_state.lock().await = MacroPlayerState::Stopped;
    state
        .macro_engine
        .cancel_playback
        .store(true, Ordering::SeqCst);
    state
        .macro_engine
        .recording_active
        .store(false, Ordering::SeqCst);
    if let Ok(mut context) = state.macro_engine.recording_context.lock() {
        context.reset(None);
    }

    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();
    storage::save_macro(&[], &repeat_mode, &recording_options).await?;

    Ok(())
}

async fn apply_history_step(
    engine: &crate::engine::macro_engine::state::MacroEngineState,
    app: &AppHandle,
    is_undo: bool,
) -> Result<bool, String> {
    let player_state = engine.player_state.lock().await.clone();
    if player_state != MacroPlayerState::Stopped {
        return Err("Stop macro playback or recording before undoing or redoing.".to_string());
    }

    let next_actions = {
        let mut source = if is_undo {
            engine.undo_stack.lock().await
        } else {
            engine.redo_stack.lock().await
        };
        source.pop()
    };

    let Some(next_actions) = next_actions else {
        return Ok(false);
    };

    let previous = {
        let mut actions_guard = engine.actions.lock().await;
        let old = actions_guard.clone();
        *actions_guard = next_actions.clone();
        old
    };

    {
        let mut target = if is_undo {
            engine.redo_stack.lock().await
        } else {
            engine.undo_stack.lock().await
        };
        if target.len() >= crate::engine::macro_engine::state::MAX_MACRO_UNDO_STEPS {
            target.remove(0);
        }
        target.push(previous);
    }

    let next_id = next_actions.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    engine.action_id_counter.store(next_id, Ordering::SeqCst);

    super::spawn_persist_macro(engine).await;
    let _ = app.emit("macro-actions-changed", serde_json::json!({}));

    Ok(true)
}

#[tauri::command]
pub async fn undo_macro_actions(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<bool, String> {
    apply_history_step(&state.macro_engine, &app, true).await
}

#[tauri::command]
pub async fn redo_macro_actions(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<bool, String> {
    apply_history_step(&state.macro_engine, &app, false).await
}

#[tauri::command]
pub async fn load_macro(state: State<'_, Arc<AppState>>) -> Result<serde_json::Value, String> {
    let (actions, repeat_mode, recording_options) = storage::load_macro().await?;

    let mut state_actions = state.macro_engine.actions.lock().await;
    *state_actions = actions.clone();
    drop(state_actions);

    let mut state_repeat_mode = state.macro_engine.repeat_mode.lock().await;
    *state_repeat_mode = repeat_mode.clone();
    drop(state_repeat_mode);

    let mut state_recording_options = state.macro_engine.recording_options.lock().await;
    *state_recording_options = recording_options;
    drop(state_recording_options);

    let max_id = actions.iter().map(|a| a.id).max().unwrap_or(0);
    state
        .macro_engine
        .action_id_counter
        .store(max_id + 1, Ordering::SeqCst);

    Ok(serde_json::json!({
        "actions": actions.len(),
        "repeat_mode": match repeat_mode {
            MacroRepeatMode::Infinite => "infinite".to_string(),
            MacroRepeatMode::FiniteTimes { count } => format!("finite_times_{}", count),
            MacroRepeatMode::FiniteSeconds { duration_ms } => format!("finite_seconds_{}", duration_ms),
        }
    }))
}

#[tauri::command]
pub async fn save_macro_cmd(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let actions = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();

    storage::save_macro(&actions, &repeat_mode, &recording_options).await
}

#[tauri::command]
pub async fn get_macro_actions(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<serde_json::Value>, String> {
    let actions = state.macro_engine.actions.lock().await.clone();

    let result: Vec<serde_json::Value> = actions.iter().map(|action| {
        serde_json::json!({
            "id": action.id,
            "timestamp_ms": action.timestamp_ms,
            "config": match &action.config {
                MacroActionConfig::Mouse { button, action: mouse_action, position, clicks } => {
                    serde_json::json!({
                        "type": "mouse",
                        "button": match button {
                            MacroMouseButton::Left => "left",
                            MacroMouseButton::Middle => "middle",
                            MacroMouseButton::Right => "right",
                            MacroMouseButton::Front => "front",
                            MacroMouseButton::Back => "back",
                        },
                        "action": match mouse_action {
                            MacroMouseAction::Press => "press".to_string(),
                            MacroMouseAction::Hold { duration_ms } => format!("hold_{}", duration_ms),
                            MacroMouseAction::Down => "down".to_string(),
                            MacroMouseAction::Up => "up".to_string(),
                        },
                        "position": position.map(|(x, y)| format!("{},{}", x, y)),
                        "clicks": *clicks,
                    })
                }
                MacroActionConfig::Move { x, y, style } => {
                    serde_json::json!({
                        "type": "move",
                        "x": x,
                        "y": y,
                        "style": match style {
                            MacroMoveStyle::Instant => "instant".to_string(),
                            MacroMoveStyle::Linear { duration_ms } => format!("linear_{}", duration_ms),
                            MacroMoveStyle::Smooth { path, duration_ms } => {
                                format!("smooth_{}_{}", duration_ms, path.len())
                            }
                        },
                    })
                }
                MacroActionConfig::Keyboard { key, text, modifiers, action } => {
                    serde_json::json!({
                        "type": "keyboard",
                        "key": key,
                        "text": text,
                        "modifiers": modifiers.join("+"),
                        "action": match action {
                            MacroKeyboardAction::Press => "press".to_string(),
                            MacroKeyboardAction::Hold { duration_ms } => format!("hold_{}", duration_ms),
                            MacroKeyboardAction::Down => "down".to_string(),
                            MacroKeyboardAction::Up => "up".to_string(),
                        },
                    })
                }
                MacroActionConfig::Sleep { duration_ms } => {
                    serde_json::json!({
                        "type": "sleep",
                        "duration_ms": duration_ms,
                    })
                }
                MacroActionConfig::Scroll { clicks } => {
                    serde_json::json!({
                        "type": "scroll",
                        "clicks": clicks,
                    })
                }
                MacroActionConfig::RawMove { points } => {
                    let duration_ms = points
                        .first()
                        .and_then(|first| points.last().map(|last| (last.2.saturating_sub(first.2)) as u32))
                        .unwrap_or(0);
                    serde_json::json!({
                        "type": "raw_move",
                        "points": points.len(),
                        "duration_ms": duration_ms,
                        "start": points.first().map(|(x, y, _)| format!("{}, {}", x, y)),
                        "end": points.last().map(|(x, y, _)| format!("{}, {}", x, y)),
                    })
                }
            }
        })
    }).collect();

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::super::super::clamp_u64;
    use super::*;
    use crate::engine::config_store::{
        MAX_CPS, MAX_MACRO_REPEAT_DURATION_MS, MIN_CPS, MIN_MACRO_REPEAT_DURATION_MS,
    };

    #[test]
    fn numeric_clamps_keep_values_in_runtime_ranges() {
        assert_eq!(clamp_u32(0, MIN_CPS, MAX_CPS), MIN_CPS);
        assert_eq!(clamp_u32(u32::MAX, MIN_CPS, MAX_CPS), MAX_CPS);
        assert_eq!(
            clamp_u64(
                u64::MAX,
                MIN_MACRO_REPEAT_DURATION_MS,
                MAX_MACRO_REPEAT_DURATION_MS,
            ),
            MAX_MACRO_REPEAT_DURATION_MS
        );
    }

    #[test]
    fn macro_action_sanitizer_clamps_embedded_durations() {
        let mut action = MacroActionConfig::Sleep { duration_ms: 0 };
        sanitize_macro_action_config(&mut action);
        assert!(matches!(
            action,
            MacroActionConfig::Sleep {
                duration_ms: MIN_MACRO_ACTION_DURATION_MS
            }
        ));

        let mut action = MacroActionConfig::Keyboard {
            key: "A".to_string(),
            text: None,
            modifiers: Vec::new(),
            action: MacroKeyboardAction::Hold {
                duration_ms: u32::MAX,
            },
        };
        sanitize_macro_action_config(&mut action);
        assert!(matches!(
            action,
            MacroActionConfig::Keyboard {
                action: MacroKeyboardAction::Hold {
                    duration_ms: MAX_MACRO_ACTION_DURATION_MS
                },
                ..
            }
        ));
    }

    #[test]
    fn parse_macro_import_supports_macro_file_and_raw_action_array() {
        let sample = vec![MacroAction {
            id: 99,
            timestamp_ms: 0,
            config: MacroActionConfig::Sleep { duration_ms: 0 },
        }];
        let raw_array = serde_json::to_string(&sample).expect("serialize Vec<MacroAction>");
        let parsed = parse_macro_import_payload(&raw_array).expect("raw array should parse");
        assert_eq!(parsed.actions.len(), 1);
        assert_eq!(parsed.actions[0].id, 1);
        assert!(matches!(
            parsed.actions[0].config,
            MacroActionConfig::Sleep {
                duration_ms: MIN_MACRO_ACTION_DURATION_MS
            }
        ));

        let v2_json = serde_json::to_string(&parsed).expect("serialize MacroFile");
        let reparsed = parse_macro_import_payload(&v2_json).expect("MacroFile should parse");
        assert_eq!(reparsed.actions.len(), 1);
        assert!(parse_macro_import_payload("not json").is_err());
    }
}
