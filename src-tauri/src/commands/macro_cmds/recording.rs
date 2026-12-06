use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, State};

use super::super::hotkeys::{macro_playback_backend, macro_recording_backend};
use super::super::macro_supported_mouse_buttons;
use crate::engine::macro_engine::storage;
use crate::engine::macro_engine::types::MacroRecordingOptions;
use crate::engine::state::AppState;

#[tauri::command]
pub async fn get_macro_capabilities(
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    let supported = state
        .macro_engine
        .recording_supported
        .load(Ordering::SeqCst);
    let recording_error = state
        .macro_engine
        .recording_error
        .lock()
        .ok()
        .and_then(|guard| guard.clone());

    Ok(serde_json::json!({
        "supported_mouse_buttons": macro_supported_mouse_buttons(),
        "recording_supported": supported,
        "recording_reason": recording_error,
        "playback_backend": macro_playback_backend(),
        "recording_backend": macro_recording_backend(),
        "pick_delay_ms": 5000u64,
        "smooth_move_supported": true,
        "cursor_pick_supported": true
    }))
}

#[tauri::command]
pub async fn get_macro_recording_options(
    state: State<'_, Arc<AppState>>,
) -> Result<MacroRecordingOptions, String> {
    Ok(state.macro_engine.recording_options.lock().await.clone())
}

#[tauri::command]
pub async fn set_macro_recording_options(
    state: State<'_, Arc<AppState>>,
    options_json: String,
) -> Result<MacroRecordingOptions, String> {
    let options: MacroRecordingOptions = serde_json::from_str(&options_json)
        .map_err(|e| format!("Failed to parse recording options: {}", e))?;

    {
        let mut state_options = state.macro_engine.recording_options.lock().await;
        *state_options = options.clone();
    }

    let actions = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let persisted_options = options.clone();
    tokio::spawn(async move {
        let _ = storage::save_macro(&actions, &repeat_mode, &persisted_options).await;
    });

    Ok(options)
}

#[tauri::command]
pub async fn start_macro_recording(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<(), String> {
    if state.is_running.load(Ordering::SeqCst) || state.kb_is_running.load(Ordering::SeqCst) {
        return Err("Stop the active clicker before recording a macro.".to_string());
    }
    crate::engine::macro_engine::recording::start_recording(&state.macro_engine, app).await
}

#[tauri::command]
pub async fn stop_macro_recording(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<(), String> {
    crate::engine::macro_engine::recording::stop_recording(&state.macro_engine, app).await
}
