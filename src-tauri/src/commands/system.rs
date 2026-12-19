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
        MacroPlayerState::Paused => "paused",
        MacroPlayerState::Recording => "recording",
    };
    let macro_running = matches!(macro_state, "playing" | "paused");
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

#[cfg(all(not(target_os = "windows"), not(target_os = "linux")))]
fn set_system_startup_impl(_app: &AppHandle, _enabled: bool) -> Result<(), String> {
    if _enabled {
        Err("Start on system startup is not supported on this platform.".to_string())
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

#[cfg(target_os = "linux")]
const LINUX_STARTUP_APP_NAME: &str = "fluautoclicker";

#[cfg(target_os = "linux")]
pub(crate) fn linux_system_startup_supported() -> bool {
    if crate::engine::hyprland::is_hyprland() {
        return totray_available();
    }
    is_xdg_autostart_desktop()
}

#[cfg(target_os = "linux")]
fn totray_available() -> bool {
    std::process::Command::new("totray")
        .arg("-V")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

#[cfg(any(target_os = "linux", test))]
fn is_xdg_autostart_desktop_name(desktop: &str) -> bool {
    const SUPPORTED_DESKTOPS: [&str; 17] = [
        "gnome",
        "ubuntu",
        "pop",
        "kde",
        "plasma",
        "xfce",
        "cinnamon",
        "x-cinnamon",
        "mate",
        "lxqt",
        "lxde",
        "budgie",
        "pantheon",
        "deepin",
        "cosmic",
        "enlightenment",
        "unity",
    ];
    desktop
        .split(':')
        .map(|part| part.trim().to_ascii_lowercase())
        .any(|token| {
            SUPPORTED_DESKTOPS
                .iter()
                .any(|supported| token == *supported || token.contains(supported))
        })
}

#[cfg(target_os = "linux")]
fn is_xdg_autostart_desktop() -> bool {
    let desktop = std::env::var("XDG_CURRENT_DESKTOP")
        .ok()
        .filter(|val| !val.trim().is_empty())
        .or_else(|| std::env::var("DESKTOP_SESSION").ok())
        .unwrap_or_default();
    is_xdg_autostart_desktop_name(&desktop)
}

#[cfg(target_os = "linux")]
fn linux_autostart_desktop_path() -> Option<std::path::PathBuf> {
    config_home().map(|dir| dir.join("autostart").join("fluautoclicker.desktop"))
}

#[cfg(target_os = "linux")]
fn totray_config_path() -> Option<std::path::PathBuf> {
    config_home().map(|dir| dir.join("totray").join("config.json"))
}

#[cfg(any(target_os = "linux", test))]
fn totray_has_app(json_str: &str) -> bool {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(json_str) else {
        return false;
    };
    let apps = if let Some(arr) = value.as_array() {
        arr
    } else if let Some(arr) = value.get("apps").and_then(|v| v.as_array()) {
        arr
    } else {
        return false;
    };

    apps.iter().any(|item| {
        item.get("name")
            .and_then(|n| n.as_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("fluautoclicker"))
    })
}

#[cfg(any(target_os = "linux", test))]
fn remove_totray_app_from_config(json_str: &str) -> Result<Option<String>, String> {
    let mut value: serde_json::Value =
        serde_json::from_str(json_str).map_err(|e| format!("Invalid totray config JSON: {e}"))?;
    let Some(apps) = value.get_mut("apps").and_then(|v| v.as_array_mut()) else {
        return Ok(None);
    };
    let before = apps.len();
    apps.retain(|item| {
        !item
            .get("name")
            .and_then(|n| n.as_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("fluautoclicker"))
    });
    if apps.len() == before {
        return Ok(None);
    }
    let serialized = serde_json::to_string_pretty(&value)
        .map_err(|e| format!("Failed to serialize totray config: {e}"))?;
    Ok(Some(format!("{serialized}\n")))
}

#[cfg(any(target_os = "linux", test))]
fn build_xdg_autostart_desktop_entry(exe_path: &str) -> String {
    let escaped_exec = if exe_path.contains(' ') {
        format!("\"{}\"", exe_path.replace('"', "\\\""))
    } else {
        exe_path.to_string()
    };
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=FluAutoClicker\n\
         Comment=Auto-clicker, keyboard automation, and macro recorder\n\
         Exec={escaped_exec}\n\
         Icon=fluautoclicker\n\
         Terminal=false\n\
         Categories=Utility;\n\
         X-GNOME-Autostart-enabled=true\n"
    )
}

#[cfg(any(target_os = "linux", test))]
fn is_xdg_desktop_entry_enabled(content: &str) -> bool {
    let mut hidden = false;
    let mut gnome_enabled = true;
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.eq_ignore_ascii_case("Hidden=true") {
            hidden = true;
        }
        if line.eq_ignore_ascii_case("X-GNOME-Autostart-enabled=false") {
            gnome_enabled = false;
        }
    }
    !hidden && gnome_enabled
}

#[cfg(target_os = "linux")]
fn set_system_startup_impl(_app: &AppHandle, enabled: bool) -> Result<(), String> {
    if crate::engine::hyprland::is_hyprland() {
        if !totray_available() {
            if enabled {
                return Err(
                    "totray was not found. Install totray to enable Hyprland startup.".to_string(),
                );
            }
            return Ok(());
        }

        if enabled {
            if get_system_startup_impl(_app)? {
                return Ok(());
            }
            let exe =
                std::env::current_exe().map_err(|e| format!("Failed to resolve app path: {e}"))?;
            let exe_str = exe
                .to_str()
                .ok_or_else(|| "App path contains invalid unicode.".to_string())?;
            let output = std::process::Command::new("totray")
                .args([
                    "--add",
                    "--name",
                    LINUX_STARTUP_APP_NAME,
                    "--exec",
                    exe_str,
                    "--action",
                    "launch",
                ])
                .output()
                .map_err(|e| format!("Failed to run totray: {e}"))?;
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(format!("totray failed: {}", stderr.trim()));
            }
            return Ok(());
        }

        let Some(cfg_path) = totray_config_path() else {
            return Ok(());
        };
        if !cfg_path.exists() {
            return Ok(());
        }
        let content = std::fs::read_to_string(&cfg_path)
            .map_err(|e| format!("Failed to read totray config: {e}"))?;
        if let Some(updated) = remove_totray_app_from_config(&content)? {
            std::fs::write(&cfg_path, updated)
                .map_err(|e| format!("Failed to update totray config: {e}"))?;
        }
        return Ok(());
    }

    if !is_xdg_autostart_desktop() {
        if enabled {
            return Err("Start on system startup is not supported on this desktop.".to_string());
        }
        return Ok(());
    }

    let desktop_path = linux_autostart_desktop_path()
        .ok_or_else(|| "Could not determine autostart directory.".to_string())?;

    if enabled {
        if let Some(parent) = desktop_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create autostart directory: {e}"))?;
        }
        let exe =
            std::env::current_exe().map_err(|e| format!("Failed to resolve app path: {e}"))?;
        let exe_str = exe
            .to_str()
            .ok_or_else(|| "App path contains invalid unicode.".to_string())?;
        let entry = build_xdg_autostart_desktop_entry(exe_str);
        std::fs::write(&desktop_path, entry)
            .map_err(|e| format!("Failed to write autostart entry: {e}"))?;
    } else {
        match std::fs::remove_file(&desktop_path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("Failed to remove autostart entry: {error}")),
        }
    }

    Ok(())
}

