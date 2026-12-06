use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

use super::{clamp_u32, current_cursor_position, is_macro_playing};
use crate::engine::config_store::{
    MAX_CPS, MAX_HOLD_DURATION, MAX_JIGGLER_DISTANCE, MAX_JIGGLER_INTERVAL_MS, MAX_REPEAT_COUNT,
    MAX_VARIATION_MS, MIN_CPS, MIN_HOLD_DURATION, MIN_JIGGLER_DISTANCE, MIN_JIGGLER_INTERVAL_MS,
    MIN_REPEAT_COUNT,
};
use crate::engine::state::{
    AppState, ClickMode, ClickType, HoldUnit, JigglerPattern, MouseButton, PositionMode,
    RepeatMode, RepeatUnit,
};

fn clamp_mouse_runtime_cps(cps: u32) -> u32 {
    clamp_u32(cps, MIN_CPS, MAX_CPS)
}

fn current_jiggler_pattern(state: &Arc<AppState>) -> JigglerPattern {
    state
        .jiggler_pattern
        .try_lock()
        .map(|pattern| *pattern)
        .unwrap_or(JigglerPattern::Random)
}

fn ozone_is_selected(state: &Arc<AppState>) -> bool {
    state.is_jiggler_active.load(Ordering::SeqCst)
        && current_jiggler_pattern(state) == JigglerPattern::OZone
}

pub(crate) fn set_ozone_anchor(state: &Arc<AppState>, x: i32, y: i32) {
    state.ozone_center_x.store(x, Ordering::SeqCst);
    state.ozone_center_y.store(y, Ordering::SeqCst);
    state.ozone_anchor_ready.store(true, Ordering::SeqCst);
    state
        .ozone_wait_for_click_anchor
        .store(false, Ordering::SeqCst);
}

pub(crate) fn capture_pending_ozone_anchor(
    state: &Arc<AppState>,
    _app: &AppHandle,
    position: Option<(i32, i32)>,
) {
    if !state
        .ozone_wait_for_click_anchor
        .swap(false, Ordering::SeqCst)
    {
        return;
    }

    if !state.is_running.load(Ordering::SeqCst) || !ozone_is_selected(state) {
        return;
    }

    if let Some((x, y)) = position.or_else(|| current_cursor_position().ok()) {
        set_ozone_anchor(state, x, y);
    }
}

pub(crate) fn prepare_ozone_for_clicker_start(
    state: &Arc<AppState>,
    app: &AppHandle,
    wait_for_click_anchor: bool,
) {
    if !ozone_is_selected(state) {
        state.ozone_anchor_ready.store(false, Ordering::SeqCst);
        state
            .ozone_wait_for_click_anchor
            .store(false, Ordering::SeqCst);
        return;
    }

    if wait_for_click_anchor {
        state.ozone_anchor_ready.store(false, Ordering::SeqCst);
        state
            .ozone_wait_for_click_anchor
            .store(true, Ordering::SeqCst);
        let _ = app.emit(
            "ozone-anchor-waiting",
            serde_json::json!({ "waiting": true }),
        );
        return;
    }

    if let Ok((x, y)) = current_cursor_position() {
        set_ozone_anchor(state, x, y);
    }
}

#[tauri::command]
pub fn toggle_clicker(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    source: Option<String>,
) -> bool {
    let current_running = state.is_running.load(Ordering::SeqCst);
    let new_state = !current_running;
    if new_state && (state.kb_is_running.load(Ordering::SeqCst) || is_macro_playing(state.inner()))
    {
        return false;
    }

    state.is_running.store(new_state, Ordering::SeqCst);
    if new_state {
        prepare_ozone_for_clicker_start(state.inner(), &app, source.as_deref() == Some("button"));
    } else {
        state.ozone_anchor_ready.store(false, Ordering::SeqCst);
        state
            .ozone_wait_for_click_anchor
            .store(false, Ordering::SeqCst);
    }
    let _ = app.emit(
        "status-changed",
        serde_json::json!({ "running": new_state }),
    );
    crate::refresh_tray_menu(&app);
    new_state
}

