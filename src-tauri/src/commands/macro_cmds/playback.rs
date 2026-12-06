use std::collections::HashSet;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, State};

use super::super::{clamp_u32, clamp_u64};
use crate::engine::config_store::{
    MAX_MACRO_REPEAT_DURATION_MS, MAX_REPEAT_COUNT, MIN_MACRO_REPEAT_DURATION_MS, MIN_REPEAT_COUNT,
};
use crate::engine::macro_engine::storage;
use crate::engine::macro_engine::types::{MacroAction, MacroPlayerState, MacroRepeatMode};
use crate::engine::state::AppState;

#[tauri::command]
pub async fn toggle_macro_player(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<bool, String> {
    let current_state = state.macro_engine.player_state.lock().await.clone();

    match current_state {
        MacroPlayerState::Playing => {
            drop(state.macro_engine.player_state.lock().await);
            crate::engine::macro_engine::playback::stop_playback(&state.macro_engine, app).await;
            Ok(false)
        }
        MacroPlayerState::Recording => {
            Err("Stop macro recording before starting playback.".to_string())
        }
        MacroPlayerState::Stopped => {
            drop(state.macro_engine.player_state.lock().await);
            crate::engine::macro_engine::playback::start_playback(&state.macro_engine, app).await?;
            Ok(true)
        }
    }
}

#[tauri::command]
pub async fn play_macro_actions(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    action_ids: Vec<u64>,
) -> Result<(), String> {
    if state.is_running.load(Ordering::SeqCst) || state.kb_is_running.load(Ordering::SeqCst) {
        return Err("Another mode is already running.".to_string());
    }
    if action_ids.is_empty() {
        return Err("Select at least one macro action.".to_string());
    }

    let ids: HashSet<u64> = action_ids.into_iter().collect();
    let actions: Vec<MacroAction> = state
        .macro_engine
        .actions
        .lock()
        .await
        .iter()
        .filter(|action| ids.contains(&action.id))
        .cloned()
        .collect();

    crate::engine::macro_engine::playback::start_actions_playback(
        &state.macro_engine,
        app,
        actions,
        MacroRepeatMode::FiniteTimes { count: 1 },
    )
    .await
}

#[tauri::command]
pub async fn set_macro_repeat_mode(
    state: State<'_, Arc<AppState>>,
    mode: String,
) -> Result<(), String> {
    let repeat_mode = match mode.as_str() {
        "infinite" => MacroRepeatMode::Infinite,
        "finite_times" => MacroRepeatMode::FiniteTimes { count: 1 },
        "finite_seconds" => MacroRepeatMode::FiniteSeconds { duration_ms: 10000 },
        _ => MacroRepeatMode::Infinite,
    };

    *state.macro_engine.repeat_mode.lock().await = repeat_mode;

    let actions_clone = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();
    tokio::spawn(async move {
        let _ = storage::save_macro(&actions_clone, &repeat_mode, &recording_options).await;
    });

    Ok(())
}

#[tauri::command]
pub async fn set_macro_repeat_count(
    state: State<'_, Arc<AppState>>,
    count: u32,
) -> Result<(), String> {
    let mut repeat_mode = state.macro_engine.repeat_mode.lock().await;

    if let MacroRepeatMode::FiniteTimes { .. } = *repeat_mode {
        *repeat_mode = MacroRepeatMode::FiniteTimes {
            count: clamp_u32(count, MIN_REPEAT_COUNT, MAX_REPEAT_COUNT),
        };
    }

    drop(repeat_mode);

    let actions_clone = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();
    tokio::spawn(async move {
        let _ = storage::save_macro(&actions_clone, &repeat_mode, &recording_options).await;
    });

    Ok(())
}

#[tauri::command]
pub async fn set_macro_repeat_duration(
    state: State<'_, Arc<AppState>>,
    duration_ms: u64,
) -> Result<(), String> {
    let mut repeat_mode = state.macro_engine.repeat_mode.lock().await;

    if let MacroRepeatMode::FiniteSeconds { .. } = *repeat_mode {
        *repeat_mode = MacroRepeatMode::FiniteSeconds {
            duration_ms: clamp_u64(
                duration_ms,
                MIN_MACRO_REPEAT_DURATION_MS,
                MAX_MACRO_REPEAT_DURATION_MS,
            ),
        };
    }

    drop(repeat_mode);

    let actions_clone = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();
    tokio::spawn(async move {
        let _ = storage::save_macro(&actions_clone, &repeat_mode, &recording_options).await;
    });

    Ok(())
}

#[tauri::command]
pub async fn get_macro_player_state(state: State<'_, Arc<AppState>>) -> Result<String, String> {
    let player_state = state.macro_engine.player_state.lock().await.clone();
    Ok(match player_state {
        MacroPlayerState::Stopped => "stopped".to_string(),
        MacroPlayerState::Playing => "playing".to_string(),
        MacroPlayerState::Recording => "recording".to_string(),
    })
}

#[tauri::command]
pub async fn set_macro_speed_multiplier(
    state: State<'_, Arc<AppState>>,
    multiplier: f64,
) -> Result<(), String> {
    if multiplier <= 0.0 {
        return Err("Multiplier must be greater than zero".to_string());
    }
    *state.macro_engine.speed_multiplier.lock().await = multiplier;
    Ok(())
}

#[tauri::command]
pub async fn get_macro_speed_multiplier(state: State<'_, Arc<AppState>>) -> Result<f64, String> {
    Ok(*state.macro_engine.speed_multiplier.lock().await)
}
