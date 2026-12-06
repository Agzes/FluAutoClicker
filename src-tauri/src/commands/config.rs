use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

use super::system::sync_system_startup;
use crate::engine::state::AppState;

fn fonts_dir() -> std::path::PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("FluAutoClicker")
        .join("fonts")
}

fn legacy_fonts_dir() -> std::path::PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("fluautoclicker")
        .join("fonts")
}

const MAX_FONT_FILE_SIZE_BYTES: u64 = 32 * 1024 * 1024;
const ALLOWED_FONT_EXTENSIONS: [&str; 4] = ["ttf", "otf", "woff", "woff2"];

fn font_extension(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default()
}

fn validate_font_file_name(name: &str) -> Result<String, String> {
    let name = name.trim();

    if name.is_empty() {
        return Err("Font file name is empty".to_string());
    }
    if name.len() > 255 {
        return Err("Font file name is too long".to_string());
    }
    if name.starts_with('.') {
        return Err("Font file name must not start with a dot".to_string());
    }
    if name
        .chars()
        .any(|c| matches!(c, '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*'))
        || name.contains("..")
    {
        return Err("Font file name contains forbidden characters".to_string());
    }
    if name.chars().any(char::is_control) {
        return Err("Font file name contains control characters".to_string());
    }

    let ext = font_extension(name);
    if !ALLOWED_FONT_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Unsupported font format (expected .ttf, .otf, .woff or .woff2)".to_string());
    }

    Ok(name.to_string())
}

fn font_signature_matches(extension: &str, bytes: &[u8]) -> bool {
    match extension {
        "ttf" => {
            bytes.starts_with(&[0x00, 0x01, 0x00, 0x00])
                || bytes.starts_with(b"true")
                || bytes.starts_with(b"ttcf")
        }
        "otf" => {
            bytes.starts_with(b"OTTO")
                || bytes.starts_with(&[0x00, 0x01, 0x00, 0x00])
                || bytes.starts_with(b"true")
                || bytes.starts_with(b"ttcf")
        }
        "woff" => bytes.starts_with(b"wOFF"),
        "woff2" => bytes.starts_with(b"wOF2"),
        _ => false,
    }
}

