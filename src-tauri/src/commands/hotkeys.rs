use std::str::FromStr;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::engine::state::{AppState, RuntimeHotkeys};

fn hotkey_field_mut<'a>(hotkeys: &'a mut RuntimeHotkeys, action: &str) -> Option<&'a mut String> {
    match action {
        "toggle_start_stop" | "toggle-start-stop" => Some(&mut hotkeys.toggle_start_stop),
        "pick_position" | "pick-position" => Some(&mut hotkeys.pick_position),
        "toggle_macro_recording" | "toggle-macro-recording" => {
            Some(&mut hotkeys.toggle_macro_recording)
        }
        "panic_stop" | "panic-stop" => Some(&mut hotkeys.panic_stop),
        _ => None,
    }
}

fn hotkey_entries(hotkeys: &RuntimeHotkeys) -> [(&'static str, &str); 4] {
    [
        ("toggle_start_stop", hotkeys.toggle_start_stop.as_str()),
        ("pick_position", hotkeys.pick_position.as_str()),
        (
            "toggle_macro_recording",
            hotkeys.toggle_macro_recording.as_str(),
        ),
        ("panic_stop", hotkeys.panic_stop.as_str()),
    ]
}

fn hotkey_action_title(action: &str) -> &'static str {
    match action {
        "toggle_start_stop" => "Toggle Start/Stop",
        "pick_position" => "Pick Position",
        "toggle_macro_recording" => "Macro Recording",
        "panic_stop" => "Panic Stop",
        _ => "Unknown action",
    }
}

#[tauri::command]
pub async fn get_hotkeys(state: State<'_, Arc<AppState>>) -> Result<RuntimeHotkeys, String> {
    Ok(state.hotkeys.lock().await.clone())
}

#[tauri::command]
pub fn get_platform_capabilities() -> serde_json::Value {
    serde_json::json!({
        "window_acrylic": crate::window_acrylic_supported(),
        "system_startup": crate::system_startup_supported(),
        "global_hotkeys": crate::global_hotkeys_supported(),
        "hotkey_backend": crate::hotkey_backend(),
        "extended_mouse_buttons": !cfg!(target_os = "macos"),
        "wayland": crate::is_wayland_session(),
        "os": std::env::consts::OS,
        "uinput_available": linux_uinput_available(),
        "macro_playback_backend": macro_playback_backend(),
        "recording_backend": macro_recording_backend(),
        "session_type": std::env::var("XDG_SESSION_TYPE").ok(),
        "desktop_environment": std::env::var("XDG_CURRENT_DESKTOP")
            .or_else(|_| std::env::var("DESKTOP_SESSION"))
            .ok(),
        "wayland_compositor": std::env::var("WAYLAND_DISPLAY").ok(),
        "window_manager": linux_window_manager_hint(),
        "webview_devtools": env!("CARGO_PKG_VERSION").contains("beta")
            && (cfg!(debug_assertions) || cfg!(feature = "beta-devtools")),
    })
}

#[cfg(target_os = "linux")]
fn linux_uinput_available() -> bool {
    std::fs::OpenOptions::new()
        .write(true)
        .open("/dev/uinput")
        .is_ok()
}

#[cfg(not(target_os = "linux"))]
fn linux_uinput_available() -> bool {
    true
}

pub(super) fn macro_playback_backend() -> &'static str {
    if cfg!(target_os = "linux") {
        "uinput"
    } else {
        "enigo"
    }
}

pub(super) fn macro_recording_backend() -> &'static str {
    if cfg!(target_os = "linux") && crate::is_wayland_session() {
        "unsupported_wayland"
    } else if cfg!(target_os = "linux") {
        "rdev_x11"
    } else {
        "rdev"
    }
}

fn linux_window_manager_hint() -> Option<&'static str> {
    if std::env::var("HYPRLAND_INSTANCE_SIGNATURE").is_ok() {
        Some("hyprland")
    } else if std::env::var("SWAYSOCK").is_ok() {
        Some("sway")
    } else if std::env::var("KDE_FULL_SESSION").is_ok() {
        Some("kde")
    } else if std::env::var("GNOME_DESKTOP_SESSION_ID").is_ok() {
        Some("gnome")
    } else {
        None
    }
}

#[tauri::command]
pub async fn configure_portal_hotkeys(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let hotkeys = state.hotkeys.lock().await.clone();
        return crate::engine::wayland_portal::configure_shortcuts(&hotkeys).await;
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = state;
        Ok(())
    }
}