#[tauri::command]
pub fn set_cps(state: State<'_, Arc<AppState>>, cps: u32) {
    let clamped = clamp_mouse_runtime_cps(cps);
    state.cps.store(clamped, Ordering::SeqCst);
    let interval_us = if clamped == 0 {
        0
    } else {
        1_000_000u64 / clamped.max(1) as u64
    };
    state.mouse_interval_us.store(interval_us, Ordering::SeqCst);
}

#[tauri::command]
pub fn set_mouse_interval_ms(state: State<'_, Arc<AppState>>, interval_ms: u32) {
    let clamped_ms = interval_ms.min(86_400_000);
    let runtime_cps = 1000u32
        .checked_div(clamped_ms)
        .map(|cps| cps.max(1))
        .unwrap_or(0);
    state
        .cps
        .store(clamp_mouse_runtime_cps(runtime_cps), Ordering::SeqCst);
    state
        .mouse_interval_us
        .store((clamped_ms as u64).saturating_mul(1000), Ordering::SeqCst);
}

#[tauri::command]
pub fn toggle_jiggler(state: State<'_, Arc<AppState>>, app: AppHandle) -> bool {
    let new_val = !state.is_jiggler_active.load(Ordering::SeqCst);
    state.is_jiggler_active.store(new_val, Ordering::SeqCst);
    if !new_val {
        state.ozone_anchor_ready.store(false, Ordering::SeqCst);
        state
            .ozone_wait_for_click_anchor
            .store(false, Ordering::SeqCst);
    } else if state.is_running.load(Ordering::SeqCst)
        && current_jiggler_pattern(state.inner()) == JigglerPattern::OZone
    {
        prepare_ozone_for_clicker_start(state.inner(), &app, false);
    }
    crate::refresh_tray_menu(&app);
    new_val
}