#[cfg(target_os = "linux")]
fn get_system_startup_impl(_app: &AppHandle) -> Result<bool, String> {
    if crate::engine::hyprland::is_hyprland() {
        if !totray_available() {
            return Ok(false);
        }
        if let Ok(output) = std::process::Command::new("totray")
            .arg("--config-json")
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                return Ok(totray_has_app(&text));
            }
        }
        if let Some(cfg_path) = totray_config_path() {
            if let Ok(content) = std::fs::read_to_string(cfg_path) {
                return Ok(totray_has_app(&content));
            }
        }
        return Ok(false);
    }

    if !is_xdg_autostart_desktop() {
        return Ok(false);
    }

    let Some(desktop_path) = linux_autostart_desktop_path() else {
        return Ok(false);
    };
    let Ok(content) = std::fs::read_to_string(desktop_path) else {
        return Ok(false);
    };
    Ok(is_xdg_desktop_entry_enabled(&content))
}

#[cfg(all(not(target_os = "windows"), not(target_os = "linux")))]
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
pub fn set_window_opacity(window: Window, opacity: u8) -> bool {
    crate::apply_window_opacity(&window, opacity)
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

    #[cfg(target_os = "linux")]
    {
        detect_linux_accent_color()
            .ok_or_else(|| "Could not detect a system accent color on this desktop.".to_string())
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "linux")))]
    {
        Err("System accent color is not supported on this platform.".to_string())
    }
}