fn validate_font_bytes(name: &str, bytes: &[u8]) -> Result<(), String> {
    if bytes.len() as u64 > MAX_FONT_FILE_SIZE_BYTES {
        return Err(format!(
            "Font file is too large (limit is {} MB)",
            MAX_FONT_FILE_SIZE_BYTES / (1024 * 1024)
        ));
    }
    if !font_signature_matches(&font_extension(name), bytes) {
        return Err("File content does not look like a font".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn save_font_file(name: String, data: String) -> Result<String, String> {
    let name = validate_font_file_name(&name)?;

    if data.len() as u64 > MAX_FONT_FILE_SIZE_BYTES / 3 * 4 + 4 {
        return Err(format!(
            "Font file is too large (limit is {} MB)",
            MAX_FONT_FILE_SIZE_BYTES / (1024 * 1024)
        ));
    }

    let dir = fonts_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Failed to create fonts dir: {e}"))?;

    let bytes = BASE64
        .decode(&data)
        .map_err(|e| format!("Invalid base64: {e}"))?;
    validate_font_bytes(&name, &bytes)?;

    let path = dir.join(&name);
    tokio::fs::write(&path, &bytes)
        .await
        .map_err(|e| format!("Failed to write font: {e}"))?;

    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn load_font_file(name: String) -> Result<String, String> {
    let name = validate_font_file_name(&name)?;
    let primary = fonts_dir().join(&name);
    let path = if tokio::fs::try_exists(&primary).await.unwrap_or(false) {
        primary
    } else {
        legacy_fonts_dir().join(&name)
    };
    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|e| format!("Failed to read font: {e}"))?;
    if bytes.len() as u64 > MAX_FONT_FILE_SIZE_BYTES {
        return Err(format!(
            "Font file is too large (limit is {} MB)",
            MAX_FONT_FILE_SIZE_BYTES / (1024 * 1024)
        ));
    }
    Ok(BASE64.encode(&bytes))
}

#[tauri::command]
pub async fn import_font_file(source: String) -> Result<(String, String), String> {
    let src = std::path::PathBuf::from(&source);
    let file_name = src
        .file_name()
        .ok_or_else(|| "Invalid file path".to_string())?
        .to_string_lossy()
        .to_string();
    let file_name = validate_font_file_name(&file_name)?;

    let metadata = tokio::fs::metadata(&src)
        .await
        .map_err(|e| format!("Failed to read font metadata: {e}"))?;
    if !metadata.is_file() {
        return Err("Selected path is not a file".to_string());
    }
    if metadata.len() > MAX_FONT_FILE_SIZE_BYTES {
        return Err(format!(
            "Font file is too large (limit is {} MB)",
            MAX_FONT_FILE_SIZE_BYTES / (1024 * 1024)
        ));
    }

    let bytes = tokio::fs::read(&src)
        .await
        .map_err(|e| format!("Failed to read font: {e}"))?;
    validate_font_bytes(&file_name, &bytes)?;

    let dir = fonts_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Failed to create fonts dir: {e}"))?;

    let dest = dir.join(&file_name);
    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| format!("Failed to copy font: {e}"))?;
    let b64 = BASE64.encode(&bytes);

    Ok((file_name, b64))
}

#[tauri::command]
pub async fn load_app_config() -> Result<crate::engine::config_store::AppConfigFile, String> {
    crate::engine::config_store::load_config().await
}

#[tauri::command]
pub async fn save_app_config(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    mut config: crate::engine::config_store::AppConfigFile,
) -> Result<(), String> {
    if !crate::system_startup_supported() {
        config.general.autostart = false;
    }

    sync_system_startup(&app, state.inner(), config.general.autostart)?;
    state
        .minimize_to_tray
        .store(config.general.minimize_to_tray, Ordering::SeqCst);
    let active_profile = crate::validate_profile_name(&config.active_profile)
        .unwrap_or_else(|_| "default".to_string());
    config.active_profile = active_profile.clone();
    crate::engine::config_store::save_config(&config).await?;
    let existing_icon = crate::engine::config_store::load_profile_file(&active_profile)
        .await
        .ok()
        .and_then(|profile| profile.icon);
    crate::engine::config_store::save_profile(&active_profile, &config, existing_icon.as_deref())
        .await
}

#[tauri::command]
pub async fn get_macro_settings(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::engine::config_store::MacroSettings, String> {
    let actions = state.macro_engine.actions.lock().await.clone();
    let repeat_mode = state.macro_engine.repeat_mode.lock().await.clone();
    let recording_options = state.macro_engine.recording_options.lock().await.clone();
    let (repeat_mode, repeat_count, repeat_duration_ms) =
        crate::engine::config_store::MacroSettings::from_repeat_mode(&repeat_mode);

    Ok(crate::engine::config_store::MacroSettings {
        repeat_mode,
        repeat_count,
        repeat_duration_ms,
        recording_options,
        actions,
    })
}

#[tauri::command]
pub async fn import_app_config(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    mut config: crate::engine::config_store::AppConfigFile,
) -> Result<crate::engine::config_store::AppConfigFile, String> {
    if !crate::system_startup_supported() {
        config.general.autostart = false;
    }

    sync_system_startup(&app, state.inner(), config.general.autostart)?;
    let normalized = config.normalized_for_save();
    crate::persist_and_apply_config(&app, state.inner(), normalized.clone()).await?;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": normalized.active_profile }),
    );
    Ok(normalized)
}

#[tauri::command]
pub async fn save_export_file(path: String, contents: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Export path is empty.".to_string());
    }
    let parsed = std::path::Path::new(trimmed);
    if parsed
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("Export path must not contain parent directory segments.".to_string());
    }
    let ext = parsed
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "json" && ext != "flumacro" {
        return Err("Export file must use a .json or .flumacro extension.".to_string());
    }
    tokio::fs::write(parsed, contents)
        .await
        .map_err(|e| format!("Failed to save export file: {e}"))
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ProfileSummary {
    pub name: String,
    pub icon: Option<String>,
}

#[tauri::command]
pub async fn list_profiles_cmd() -> Result<Vec<String>, String> {
    let config = crate::engine::config_store::load_config_or_default().await;
    crate::engine::config_store::ensure_default_profile(&config).await?;
    let mut profiles = crate::engine::config_store::list_profiles().await?;
    if !profiles.iter().any(|name| name == "default") {
        profiles.push("default".to_string());
        profiles.sort();
    }
    Ok(profiles)
}

#[tauri::command]
pub async fn list_profile_summaries_cmd() -> Result<Vec<ProfileSummary>, String> {
    let profiles = list_profiles_cmd().await?;
    let mut summaries = Vec::with_capacity(profiles.len());
    for name in profiles {
        let icon = crate::engine::config_store::load_profile_file(&name)
            .await
            .ok()
            .and_then(|profile| profile.icon);
        summaries.push(ProfileSummary { name, icon });
    }
    Ok(summaries)
}

#[tauri::command]
pub async fn save_profile_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    name: String,
    icon: Option<String>,
    config: crate::engine::config_store::AppConfigFile,
) -> Result<crate::engine::config_store::AppConfigFile, String> {
    let normalized_name = crate::validate_profile_name(&name)?;
    crate::engine::config_store::ensure_no_profile_collision(
        &normalized_name,
        Some(&normalized_name),
    )
    .await?;
    let mut next_config = config;
    next_config.active_profile = normalized_name.clone();
    crate::engine::config_store::save_profile(&normalized_name, &next_config, icon.as_deref())
        .await?;
    crate::persist_and_apply_config(&app, state.inner(), next_config.clone()).await?;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": normalized_name }),
    );
    crate::refresh_tray_menu(&app);
    Ok(next_config)
}

