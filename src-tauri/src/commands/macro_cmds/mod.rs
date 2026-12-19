pub mod actions;
pub mod batch;
pub mod playback;
pub mod recording;

pub use actions::*;
pub use batch::*;
pub use playback::*;
pub use recording::*;

use crate::engine::macro_engine::state::MacroEngineState;
use crate::engine::macro_engine::storage;

const MACRO_SAVE_DEBOUNCE: std::time::Duration = std::time::Duration::from_millis(250);

pub(super) async fn spawn_persist_macro(macro_state: &MacroEngineState) {
    let actions = macro_state.actions.clone();
    let repeat_mode = macro_state.repeat_mode.clone();
    let recording_options = macro_state.recording_options.clone();
    let generation = storage::next_save_generation();
    tokio::spawn(async move {
        tokio::time::sleep(MACRO_SAVE_DEBOUNCE).await;
        if !storage::is_latest_save_generation(generation) {
            return;
        }
        let actions = actions.lock().await.clone();
        let repeat_mode = repeat_mode.lock().await.clone();
        let recording_options = recording_options.lock().await.clone();
        let _ =
            storage::save_macro_if_latest(generation, &actions, &repeat_mode, &recording_options)
                .await;
    });
}