#[cfg(target_os = "linux")]
fn detect_linux_accent_color() -> Option<String> {
    let prefer_dark = linux_prefers_dark();

    for path in gtk_css_candidates() {
        if let Ok(content) = std::fs::read_to_string(&path) {
            if let Some(hex) = parse_gtk_css_accent_color(&content, prefer_dark) {
                return Some(hex);
            }
        }
    }

    if let Some(kde_path) = config_home().map(|dir| dir.join("kdeglobals")) {
        if let Ok(content) = std::fs::read_to_string(&kde_path) {
            if let Some(hex) = parse_kdeglobals_accent_color(&content) {
                return Some(hex);
            }
        }
    }

    if let Some(hex) = query_portal_accent_color() {
        return Some(hex);
    }

    query_gsettings_accent_color()
}

#[cfg(target_os = "linux")]
fn config_home() -> Option<std::path::PathBuf> {
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        let trimmed = xdg.trim();
        if !trimmed.is_empty() {
            return Some(std::path::PathBuf::from(trimmed));
        }
    }
    std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".config"))
}

#[cfg(target_os = "linux")]
fn gtk_css_candidates() -> Vec<std::path::PathBuf> {
    let Some(cfg) = config_home() else {
        return Vec::new();
    };
    vec![
        cfg.join("gtk-4.0").join("gtk.css"),
        cfg.join("gtk-3.0").join("gtk.css"),
    ]
}

#[cfg(target_os = "linux")]
fn linux_prefers_dark() -> bool {
    if let Ok(output) = std::process::Command::new("gsettings")
        .args(["get", "org.gnome.desktop.interface", "color-scheme"])
        .output()
    {
        if output.status.success() {
            let value = String::from_utf8_lossy(&output.stdout).to_lowercase();
            if value.contains("prefer-light") || value.contains("default") {
                return false;
            }
            if value.contains("prefer-dark") {
                return true;
            }
        }
    }
    true
}

#[cfg(any(target_os = "linux", test))]
fn parse_gtk_css_accent_color(css: &str, prefer_dark: bool) -> Option<String> {
    let target_media = if prefer_dark {
        "prefers-color-scheme: dark"
    } else {
        "prefers-color-scheme: light"
    };
    let other_media = if prefer_dark {
        "prefers-color-scheme: light"
    } else {
        "prefers-color-scheme: dark"
    };

    let mut media_depth: i32 = 0;
    let mut in_target_media = false;
    let mut in_other_media = false;
    let mut target_matches: Vec<(&str, String)> = Vec::new();
    let mut global_matches: Vec<(&str, String)> = Vec::new();

    for raw_line in css.lines() {
        let line = raw_line.trim();
        let lower = line.to_ascii_lowercase();

        if lower.starts_with("@media") {
            if lower.contains(target_media)
                || lower.contains(target_media.replace(' ', "").as_str())
            {
                in_target_media = true;
                in_other_media = false;
                media_depth = 0;
            } else if lower.contains(other_media)
                || lower.contains(other_media.replace(' ', "").as_str())
            {
                in_other_media = true;
                in_target_media = false;
                media_depth = 0;
            }
        }

        if (in_target_media || in_other_media) && !line.is_empty() {
            for ch in line.chars() {
                if ch == '{' {
                    media_depth += 1;
                } else if ch == '}' {
                    media_depth -= 1;
                    if media_depth <= 0 {
                        in_target_media = false;
                        in_other_media = false;
                        media_depth = 0;
                    }
                }
            }
        }

        if let Some((name, hex)) = parse_define_color_line(line) {
            if in_target_media {
                target_matches.push((name, hex));
            } else if !in_other_media {
                global_matches.push((name, hex));
            }
        }
    }

    for key in ["accent_color", "accent_bg_color", "theme_selected_bg_color"] {
        if let Some((_, hex)) = target_matches.iter().find(|(name, _)| *name == key) {
            return Some(hex.clone());
        }
    }
    for key in ["accent_color", "accent_bg_color", "theme_selected_bg_color"] {
        if let Some((_, hex)) = global_matches.iter().find(|(name, _)| *name == key) {
            return Some(hex.clone());
        }
    }

    None
}

