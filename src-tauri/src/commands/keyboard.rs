use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

use super::{clamp_u32, is_macro_playing, MAX_MACRO_ACTION_DURATION_MS};
use crate::engine::config_store::{
    MAX_CPS, MAX_HOLD_DURATION, MAX_REPEAT_COUNT, MAX_VARIATION_MS, MIN_CPS, MIN_HOLD_DURATION,
    MIN_REPEAT_COUNT,
};
use crate::engine::state::{
    AppState, ClickMode, HoldUnit, KeyboardModifier, RepeatMode, RepeatUnit,
};

#[tauri::command]
pub fn toggle_keyboard_clicker(state: State<'_, Arc<AppState>>, app: AppHandle) -> bool {
    let current_running = state.kb_is_running.load(Ordering::SeqCst);
    let new_state = !current_running;
    if new_state && (state.is_running.load(Ordering::SeqCst) || is_macro_playing(state.inner())) {
        return false;
    }

    state.kb_is_running.store(new_state, Ordering::SeqCst);
    let _ = app.emit(
        "keyboard-status-changed",
        serde_json::json!({ "running": new_state }),
    );
    crate::refresh_tray_menu(&app);
    new_state
}

#[tauri::command]
pub async fn set_keyboard_key(
    state: tauri::State<'_, Arc<AppState>>,
    key: String,
) -> Result<(), String> {
    *state.keyboard_key.lock().await = key;
    Ok(())
}

#[tauri::command]
pub async fn set_keyboard_modifiers(
    state: tauri::State<'_, Arc<AppState>>,
    modifiers: String,
) -> Result<(), String> {
    let mod_enum = KeyboardModifier::from_str(&modifiers);
    *state.keyboard_modifiers.lock().await = mod_enum;
    Ok(())
}

#[tauri::command]
pub async fn set_keyboard_click_mode(
    state: tauri::State<'_, Arc<AppState>>,
    mode: String,
) -> Result<(), String> {
    let click_mode = match mode.as_str() {
        "press" => ClickMode::Press,
        "hold" => ClickMode::Hold,
        _ => ClickMode::Press,
    };
    *state.kb_click_mode.lock().await = click_mode;
    Ok(())
}

#[tauri::command]
pub fn set_keyboard_hold_duration(state: State<'_, Arc<AppState>>, duration: u32) {
    state.kb_hold_duration.store(
        clamp_u32(duration, MIN_HOLD_DURATION, MAX_HOLD_DURATION),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub async fn set_keyboard_hold_unit(
    state: tauri::State<'_, Arc<AppState>>,
    unit: String,
) -> Result<(), String> {
    let hold_unit = match unit.as_str() {
        "ms" => HoldUnit::Milliseconds,
        "s" => HoldUnit::Seconds,
        _ => HoldUnit::Milliseconds,
    };
    *state.kb_hold_unit.lock().await = hold_unit;
    Ok(())
}

#[tauri::command]
pub async fn set_keyboard_repeat_mode(
    state: tauri::State<'_, Arc<AppState>>,
    mode: String,
) -> Result<(), String> {
    let repeat_mode = match mode.as_str() {
        "infinite" => RepeatMode::Infinite,
        "finite" => RepeatMode::Finite,
        _ => RepeatMode::Infinite,
    };
    *state.kb_repeat_mode.lock().await = repeat_mode;
    Ok(())
}

#[tauri::command]
pub fn set_keyboard_repeat_count(state: State<'_, Arc<AppState>>, count: u32) {
    state.kb_repeat_count.store(
        clamp_u32(count, MIN_REPEAT_COUNT, MAX_REPEAT_COUNT),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub async fn set_keyboard_repeat_unit(
    state: tauri::State<'_, Arc<AppState>>,
    unit: String,
) -> Result<(), String> {
    let repeat_unit = match unit.as_str() {
        "times" => RepeatUnit::Times,
        "seconds" => RepeatUnit::Seconds,
        _ => RepeatUnit::Times,
    };
    *state.kb_repeat_unit.lock().await = repeat_unit;
    Ok(())
}

#[tauri::command]
pub fn set_keyboard_cps(state: State<'_, Arc<AppState>>, cps: u32) {
    state
        .kb_cps
        .store(clamp_u32(cps, MIN_CPS, MAX_CPS), Ordering::SeqCst);
}

#[tauri::command]
pub fn set_keyboard_interval_ms(state: State<'_, Arc<AppState>>, interval_ms: u32) {
    state.kb_interval_ms.store(
        interval_ms.min(MAX_MACRO_ACTION_DURATION_MS),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub fn set_keyboard_variation_ms(state: State<'_, Arc<AppState>>, variation: u32) {
    state
        .kb_variation_ms
        .store(variation.min(MAX_VARIATION_MS), Ordering::SeqCst);
}
