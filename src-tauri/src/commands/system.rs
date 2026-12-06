use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State, Window};

use crate::engine::macro_engine::types::MacroPlayerState;
use crate::engine::state::AppState;

#[tauri::command]
pub fn set_active_app_mode(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    mode: String,
) -> Result<(), String> {
    match mode.as_str() {
        "mouse" | "keyboard" | "macro" => {
            let mut active_mode = state
                .active_mode
                .lock()
                .map_err(|_| "Failed to lock active mode.".to_string())?;
            *active_mode = mode;
            crate::refresh_tray_menu(&app);
            Ok(())
        }
        _ => Err("Unknown app mode.".to_string()),
    }
}

#[tauri::command]
pub async fn get_runtime_status(
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    let mouse_running = state.is_running.load(Ordering::SeqCst);
    let keyboard_running = state.kb_is_running.load(Ordering::SeqCst);
    let macro_player_state = state.macro_engine.player_state.lock().await.clone();
    let macro_state = match macro_player_state {
        MacroPlayerState::Stopped => "stopped",
        MacroPlayerState::Playing => "playing",
        MacroPlayerState::Recording => "recording",
    };
    let macro_running = macro_state == "playing";
    let running_mode = if mouse_running {
        Some("mouse")
    } else if keyboard_running {
        Some("keyboard")
    } else if macro_running {
        Some("macro")
    } else {
        None
    };

    Ok(serde_json::json!({
        "mouse_running": mouse_running,
        "keyboard_running": keyboard_running,
        "macro_state": macro_state,
        "running": mouse_running || keyboard_running || macro_running,
        "running_mode": running_mode,
    }))
}

#[tauri::command]
pub fn set_minimize_to_tray(state: State<'_, Arc<AppState>>, enabled: bool) {
    state.minimize_to_tray.store(enabled, Ordering::SeqCst);
}

#[tauri::command]
pub fn minimize_main_window(state: State<'_, Arc<AppState>>, app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found.".to_string())?;

    if state.minimize_to_tray.load(Ordering::SeqCst) {
        window
            .hide()
            .map_err(|e| format!("Failed to hide window: {e}"))
    } else {
        window
            .minimize()
            .map_err(|e| format!("Failed to minimize window: {e}"))
    }
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) -> Result<(), String> {
    crate::reveal_main_window(&app)
}

#[tauri::command]
pub fn quit_app(state: State<'_, Arc<AppState>>, app: AppHandle) {
    state.is_quitting.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
pub fn set_start_on_system_startup(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    enabled: bool,
) -> Result<(), String> {
    if enabled && !crate::system_startup_supported() {
        return Err("Start on system startup is not supported on this desktop.".to_string());
    }

    sync_system_startup(&app, state.inner(), enabled)
}

#[tauri::command]
pub fn get_start_on_system_startup(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<bool, String> {
    let enabled = get_system_startup_impl(&app)?;
    *state
        .startup_enabled
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(enabled);
    Ok(enabled)
}

pub(super) fn sync_system_startup(
    app: &AppHandle,
    state: &Arc<AppState>,
    enabled: bool,
) -> Result<(), String> {
    let mut cached = state
        .startup_enabled
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if *cached == Some(enabled) {
        return Ok(());
    }

    set_system_startup_impl(app, enabled)?;
    *cached = Some(enabled);
    Ok(())
}

#[cfg(target_os = "windows")]
fn startup_command(app: &AppHandle) -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("Failed to resolve app path: {e}"))?;
    let exe = exe
        .to_str()
        .ok_or_else(|| "App path contains invalid unicode.".to_string())?;
    let _ = app;
    Ok(format!("\"{exe}\""))
}