#[tauri::command]
pub async fn load_profile_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    name: String,
) -> Result<crate::engine::config_store::AppConfigFile, String> {
    let normalized_name = crate::validate_profile_name(&name)?;
    let profile = crate::load_and_activate_profile(&app, state.inner(), &normalized_name).await?;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": normalized_name }),
    );
    crate::refresh_tray_menu(&app);
    Ok(profile)
}

#[tauri::command]
pub async fn export_profile_cmd(
    name: String,
) -> Result<crate::engine::config_store::ProfileFile, String> {
    let normalized_name = crate::validate_profile_name(&name)?;
    if normalized_name == "default" {
        return crate::engine::config_store::load_profile_file("default").await;
    }

    crate::engine::config_store::load_profile_file(&normalized_name).await
}

#[tauri::command]
pub async fn import_profile_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    profile: crate::engine::config_store::ProfileFile,
) -> Result<crate::engine::config_store::AppConfigFile, String> {
    let normalized_name = crate::validate_profile_name(&profile.name)?;
    let mut config = profile.data.normalized_for_save();
    config.active_profile = normalized_name.clone();
    crate::engine::config_store::save_profile(&normalized_name, &config, profile.icon.as_deref())
        .await?;
    crate::persist_and_apply_config(&app, state.inner(), config.clone()).await?;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": normalized_name }),
    );
    Ok(config)
}

#[tauri::command]
pub async fn export_backup_cmd() -> Result<crate::engine::config_store::BackupFile, String> {
    let app_config = crate::engine::config_store::load_config_or_default().await;

    let profile_names = crate::engine::config_store::list_profiles()
        .await
        .unwrap_or_default();

    let mut profiles = Vec::new();
    for name in profile_names {
        if let Ok(profile_file) = crate::engine::config_store::load_profile_file(&name).await {
            profiles.push(profile_file);
        }
    }

    if !profiles.iter().any(|p| p.name == "default") {
        if let Ok(default_profile) = crate::engine::config_store::load_profile_file("default").await
        {
            profiles.push(default_profile);
        } else {
            profiles.push(crate::engine::config_store::ProfileFile::new(
                "default".to_string(),
                crate::engine::config_store::load_profile("default")
                    .await
                    .unwrap_or_else(|_| crate::engine::config_store::AppConfigFile::default()),
            ));
        }
    }

    Ok(crate::engine::config_store::BackupFile::new(
        app_config, profiles,
    ))
}

#[tauri::command]
pub async fn import_backup_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    backup: crate::engine::config_store::BackupFile,
) -> Result<crate::engine::config_store::AppConfigFile, String> {
    for profile in backup.profiles {
        if let Ok(normalized_name) = crate::validate_profile_name(&profile.name) {
            let config = profile.data.normalized_for_save();
            let _ = crate::engine::config_store::save_profile(
                &normalized_name,
                &config,
                profile.icon.as_deref(),
            )
            .await;
        }
    }

    let mut config = backup.app_config;
    if !crate::system_startup_supported() {
        config.general.autostart = false;
    }

    sync_system_startup(&app, state.inner(), config.general.autostart)?;
    let normalized = config.normalized_for_save();
    crate::persist_and_apply_config(&app, state.inner(), normalized.clone()).await?;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": normalized.active_profile }),
    );
    Ok(normalized)
}