#[tauri::command]
pub fn set_jiggler_distance(state: State<'_, Arc<AppState>>, distance: u32) {
    state.jiggler_distance.store(
        clamp_u32(distance, MIN_JIGGLER_DISTANCE, MAX_JIGGLER_DISTANCE),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub fn set_jiggler_interval(state: State<'_, Arc<AppState>>, interval: u32) {
    state.jiggler_interval.store(
        clamp_u32(interval, MIN_JIGGLER_INTERVAL_MS, MAX_JIGGLER_INTERVAL_MS),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub async fn set_jiggler_pattern(
    state: tauri::State<'_, Arc<AppState>>,
    app: AppHandle,
    pattern: String,
) -> Result<(), String> {
    let jiggler_pattern = match pattern.as_str() {
        "rnd" => JigglerPattern::Random,
        "lin" => JigglerPattern::Linear,
        "cir" => JigglerPattern::Circle,
        "ozn" => JigglerPattern::OZone,
        "lis" => JigglerPattern::Lissajous,
        _ => JigglerPattern::Random,
    };
    *state.jiggler_pattern.lock().await = jiggler_pattern;
    if jiggler_pattern != JigglerPattern::OZone {
        state.ozone_anchor_ready.store(false, Ordering::SeqCst);
        state
            .ozone_wait_for_click_anchor
            .store(false, Ordering::SeqCst);
    } else if state.is_running.load(Ordering::SeqCst) {
        prepare_ozone_for_clicker_start(state.inner(), &app, false);
    }
    Ok(())
}

#[tauri::command]
pub async fn set_mouse_button(
    state: tauri::State<'_, Arc<AppState>>,
    button: String,
) -> Result<(), String> {
    let btn = match button.as_str() {
        "left" => MouseButton::Left,
        "middle" => MouseButton::Middle,
        "right" => MouseButton::Right,
        "front" => MouseButton::Front,
        "back" => MouseButton::Back,
        _ => MouseButton::Left,
    };
    *state.mouse_button.lock().await = btn;
    Ok(())
}

#[tauri::command]
pub async fn set_click_mode(
    state: tauri::State<'_, Arc<AppState>>,
    mode: String,
) -> Result<(), String> {
    let click_mode = match mode.as_str() {
        "press" => ClickMode::Press,
        "hold" => ClickMode::Hold,
        _ => ClickMode::Press,
    };
    *state.click_mode.lock().await = click_mode;
    Ok(())
}

#[tauri::command]
pub async fn set_click_type(
    state: tauri::State<'_, Arc<AppState>>,
    click_type: String,
) -> Result<(), String> {
    let parsed = match click_type.as_str() {
        "double" => ClickType::Double,
        "triple" => ClickType::Triple,
        _ => ClickType::Single,
    };
    *state.click_type.lock().await = parsed;
    Ok(())
}

#[tauri::command]
pub fn set_hold_duration(state: State<'_, Arc<AppState>>, duration: u32) {
    state.hold_duration.store(
        clamp_u32(duration, MIN_HOLD_DURATION, MAX_HOLD_DURATION),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub async fn set_hold_unit(
    state: tauri::State<'_, Arc<AppState>>,
    unit: String,
) -> Result<(), String> {
    let hold_unit = match unit.as_str() {
        "ms" => HoldUnit::Milliseconds,
        "s" => HoldUnit::Seconds,
        _ => HoldUnit::Milliseconds,
    };
    *state.hold_unit.lock().await = hold_unit;
    Ok(())
}

#[tauri::command]
pub async fn set_repeat_mode(
    state: tauri::State<'_, Arc<AppState>>,
    mode: String,
) -> Result<(), String> {
    let repeat_mode = match mode.as_str() {
        "infinite" => RepeatMode::Infinite,
        "finite" => RepeatMode::Finite,
        _ => RepeatMode::Infinite,
    };
    *state.repeat_mode.lock().await = repeat_mode;
    Ok(())
}

#[tauri::command]
pub fn set_repeat_count(state: State<'_, Arc<AppState>>, count: u32) {
    state.repeat_count.store(
        clamp_u32(count, MIN_REPEAT_COUNT, MAX_REPEAT_COUNT),
        Ordering::SeqCst,
    );
}

#[tauri::command]
pub async fn set_repeat_unit(
    state: tauri::State<'_, Arc<AppState>>,
    unit: String,
) -> Result<(), String> {
    let repeat_unit = match unit.as_str() {
        "times" => RepeatUnit::Times,
        "seconds" => RepeatUnit::Seconds,
        _ => RepeatUnit::Times,
    };
    *state.repeat_unit.lock().await = repeat_unit;
    Ok(())
}

#[tauri::command]
pub async fn set_position_mode(
    state: tauri::State<'_, Arc<AppState>>,
    mode: String,
) -> Result<(), String> {
    let position_mode = match mode.as_str() {
        "current" => PositionMode::Current,
        "custom" => PositionMode::Custom,
        _ => PositionMode::Current,
    };
    *state.position_mode.lock().await = position_mode;
    Ok(())
}

#[tauri::command]
pub fn set_position(state: State<'_, Arc<AppState>>, x: i32, y: i32) {
    state.coord_x.store(x, Ordering::SeqCst);
    state.coord_y.store(y, Ordering::SeqCst);
}

#[tauri::command]
pub fn set_variation_ms(state: State<'_, Arc<AppState>>, variation: u32) {
    state
        .variation_ms
        .store(variation.min(MAX_VARIATION_MS), Ordering::SeqCst);
}

#[tauri::command]
pub async fn pick_cursor_position(delay_ms: Option<u64>) -> Result<serde_json::Value, String> {
    let delay_ms = delay_ms.unwrap_or(0).min(15_000);
    if delay_ms > 0 {
        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
    }

    let (x, y) = current_cursor_position()?;
    Ok(serde_json::json!({
        "x": x,
        "y": y
    }))
}
