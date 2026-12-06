pub mod config;
pub mod hotkeys;
pub mod keyboard;
pub mod macro_cmds;
pub mod mouse;
pub mod system;

pub use config::*;
pub use hotkeys::*;
pub use keyboard::*;
pub use macro_cmds::*;
pub use mouse::*;
pub use system::*;

use crate::engine::macro_engine::types::MacroPlayerState;
use crate::engine::state::AppState;
use enigo::{Enigo, Mouse, Settings};
use std::cell::RefCell;
use std::sync::atomic::Ordering;

thread_local! {
    static CACHED_ENIGO: RefCell<Option<Enigo>> = const { RefCell::new(None) };
}

pub(super) const MIN_MACRO_ACTION_DURATION_MS: u32 = 1;
pub(super) const MAX_MACRO_ACTION_DURATION_MS: u32 = 3_600_000;
pub(super) const MIN_DETECTED_RECORDED_HOLD_MS: u32 = 200;

pub(super) fn clamp_u32(value: u32, min: u32, max: u32) -> u32 {
    value.clamp(min, max)
}

pub(super) fn clamp_u64(value: u64, min: u64, max: u64) -> u64 {
    value.clamp(min, max)
}

pub(super) fn is_macro_playing(state: &AppState) -> bool {
    !state.macro_engine.cancel_playback.load(Ordering::SeqCst)
        && state
            .macro_engine
            .player_state
            .try_lock()
            .map(|guard| matches!(*guard, MacroPlayerState::Playing | MacroPlayerState::Paused))
            .unwrap_or(false)
}

pub(super) fn current_cursor_position() -> Result<(i32, i32), String> {
    CACHED_ENIGO.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            *slot = Some(
                Enigo::new(&Settings::default())
                    .map_err(|e| format!("Failed to initialize input bridge: {e}"))?,
            );
        }
        let result = slot
            .as_ref()
            .ok_or_else(|| "Input bridge unavailable".to_string())?
            .location();
        match result {
            Ok(pos) => Ok(pos),
            Err(first_err) => {
                *slot = None;
                let fresh = Enigo::new(&Settings::default())
                    .map_err(|e| format!("Failed to reinitialize input bridge: {e}"))?;
                let pos = fresh
                    .location()
                    .map_err(|e| format!("Failed to read cursor position: {e} ({first_err})"))?;
                *slot = Some(fresh);
                Ok(pos)
            }
        }
    })
}

pub(super) fn macro_supported_mouse_buttons() -> Vec<&'static str> {
    let mut buttons = vec!["left", "middle", "right"];
    #[cfg(not(target_os = "macos"))]
    {
        buttons.push("front");
        buttons.push("back");
    }
    buttons
}