#[cfg(any(target_os = "linux", test))]
fn parse_define_color_line(line: &str) -> Option<(&str, String)> {
    let rest = line.strip_prefix("@define-color")?.trim();
    let mut parts = rest.splitn(2, char::is_whitespace);
    let name = parts.next()?.trim();
    let value = parts.next()?.trim().trim_end_matches(';').trim();
    let hex = parse_css_color_to_hex(value)?;
    Some((name, hex))
}

#[cfg(any(target_os = "linux", test))]
fn parse_css_color_to_hex(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if let Some(hex_body) = trimmed.strip_prefix('#') {
        if hex_body.len() == 6 && hex_body.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(format!("#{}", hex_body.to_ascii_lowercase()));
        }
        if hex_body.len() == 3 && hex_body.chars().all(|c| c.is_ascii_hexdigit()) {
            let mut expanded = String::from("#");
            for c in hex_body.chars() {
                expanded.push(c.to_ascii_lowercase());
                expanded.push(c.to_ascii_lowercase());
            }
            return Some(expanded);
        }
        return None;
    }

    let inner = trimmed
        .strip_prefix("rgb(")
        .or_else(|| trimmed.strip_prefix("rgba("))?
        .strip_suffix(')')?;
    let mut nums = inner.split(',').map(|part| part.trim().parse::<f64>().ok());
    let r = nums.next()??.round().clamp(0.0, 255.0) as u8;
    let g = nums.next()??.round().clamp(0.0, 255.0) as u8;
    let b = nums.next()??.round().clamp(0.0, 255.0) as u8;
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}

#[cfg(any(target_os = "linux", test))]
fn parse_kdeglobals_accent_color(content: &str) -> Option<String> {
    let mut section = String::new();
    let mut selection_bg = None;
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            section = line.to_string();
            continue;
        }
        if let Some((key, val)) = line.split_once('=') {
            let key = key.trim();
            let val = val.trim();
            if section == "[General]" && key == "AccentColor" {
                if let Some(hex) = parse_rgb_triplet_to_hex(val) {
                    return Some(hex);
                }
            }
            if section == "[Colors:Selection]"
                && key == "BackgroundNormal"
                && selection_bg.is_none()
            {
                selection_bg = parse_rgb_triplet_to_hex(val);
            }
        }
    }
    selection_bg
}