#[tauri::command]
pub async fn rename_profile_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    old_name: String,
    new_name: String,
) -> Result<Vec<String>, String> {
    let old_name = crate::validate_profile_name(&old_name)?;
    let new_name = crate::validate_profile_name(&new_name)?;
    if old_name == "default" {
        return Err("The default profile cannot be renamed.".to_string());
    }
    if old_name == new_name {
        return Err("The new profile name must be different.".to_string());
    }

    let profiles = crate::engine::config_store::list_profiles().await?;
    if !profiles.iter().any(|name| name == &old_name) {
        return Err(format!("Profile `{old_name}` does not exist."));
    }
    crate::engine::config_store::ensure_no_profile_collision(&new_name, Some(&old_name)).await?;
    if profiles.iter().any(|name| name == &new_name) {
        return Err(format!("Profile `{new_name}` already exists."));
    }

    crate::engine::config_store::rename_profile(&old_name, &new_name).await?;

    let mut config = crate::engine::config_store::load_config_or_default().await;
    if config.active_profile == old_name {
        config.active_profile = new_name.clone();
        crate::persist_and_apply_config(&app, state.inner(), config).await?;
    }

    let updated = list_profiles_cmd().await?;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": new_name }),
    );
    Ok(updated)
}

#[tauri::command]
pub async fn delete_profile_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    name: String,
) -> Result<Vec<String>, String> {
    let normalized_name = crate::validate_profile_name(&name)?;
    if normalized_name == "default" {
        return Err("The default profile cannot be deleted.".to_string());
    }

    crate::engine::config_store::delete_profile(&normalized_name).await?;

    let config = crate::engine::config_store::load_config_or_default().await;
    if config.active_profile == normalized_name {
        crate::load_and_activate_profile(&app, state.inner(), "default").await?;
    }

    let updated = list_profiles_cmd().await?;
    let active_profile = crate::engine::config_store::load_config_or_default()
        .await
        .active_profile;
    let _ = app.emit(
        "profiles-updated",
        serde_json::json!({ "active_profile": active_profile }),
    );
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn font_file_name_rejects_path_traversal_and_unknown_extensions() {
        assert!(validate_font_file_name("MyFont.ttf").is_ok());
        assert!(validate_font_file_name("  My Font-2.woff2  ").is_ok());

        for name in [
            "",
            "   ",
            "../secret.ttf",
            "..\\secret.ttf",
            "/etc/passwd",
            "sub/dir/font.ttf",
            "C:font.ttf",
            ".hidden.ttf",
            "font.exe",
            "font",
            "font.ttf.exe",
        ] {
            assert!(
                validate_font_file_name(name).is_err(),
                "expected {name:?} to be rejected"
            );
        }
    }

    #[test]
    fn font_signature_check_matches_known_magic_bytes() {
        assert!(font_signature_matches(
            "ttf",
            &[0x00, 0x01, 0x00, 0x00, 0x00]
        ));
        assert!(font_signature_matches("ttf", b"true"));
        assert!(font_signature_matches("otf", b"OTTO"));
        assert!(font_signature_matches("woff", b"wOFF"));
        assert!(font_signature_matches("woff2", b"wOF2"));

        assert!(!font_signature_matches("ttf", b"wOF2"));
        assert!(!font_signature_matches("woff2", b"OTTO"));
        assert!(!font_signature_matches("woff2", b"<html>"));
    }

    #[test]
    fn font_bytes_validation_enforces_size_and_signature() {
        let ok = validate_font_bytes("font.woff2", b"wOF2rest");
        assert!(ok.is_ok());

        let too_large = vec![0u8; MAX_FONT_FILE_SIZE_BYTES as usize + 1];
        assert!(validate_font_bytes("font.woff2", &too_large).is_err());

        assert!(validate_font_bytes("font.ttf", b"not a font").is_err());
    }
}