#[cfg(target_os = "windows")]
fn set_system_startup_impl(app: &AppHandle, enabled: bool) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (run_key, _) = hkcu
        .create_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
        .map_err(|e| format!("Failed to open startup registry key: {e}"))?;

    if enabled {
        run_key
            .set_value("FluAutoClicker", &startup_command(app)?)
            .map_err(|e| format!("Failed to enable startup launch: {e}"))?;
    } else {
        match run_key.delete_value("FluAutoClicker") {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("Failed to disable startup launch: {error}")),
        }
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn set_system_startup_impl(_app: &AppHandle, _enabled: bool) -> Result<(), String> {
    if _enabled {
        Err("Start on system startup is only implemented on Windows.".to_string())
    } else {
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn get_system_startup_impl(app: &AppHandle) -> Result<bool, String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let run_key = hkcu
        .open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
        .map_err(|e| format!("Failed to open startup registry key: {e}"))?;
    let expected = startup_command(app)?;
    let actual: Result<String, _> = run_key.get_value("FluAutoClicker");

    Ok(actual
        .map(|value| value.eq_ignore_ascii_case(&expected))
        .unwrap_or(false))
}

#[cfg(not(target_os = "windows"))]
fn get_system_startup_impl(_app: &AppHandle) -> Result<bool, String> {
    Ok(false)
}

#[tauri::command]
pub fn check_uinput_permissions() -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        match std::fs::OpenOptions::new().write(true).open("/dev/uinput") {
            Ok(_) => Ok(true),
            Err(e) => {
                if e.kind() == std::io::ErrorKind::PermissionDenied {
                    Ok(false)
                } else if e.kind() == std::io::ErrorKind::NotFound {
                    Err("/dev/uinput is missing. Load the uinput kernel module or install a package that enables it.".to_string())
                } else {
                    Err(format!("Cannot access /dev/uinput: {}", e))
                }
            }
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(true)
    }
}

#[tauri::command]
pub async fn request_uinput_permissions(_app: tauri::AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        use std::process::Command;

        let output = Command::new("pkexec")
            .arg("sh")
            .arg("-c")
            .arg("modprobe uinput 2>/dev/null || true; chmod 666 /dev/uinput")
            .output();

        match output {
            Ok(result) => {
                if result.status.success() {
                    Ok(true)
                } else {
                    let stderr = String::from_utf8_lossy(&result.stderr);
                    Err(format!("pkexec failed: {}", stderr))
                }
            }
            Err(e) => Err(format!("pkexec not available: {}", e)),
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(true)
    }
}

#[tauri::command]
pub async fn install_uinput_udev_rule() -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        use std::process::Command;

        let username = std::env::var("USER")
            .or_else(|_| std::env::var("LOGNAME"))
            .map_err(|_| "Could not detect the current Linux user.".to_string())?;

        if username.trim().is_empty()
            || !username
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
        {
            return Err("Could not safely use the current Linux user name.".to_string());
        }

        let script = r#"set -eu
groupadd -f uinput
usermod -aG uinput "$1"
printf '%s\n' 'KERNEL=="uinput", MODE="0660", GROUP="uinput", OPTIONS+="static_node=uinput"' > /etc/udev/rules.d/99-fluautoclicker-uinput.rules
modprobe uinput 2>/dev/null || true
udevadm control --reload-rules
udevadm trigger --subsystem-match=misc --sysname-match=uinput 2>/dev/null || udevadm trigger
chgrp uinput /dev/uinput 2>/dev/null || true
chmod 660 /dev/uinput 2>/dev/null || true
"#;

        let output = Command::new("pkexec")
            .arg("sh")
            .arg("-c")
            .arg(script)
            .arg("fluautoclicker-uinput-setup")
            .arg(username)
            .output();

        match output {
            Ok(result) => {
                if result.status.success() {
                    Ok(true)
                } else {
                    let stderr = String::from_utf8_lossy(&result.stderr);
                    Err(format!("uinput setup failed: {}", stderr.trim()))
                }
            }
            Err(e) => Err(format!("pkexec not available: {}", e)),
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(true)
    }
}

#[tauri::command]
pub fn set_window_acrylic(
    window: Window,
    enabled: bool,
    focused: Option<bool>,
    state: State<'_, Arc<AppState>>,
) -> bool {
    state.acrylic_enabled.store(enabled, Ordering::SeqCst);

    if enabled {
        crate::apply_window_acrylic(&window, focused)
    } else {
        crate::clear_window_acrylic(&window)
    }
}

#[tauri::command]
pub fn get_system_accent_color() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let dwm = hkcu
            .open_subkey("Software\\Microsoft\\Windows\\DWM")
            .map_err(|e| format!("Failed to read Windows DWM accent key: {e}"))?;

        let accent: u32 = dwm
            .get_value("AccentColor")
            .or_else(|_| dwm.get_value("ColorizationColor"))
            .map_err(|e| format!("Failed to read Windows accent color: {e}"))?;

        let red = accent & 0xFF;
        let green = (accent >> 8) & 0xFF;
        let blue = (accent >> 16) & 0xFF;

        Ok(format!("#{red:02X}{green:02X}{blue:02X}"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("System accent color is only available on Windows.".to_string())
    }
}