#[cfg(any(target_os = "linux", test))]
fn parse_rgb_triplet_to_hex(value: &str) -> Option<String> {
    let parts: Vec<u8> = value
        .split(',')
        .take(3)
        .filter_map(|p| p.trim().parse::<u8>().ok())
        .collect();
    if parts.len() == 3 {
        Some(format!("#{:02x}{:02x}{:02x}", parts[0], parts[1], parts[2]))
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
fn query_portal_accent_color() -> Option<String> {
    let output = std::process::Command::new("gdbus")
        .args([
            "call",
            "--session",
            "--dest",
            "org.freedesktop.portal.Desktop",
            "--object-path",
            "/org/freedesktop/portal/desktop",
            "--method",
            "org.freedesktop.portal.Settings.Read",
            "org.freedesktop.appearance",
            "accent-color",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let start = text.rfind('(')?;
    let end = text[start..].find(')')? + start;
    let floats: Vec<f64> = text[start + 1..end]
        .split(',')
        .filter_map(|part| part.trim().parse::<f64>().ok())
        .collect();
    if floats.len() == 3 && floats.iter().all(|v| (0.0..=1.0).contains(v)) {
        let r = (floats[0] * 255.0).round().clamp(0.0, 255.0) as u8;
        let g = (floats[1] * 255.0).round().clamp(0.0, 255.0) as u8;
        let b = (floats[2] * 255.0).round().clamp(0.0, 255.0) as u8;
        return Some(format!("#{r:02x}{g:02x}{b:02x}"));
    }
    None
}

#[cfg(target_os = "linux")]
fn query_gsettings_accent_color() -> Option<String> {
    let output = std::process::Command::new("gsettings")
        .args(["get", "org.gnome.desktop.interface", "accent-color"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let raw = String::from_utf8_lossy(&output.stdout)
        .trim()
        .trim_matches('\'')
        .to_ascii_lowercase();
    let hex = match raw.as_str() {
        "blue" => "#3584e4",
        "teal" => "#2190a4",
        "green" => "#3a944a",
        "yellow" => "#c88800",
        "orange" => "#ed5b00",
        "red" => "#e62d42",
        "pink" => "#d56199",
        "purple" => "#9141ac",
        "slate" => "#6f8396",
        _ => return None,
    };
    Some(hex.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_matugen_dark_and_light_gtk_accent_color() {
        let css = r#"
@media (prefers-color-scheme: light) {
    @define-color accent_color #66558e;
    @define-color accent_bg_color #66558e;
}
@media (prefers-color-scheme: dark) {
    @define-color accent_color #d0bcfe;
    @define-color accent_bg_color #d0bcfe;
}
"#;
        assert_eq!(
            parse_gtk_css_accent_color(css, true).as_deref(),
            Some("#d0bcfe")
        );
        assert_eq!(
            parse_gtk_css_accent_color(css, false).as_deref(),
            Some("#66558e")
        );
    }

    #[test]
    fn parses_global_gtk_rgb_accent_color() {
        let css = "@define-color theme_selected_bg_color rgb(119, 182, 221);";
        assert_eq!(
            parse_gtk_css_accent_color(css, true).as_deref(),
            Some("#77b6dd")
        );
    }

    #[test]
    fn parses_kdeglobals_accent_color() {
        let cfg = "[General]\nAccentColor=208,188,254\n";
        assert_eq!(
            parse_kdeglobals_accent_color(cfg).as_deref(),
            Some("#d0bcfe")
        );
    }

    #[test]
    fn detects_xdg_autostart_desktops() {
        assert!(is_xdg_autostart_desktop_name("ubuntu:GNOME"));
        assert!(is_xdg_autostart_desktop_name("KDE"));
        assert!(is_xdg_autostart_desktop_name("XFCE"));
        assert!(!is_xdg_autostart_desktop_name("sway"));
        assert!(!is_xdg_autostart_desktop_name("Hyprland"));
    }

    #[test]
    fn checks_and_removes_totray_app_rule() {
        let raw = r#"{
  "apps": [
    { "name": "vesktop", "exec": "vesktop", "action": "LaunchOnly" },
    { "name": "fluautoclicker", "exec": "/usr/bin/fluautoclicker", "action": "LaunchOnly" }
  ]
}"#;
        assert!(totray_has_app(raw));
        let updated = remove_totray_app_from_config(raw)
            .expect("valid json")
            .expect("should remove app");
        assert!(!totray_has_app(&updated));
        assert!(updated.contains("vesktop"));
    }

    #[test]
    fn xdg_desktop_entry_respects_hidden_flag() {
        let entry = build_xdg_autostart_desktop_entry("/opt/Flu Auto/fluautoclicker");
        assert!(entry.contains("Exec=\"/opt/Flu Auto/fluautoclicker\""));
        assert!(is_xdg_desktop_entry_enabled(&entry));
        assert!(!is_xdg_desktop_entry_enabled(&format!(
            "{entry}Hidden=true\n"
        )));
    }
}

#[tauri::command]
pub async fn panic_stop(app: AppHandle, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    crate::execute_panic_stop(&app, &state).await;
    Ok(())
}