#[tauri::command]
pub fn suspend_hotkeys(state: State<'_, Arc<AppState>>, app: AppHandle) -> Result<(), String> {
    state.hotkeys_suspended.store(true, Ordering::SeqCst);

    if let Ok(mut press_state) = state.toggle_hotkey_press_state.lock() {
        *press_state = None;
    }

    crate::unregister_all_hotkeys(&app)?;

    Ok(())
}

#[tauri::command]
pub async fn resume_hotkeys(state: State<'_, Arc<AppState>>, app: AppHandle) -> Result<(), String> {
    if !crate::global_hotkeys_supported() {
        state.hotkeys_suspended.store(true, Ordering::SeqCst);
        let _ = app.global_shortcut().unregister_all();
        return Err("Global hotkeys are not supported on Wayland sessions.".to_string());
    }

    state.hotkeys_suspended.store(false, Ordering::SeqCst);
    let hotkeys = state.hotkeys.lock().await.clone();

    if let Err(error) = crate::register_runtime_hotkeys(&app, &hotkeys) {
        state.hotkeys_suspended.store(true, Ordering::SeqCst);
        return Err(error);
    }

    Ok(())
}

#[tauri::command]
pub async fn set_hotkey(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    action: String,
    shortcut: String,
) -> Result<RuntimeHotkeys, String> {
    if !crate::global_hotkeys_supported() {
        return Err("Global hotkeys are not supported on Wayland sessions.".to_string());
    }

    let normalized_action = action.trim().to_lowercase();
    let parsed_shortcut =
        Shortcut::from_str(shortcut.trim()).map_err(|e| format!("Invalid shortcut: {e}"))?;
    let canonical_shortcut = parsed_shortcut.to_string();

    let previous_hotkeys;
    let next_hotkeys;
    {
        let mut hotkeys = state.hotkeys.lock().await;
        previous_hotkeys = hotkeys.clone();
        let snapshot = hotkeys.clone();

        for (existing_action, existing_shortcut) in hotkey_entries(&snapshot) {
            if existing_action == normalized_action {
                continue;
            }

            let conflicts = Shortcut::from_str(existing_shortcut)
                .map(|existing| existing == parsed_shortcut)
                .unwrap_or_else(|_| existing_shortcut.eq_ignore_ascii_case(&canonical_shortcut));

            if conflicts {
                return Err(format!(
                    "Shortcut `{}` is already used by {}",
                    canonical_shortcut,
                    hotkey_action_title(existing_action)
                ));
            }
        }

        let target = hotkey_field_mut(&mut hotkeys, normalized_action.as_str())
            .ok_or_else(|| format!("Unknown hotkey action `{}`", normalized_action))?;
        *target = canonical_shortcut;
        next_hotkeys = hotkeys.clone();
    }

    let register_result = if state.hotkeys_suspended.load(Ordering::SeqCst) {
        crate::unregister_all_hotkeys(&app)
    } else {
        crate::register_runtime_hotkeys(&app, &next_hotkeys)
    };

    if let Err(register_error) = register_result {
        let mut hotkeys = state.hotkeys.lock().await;
        *hotkeys = previous_hotkeys.clone();
        if state.hotkeys_suspended.load(Ordering::SeqCst) {
            let _ = crate::unregister_all_hotkeys(&app);
        } else {
            let _ = crate::register_runtime_hotkeys(&app, &previous_hotkeys);
        }
        return Err(register_error);
    }

    let mut config = crate::engine::config_store::load_config_or_default().await;
    config.hotkeys.toggle_start_stop = next_hotkeys.toggle_start_stop.clone();
    config.hotkeys.pick_position = next_hotkeys.pick_position.clone();
    config.hotkeys.toggle_macro_recording = next_hotkeys.toggle_macro_recording.clone();
    config.hotkeys.panic_stop = next_hotkeys.panic_stop.clone();
    crate::engine::config_store::save_config(&config).await?;

    let _ = app.emit(
        "hotkeys-updated",
        serde_json::json!({
            "hotkeys": next_hotkeys.clone()
        }),
    );

    Ok(next_hotkeys)
}

#[tauri::command]
pub fn check_hyprland() -> bool {
    #[cfg(target_os = "linux")]
    {
        crate::engine::hyprland::is_hyprland()
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}
