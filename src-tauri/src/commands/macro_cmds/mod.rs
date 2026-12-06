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

pub(super) async fn spawn_persist_macro(macro_state: &MacroEngineState) {
    let actions = macro_state.actions.lock().await.clone();
    let repeat_mode = macro_state.repeat_mode.lock().await.clone();
    let recording_options = macro_state.recording_options.lock().await.clone();
    let generation = storage::next_save_generation();
    tokio::spawn(async move {
        let _ =
            storage::save_macro_if_latest(generation, &actions, &repeat_mode, &recording_options)
                .await;
    });
}
