use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tokio::fs;

use super::macro_engine::state::MAX_MACRO_ACTIONS;
use super::macro_engine::types::{MacroAction, MacroRecordingOptions, MacroRepeatMode};

pub const CURRENT_CONFIG_VERSION: u32 = 2;
pub const CURRENT_PROFILE_VERSION: u32 = 1;
pub const MIN_CPS: u32 = 1;

#[cfg(target_os = "linux")]
pub const MAX_CPS: u32 = u32::MAX;

#[cfg(not(target_os = "linux"))]
pub const MAX_CPS: u32 = 10_000;
pub const MAX_VARIATION_MS: u32 = 3_600_000;
pub const MIN_HOLD_DURATION: u32 = 1;
pub const MAX_HOLD_DURATION: u32 = 3_600_000;
pub const MIN_REPEAT_COUNT: u32 = 1;
pub const MAX_REPEAT_COUNT: u32 = 1_000_000;
pub const MIN_JIGGLER_DISTANCE: u32 = 1;
pub const MAX_JIGGLER_DISTANCE: u32 = 500;
pub const MIN_JIGGLER_INTERVAL_MS: u32 = 100;
pub const MAX_JIGGLER_INTERVAL_MS: u32 = 300_000;
pub const MIN_MACRO_REPEAT_DURATION_MS: u64 = 1_000;
pub const MAX_MACRO_REPEAT_DURATION_MS: u64 = 86_400_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct GeneralSettings {
    pub theme_mode: String,
    pub theme_color: String,
    pub theme_name: String,
    pub remove_italic: bool,
    pub font_app: String,
    pub font_loc: String,
    pub language: String,
    pub autostart: bool,
    pub minimize_to_tray: bool,
    pub show_run_progress: bool,
    pub notifications_enabled: bool,
    pub stop_on_custom_position_move: bool,
    pub welcome_ack: bool,
    pub hyprland_warn_ack: bool,
    pub pre_alpha_ack: bool,
    pub reduce_motion: String,
}

impl Default for GeneralSettings {
    fn default() -> Self {
        Self {
            theme_mode: "solid".to_string(),
            theme_color: "#77B6DD".to_string(),
            theme_name: "Flu".to_string(),
            remove_italic: false,
            font_app: "museo-moderno".to_string(),
            font_loc: "geologica".to_string(),
            language: "en".to_string(),
            autostart: false,
            minimize_to_tray: false,
            show_run_progress: true,
            notifications_enabled: true,
            stop_on_custom_position_move: true,
            welcome_ack: false,
            hyprland_warn_ack: false,
            pre_alpha_ack: false,
            reduce_motion: "none".to_string(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct MouseSettings {
    pub cps: u32,
    pub variation_ms: u32,
    pub button: String,
    pub click_mode: String,
    pub click_type: String,
    pub hold_duration: u32,
    pub hold_unit: String,
    pub repeat_mode: String,
    pub repeat_count: u32,
    pub repeat_unit: String,
    pub position_mode: String,
    pub coord_x: i32,
    pub coord_y: i32,
}

impl Default for MouseSettings {
    fn default() -> Self {
        Self {
            cps: 10,
            variation_ms: 0,
            button: "left".to_string(),
            click_mode: "press".to_string(),
            click_type: "single".to_string(),
            hold_duration: 100,
            hold_unit: "ms".to_string(),
            repeat_mode: "infinite".to_string(),
            repeat_count: 10,
            repeat_unit: "times".to_string(),
            position_mode: "current".to_string(),
            coord_x: 841,
            coord_y: 425,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct KeyboardSettings {
    pub cps: u32,
    pub variation_ms: u32,
    pub key: String,
    pub modifiers: String,
    pub click_mode: String,
    pub hold_duration: u32,
    pub hold_unit: String,
    pub repeat_mode: String,
    pub repeat_count: u32,
    pub repeat_unit: String,
}

impl Default for KeyboardSettings {
    fn default() -> Self {
        Self {
            cps: 10,
            variation_ms: 0,
            key: "a".to_string(),
            modifiers: "none".to_string(),
            click_mode: "press".to_string(),
            hold_duration: 100,
            hold_unit: "ms".to_string(),
            repeat_mode: "infinite".to_string(),
            repeat_count: 10,
            repeat_unit: "times".to_string(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct JigglerSettings {
    pub active: bool,
    pub distance: u32,
    pub interval_ms: u32,
    pub pattern: String,
}

impl Default for JigglerSettings {
    fn default() -> Self {
        Self {
            active: false,
            distance: 20,
            interval_ms: 30_000,
            pattern: "rnd".to_string(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct MacroSettings {
    pub repeat_mode: String,
    pub repeat_count: u32,
    pub repeat_duration_ms: u64,
    pub recording_options: MacroRecordingOptions,
    pub actions: Vec<MacroAction>,
}

impl Default for MacroSettings {
    fn default() -> Self {
        Self {
            repeat_mode: "infinite".to_string(),
            repeat_count: 10,
            repeat_duration_ms: 10_000,
            recording_options: MacroRecordingOptions::default(),
            actions: Vec::new(),
        }
    }
}

impl MacroSettings {
    pub fn from_repeat_mode(mode: &MacroRepeatMode) -> (String, u32, u64) {
        match mode {
            MacroRepeatMode::Infinite => ("infinite".to_string(), 10, 10_000),
            MacroRepeatMode::FiniteTimes { count } => ("finite_times".to_string(), *count, 10_000),
            MacroRepeatMode::FiniteSeconds { duration_ms } => {
                ("finite_seconds".to_string(), 10, *duration_ms)
            }
        }
    }

    pub fn to_repeat_mode(&self) -> MacroRepeatMode {
        match self.repeat_mode.as_str() {
            "finite_times" => MacroRepeatMode::FiniteTimes {
                count: self.repeat_count.max(1),
            },
            "finite_seconds" => MacroRepeatMode::FiniteSeconds {
                duration_ms: self.repeat_duration_ms.max(1_000),
            },
            _ => MacroRepeatMode::Infinite,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct HotkeySettings {
    pub toggle_start_stop: String,
    pub pick_position: String,
    pub toggle_macro_recording: String,
    pub panic_stop: String,
}

impl Default for HotkeySettings {
    fn default() -> Self {
        Self {
            toggle_start_stop: "F6".to_string(),
            pick_position: "Ctrl+P".to_string(),
            toggle_macro_recording: "Ctrl+Shift+R".to_string(),
            panic_stop: "Ctrl+Shift+Backspace".to_string(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct UpdateSettings {
    pub channel: String,
    pub auto_check_on_startup: bool,
    pub prerelease_channel: bool,
    pub last_checked_at_unix_ms: u64,
}

impl Default for UpdateSettings {
    fn default() -> Self {
        Self {
            channel: "latest".to_string(),
            auto_check_on_startup: true,
            prerelease_channel: true,
            last_checked_at_unix_ms: 0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfigFile {
    pub version: u32,
    pub active_profile: String,
    pub general: GeneralSettings,
    pub mouse: MouseSettings,
    pub keyboard: KeyboardSettings,
    pub jiggler: JigglerSettings,
    pub macro_settings: MacroSettings,
    pub hotkeys: HotkeySettings,
    pub updates: UpdateSettings,
    pub frontend_state: serde_json::Value,
}

impl Default for AppConfigFile {
    fn default() -> Self {
        Self {
            version: CURRENT_CONFIG_VERSION,
            active_profile: "default".to_string(),
            general: GeneralSettings::default(),
            mouse: MouseSettings::default(),
            keyboard: KeyboardSettings::default(),
            jiggler: JigglerSettings::default(),
            macro_settings: MacroSettings::default(),
            hotkeys: HotkeySettings::default(),
            updates: UpdateSettings::default(),
            frontend_state: serde_json::json!({}),
        }
    }
}

impl AppConfigFile {
    pub fn migrate(mut self) -> Self {
        let from_version = self.version;

        if self.version < 2 {
            self.migrate_v1_to_v2();
            log::info!("Migrated app config from v{from_version} to v2");
        }

        if self.version < CURRENT_CONFIG_VERSION {
            self.version = CURRENT_CONFIG_VERSION;
        }

        if self.active_profile.trim().is_empty() {
            self.active_profile = "default".to_string();
        }

        self.mouse.cps = self.mouse.cps.clamp(MIN_CPS, MAX_CPS);
        self.mouse.variation_ms = self.mouse.variation_ms.min(MAX_VARIATION_MS);
        self.mouse.hold_duration = self
            .mouse
            .hold_duration
            .clamp(MIN_HOLD_DURATION, MAX_HOLD_DURATION);
        self.mouse.repeat_count = self
            .mouse
            .repeat_count
            .clamp(MIN_REPEAT_COUNT, MAX_REPEAT_COUNT);

        self.keyboard.cps = self.keyboard.cps.clamp(MIN_CPS, MAX_CPS);
        self.keyboard.variation_ms = self.keyboard.variation_ms.min(MAX_VARIATION_MS);
        self.keyboard.hold_duration = self
            .keyboard
            .hold_duration
            .clamp(MIN_HOLD_DURATION, MAX_HOLD_DURATION);
        self.keyboard.repeat_count = self
            .keyboard
            .repeat_count
            .clamp(MIN_REPEAT_COUNT, MAX_REPEAT_COUNT);

        self.jiggler.distance = self
            .jiggler
            .distance
            .clamp(MIN_JIGGLER_DISTANCE, MAX_JIGGLER_DISTANCE);
        self.jiggler.interval_ms = self
            .jiggler
            .interval_ms
            .clamp(MIN_JIGGLER_INTERVAL_MS, MAX_JIGGLER_INTERVAL_MS);

        self.macro_settings.repeat_count = self
            .macro_settings
            .repeat_count
            .clamp(MIN_REPEAT_COUNT, MAX_REPEAT_COUNT);
        self.macro_settings.repeat_duration_ms = self
            .macro_settings
            .repeat_duration_ms
            .clamp(MIN_MACRO_REPEAT_DURATION_MS, MAX_MACRO_REPEAT_DURATION_MS);
        if self.macro_settings.actions.len() > MAX_MACRO_ACTIONS {
            log::warn!(
                "Truncating macro from {} to {} actions",
                self.macro_settings.actions.len(),
                MAX_MACRO_ACTIONS
            );
            self.macro_settings.actions.truncate(MAX_MACRO_ACTIONS);
        }

        let normalized_channel = match self.updates.channel.trim().to_ascii_lowercase().as_str() {
            "nightly" => "nightly".to_string(),
            _ => "latest".to_string(),
        };
        self.updates.channel = normalized_channel.clone();
        self.updates.prerelease_channel =
            normalized_channel == "nightly" || self.updates.prerelease_channel;

        self
    }

    fn migrate_v1_to_v2(&mut self) {
        if self.active_profile.trim().is_empty() {
            self.active_profile = "default".to_string();
        }
        self.version = 2;
    }

    pub fn normalized_for_save(&self) -> Self {
        let mut config = self.clone().migrate();
        config.version = CURRENT_CONFIG_VERSION;
        config
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProfileFile {
    pub version: u32,
    pub name: String,
    #[serde(default)]
    pub icon: Option<String>,
    pub data: AppConfigFile,
}

impl ProfileFile {
    pub fn new(name: String, data: AppConfigFile) -> Self {
        Self {
            version: CURRENT_PROFILE_VERSION,
            name,
            icon: None,
            data,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BackupFile {
    pub version: u32,
    #[serde(default)]
    pub app_version: String,
    #[serde(default)]
    pub os: String,
    #[serde(default)]
    pub created_at_unix_ms: u64,
    pub app_config: AppConfigFile,
    pub profiles: Vec<ProfileFile>,
}

impl BackupFile {
    pub fn new(app_config: AppConfigFile, profiles: Vec<ProfileFile>) -> Self {
        let created_at_unix_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0);

        Self {
            version: 1,
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            os: std::env::consts::OS.to_string(),
            created_at_unix_ms,
            app_config,
            profiles,
        }
    }
}

pub(crate) fn app_config_root() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("FluAutoClicker")
}

fn app_config_path() -> PathBuf {
    app_config_root().join("app_config.json")
}

fn profiles_dir() -> PathBuf {
    app_config_root().join("profiles")
}

fn backups_dir() -> PathBuf {
    app_config_root().join("backups")
}

pub fn sanitize_profile_stem(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>()
}

pub fn detect_profile_collision(
    candidate: &str,
    existing_profiles: &[String],
    ignore_existing: Option<&str>,
) -> Option<String> {
    let candidate_stem = sanitize_profile_stem(candidate).to_ascii_lowercase();
    if candidate_stem == "default" && !candidate.eq("default") {
        return Some("default".to_string());
    }
    existing_profiles.iter().find_map(|existing| {
        if ignore_existing.is_some_and(|ignored| existing == ignored) {
            return None;
        }
        if existing != candidate
            && sanitize_profile_stem(existing).to_ascii_lowercase() == candidate_stem
        {
            Some(existing.clone())
        } else {
            None
        }
    })
}

pub async fn ensure_no_profile_collision(
    candidate: &str,
    ignore_existing: Option<&str>,
) -> Result<(), String> {
    let existing = list_profiles().await?;
    if let Some(conflict) = detect_profile_collision(candidate, &existing, ignore_existing) {
        return Err(format!(
            "Profile name `{candidate}` conflicts with existing profile `{conflict}`."
        ));
    }
    Ok(())
}

fn profile_path(name: &str) -> PathBuf {
    let safe_name = sanitize_profile_stem(name);
    profiles_dir().join(format!("{safe_name}.json"))
}

pub async fn load_config() -> Result<AppConfigFile, String> {
    let path = app_config_path();
    if !path.exists() {
        return Ok(AppConfigFile::default());
    }

    let raw = fs::read_to_string(&path)
        .await
        .map_err(|e| format!("Failed to read app config: {e}"))?;

    backup_config_if_needed(&raw).await;

    serde_json::from_str::<AppConfigFile>(&raw)
        .map(AppConfigFile::migrate)
        .map_err(|e| format!("Failed to parse app config: {e}"))
}

pub async fn load_config_or_default() -> AppConfigFile {
    match load_config().await {
        Ok(config) => config,
        Err(error) => {
            static REPORTED: std::sync::atomic::AtomicBool =
                std::sync::atomic::AtomicBool::new(false);
            if !REPORTED.swap(true, std::sync::atomic::Ordering::SeqCst) {
                log::error!("Failed to load app config, using defaults: {error}");
            } else {
                log::warn!("Failed to load app config, using defaults: {error}");
            }
            AppConfigFile::default()
        }
    }
}

async fn backup_config_if_needed(raw: &str) {
    match serde_json::from_str::<serde_json::Value>(raw) {
        Ok(value) => {
            let version = value.get("version").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            if version < CURRENT_CONFIG_VERSION {
                log::info!("Backing up legacy app config (version {version}) before migration");
                backup_raw_config_file(&format!("app_config_v{version}"), raw.as_bytes()).await;
            }
        }
        Err(_) => {
            log::warn!("App config is not valid JSON, backing up corrupt file");
            backup_raw_config_file("app_config_corrupt", raw.as_bytes()).await;
        }
    }
}

pub(crate) async fn backup_raw_config_file(stem: &str, bytes: &[u8]) -> Option<PathBuf> {
    backup_bytes_into(&backups_dir(), stem, bytes).await
}

const MAX_AUTO_BACKUPS_PER_GROUP: usize = 10;
const MAX_TOTAL_AUTO_BACKUPS: usize = 200;
const MAX_TOTAL_BACKUP_BYTES: u64 = 64 * 1024 * 1024;

static BACKUP_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

async fn backup_bytes_into(dir: &std::path::Path, stem: &str, bytes: &[u8]) -> Option<PathBuf> {
    if fs::create_dir_all(dir).await.is_err() {
        return None;
    }

    if backup_group_contains_duplicate(dir, stem, bytes).await {
        return None;
    }

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = BACKUP_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let path = dir.join(format!("{stem}_{stamp}_{seq:06}.json"));
    fs::write(&path, bytes).await.ok()?;
    prune_backup_group(dir, stem).await;
    prune_backups_dir(dir).await;
    Some(path)
}

async fn backup_group_contains_duplicate(dir: &std::path::Path, stem: &str, bytes: &[u8]) -> bool {
    let prefix = format!("{stem}_");
    let Ok(mut entries) = fs::read_dir(dir).await else {
        return false;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        let path = entry.path();
        let is_group = path
            .file_name()
            .and_then(|v| v.to_str())
            .map(|name| name.starts_with(&prefix) && name.ends_with(".json"))
            .unwrap_or(false);
        if is_group && fs::read(&path).await.map(|c| c == bytes).unwrap_or(false) {
            return true;
        }
    }
    false
}

async fn prune_backup_group(dir: &std::path::Path, stem: &str) {
    let prefix = format!("{stem}_");
    let Ok(mut entries) = fs::read_dir(dir).await else {
        return;
    };
    let mut group = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let path = entry.path();
        let in_group = path
            .file_name()
            .and_then(|v| v.to_str())
            .map(|name| name.starts_with(&prefix) && name.ends_with(".json"))
            .unwrap_or(false);
        if in_group {
            group.push(path);
        }
    }

    if group.len() <= MAX_AUTO_BACKUPS_PER_GROUP {
        return;
    }

    group.sort();
    let excess = group.len() - MAX_AUTO_BACKUPS_PER_GROUP;
    for path in group.into_iter().take(excess) {
        let _ = fs::remove_file(path).await;
    }
}

async fn prune_backups_dir(dir: &std::path::Path) {
    let Ok(mut entries) = fs::read_dir(dir).await else {
        return;
    };

    let mut files = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let Ok(metadata) = entry.metadata().await else {
            continue;
        };
        let modified = metadata
            .modified()
            .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
        files.push((path, metadata.len(), modified));
    }

    let mut total_bytes: u64 = files.iter().map(|(_, size, _)| size).sum();
    files.sort_by_key(|entry| entry.2);

    let mut remaining = files.len();
    for (path, size, _) in files {
        if remaining <= MAX_TOTAL_AUTO_BACKUPS && total_bytes <= MAX_TOTAL_BACKUP_BYTES {
            break;
        }
        if remaining <= 1 {
            break;
        }
        if fs::remove_file(&path).await.is_ok() {
            remaining -= 1;
            total_bytes = total_bytes.saturating_sub(size);
        }
    }
}

static WRITE_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[cfg(any(target_os = "windows", test))]
async fn replace_via_backup(
    temp_path: &std::path::Path,
    target_path: &std::path::Path,
    backup_path: &std::path::Path,
) -> std::io::Result<()> {
    fs::rename(target_path, backup_path).await?;
    match fs::rename(temp_path, target_path).await {
        Ok(()) => {
            let _ = fs::remove_file(backup_path).await;
            Ok(())
        }
        Err(error) => {
            let _ = fs::rename(backup_path, target_path).await;
            Err(error)
        }
    }
}

pub(crate) async fn write_file_atomic(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::InvalidInput, "path has no parent")
    })?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("config.json");
    let sequence = WRITE_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let temp_path = parent.join(format!(
        ".{file_name}.{}.{sequence}.tmp",
        std::process::id()
    ));
    let backup_path = parent.join(format!(
        ".{file_name}.{}.{sequence}.bak.tmp",
        std::process::id()
    ));

    if let Err(error) = fs::write(&temp_path, bytes).await {
        let _ = fs::remove_file(&temp_path).await;
        return Err(error);
    }

    if let Err(error) = fs::rename(&temp_path, path).await {
        #[cfg(target_os = "windows")]
        {
            if matches!(
                error.kind(),
                std::io::ErrorKind::AlreadyExists | std::io::ErrorKind::PermissionDenied
            ) && replace_via_backup(&temp_path, path, &backup_path)
                .await
                .is_ok()
            {
                return Ok(());
            }
        }
        let _ = &backup_path;
        let _ = fs::remove_file(&temp_path).await;
        return Err(error);
    }

    Ok(())
}

pub async fn save_config(config: &AppConfigFile) -> Result<(), String> {
    let path = app_config_path();

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create config dir: {e}"))?;
    }

    let raw = serde_json::to_string_pretty(&config.normalized_for_save())
        .map_err(|e| format!("Failed to serialize app config: {e}"))?;

    write_file_atomic(&path, raw.as_bytes())
        .await
        .map_err(|e| format!("Failed to write app config: {e}"))
}

pub async fn list_profiles() -> Result<Vec<String>, String> {
    let dir = profiles_dir();
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut entries = fs::read_dir(&dir)
        .await
        .map_err(|e| format!("Failed to read profiles dir: {e}"))?;

    let mut names = Vec::new();
    while let Some(entry) = entries
        .next_entry()
        .await
        .map_err(|e| format!("Failed to iterate profiles dir: {e}"))?
    {
        let path = entry.path();
        if path.extension().and_then(|v| v.to_str()) == Some("json") {
            if let Some(stem) = path.file_stem().and_then(|v| v.to_str()) {
                names.push(stem.to_string());
            }
        }
    }

    names.sort();
    Ok(names)
}

pub async fn save_profile(
    name: &str,
    data: &AppConfigFile,
    icon: Option<&str>,
) -> Result<(), String> {
    let path = profile_path(name);

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create profiles dir: {e}"))?;
    }

    let mut profile = ProfileFile::new(name.to_string(), data.normalized_for_save());
    profile.icon = icon.map(|s| s.to_string());
    let raw = serde_json::to_string_pretty(&profile)
        .map_err(|e| format!("Failed to serialize profile: {e}"))?;

    write_file_atomic(&path, raw.as_bytes())
        .await
        .map_err(|e| format!("Failed to write profile: {e}"))
}

pub async fn load_profile(name: &str) -> Result<AppConfigFile, String> {
    let path = profile_path(name);
    let raw = fs::read_to_string(&path)
        .await
        .map_err(|e| format!("Failed to read profile: {e}"))?;

    let profile = serde_json::from_str::<ProfileFile>(&raw)
        .map_err(|e| format!("Failed to parse profile: {e}"))?;

    Ok(profile.data.migrate())
}

pub async fn load_profile_file(name: &str) -> Result<ProfileFile, String> {
    let path = profile_path(name);
    let raw = fs::read_to_string(&path)
        .await
        .map_err(|e| format!("Failed to read profile: {e}"))?;

    serde_json::from_str::<ProfileFile>(&raw).map_err(|e| format!("Failed to parse profile: {e}"))
}

pub async fn delete_profile(name: &str) -> Result<(), String> {
    let path = profile_path(name);
    if path.exists() {
        fs::remove_file(path)
            .await
            .map_err(|e| format!("Failed to delete profile: {e}"))?;
    }
    Ok(())
}

pub async fn rename_profile(old_name: &str, new_name: &str) -> Result<(), String> {
    let old_path = profile_path(old_name);
    let new_path = profile_path(new_name);

    if let Some(parent) = new_path.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create profiles dir: {e}"))?;
    }

    fs::rename(old_path, new_path)
        .await
        .map_err(|e| format!("Failed to rename profile: {e}"))
}

pub async fn ensure_default_profile(config: &AppConfigFile) -> Result<(), String> {
    let names = list_profiles().await?;
    if names.iter().any(|n| n == "default") {
        return Ok(());
    }
    save_profile("default", config, None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_config_uses_current_version() {
        let config = AppConfigFile::default();
        assert_eq!(config.version, CURRENT_CONFIG_VERSION);
        assert_eq!(config.active_profile, "default");
    }

    #[test]
    fn macro_repeat_mode_round_trip_preserves_values() {
        let settings = MacroSettings {
            repeat_mode: "finite_seconds".to_string(),
            repeat_count: 10,
            repeat_duration_ms: 12_000,
            recording_options: MacroRecordingOptions::default(),
            actions: Vec::new(),
        };

        let repeat_mode = settings.to_repeat_mode();
        let (kind, count, duration_ms) = MacroSettings::from_repeat_mode(&repeat_mode);

        assert_eq!(kind, "finite_seconds");
        assert_eq!(count, 10);
        assert_eq!(duration_ms, 12_000);
    }

    #[test]
    fn legacy_config_payload_is_migrated_with_defaults() {
        let raw = r##"{
            "version": 1,
            "active_profile": "",
            "mouse": {
                "cps": 24
            },
            "keyboard": {
                "key": "z"
            }
        }"##;

        let migrated = serde_json::from_str::<AppConfigFile>(raw)
            .unwrap()
            .migrate();

        assert_eq!(migrated.version, CURRENT_CONFIG_VERSION);
        assert_eq!(migrated.active_profile, "default");
        assert_eq!(migrated.mouse.cps, 24);
        assert_eq!(migrated.keyboard.key, "z");
        assert!(migrated.frontend_state.is_object());
    }

    #[test]
    fn v1_config_migration_applies_step_defaults() {
        let migrated = AppConfigFile {
            version: 1,
            active_profile: "   ".to_string(),
            macro_settings: MacroSettings {
                repeat_count: 0,
                repeat_duration_ms: 0,
                ..MacroSettings::default()
            },
            ..AppConfigFile::default()
        }
        .migrate();

        assert_eq!(migrated.version, CURRENT_CONFIG_VERSION);
        assert_eq!(migrated.active_profile, "default");
        assert_eq!(migrated.macro_settings.repeat_count, 1);
        assert_eq!(migrated.macro_settings.repeat_duration_ms, 1_000);
    }

    #[test]
    fn normalized_save_upgrades_version_and_clamps_values() {
        let config = AppConfigFile {
            version: 1,
            active_profile: "default".to_string(),
            mouse: MouseSettings {
                cps: 0,
                hold_duration: 0,
                repeat_count: 0,
                ..MouseSettings::default()
            },
            keyboard: KeyboardSettings {
                cps: 0,
                hold_duration: 0,
                repeat_count: 0,
                ..KeyboardSettings::default()
            },
            jiggler: JigglerSettings {
                distance: 0,
                interval_ms: 0,
                ..JigglerSettings::default()
            },
            macro_settings: MacroSettings {
                repeat_count: 0,
                repeat_duration_ms: 0,
                ..MacroSettings::default()
            },
            ..AppConfigFile::default()
        };

        let normalized = config.normalized_for_save();

        assert_eq!(normalized.version, CURRENT_CONFIG_VERSION);
        assert_eq!(normalized.mouse.cps, 1);
        assert_eq!(normalized.mouse.hold_duration, 1);
        assert_eq!(normalized.keyboard.repeat_count, 1);
        assert_eq!(normalized.jiggler.interval_ms, 100);
        assert_eq!(normalized.macro_settings.repeat_duration_ms, 1_000);
    }

    async fn backup_group_paths(dir: &std::path::Path, stem: &str) -> Vec<PathBuf> {
        let prefix = format!("{stem}_");
        let mut paths = Vec::new();
        let mut entries = fs::read_dir(dir).await.unwrap();
        while let Some(entry) = entries.next_entry().await.unwrap() {
            let path = entry.path();
            let name = path.file_name().and_then(|v| v.to_str()).unwrap_or("");
            if name.starts_with(&prefix) && name.ends_with(".json") {
                paths.push(path);
            }
        }
        paths.sort();
        paths
    }

    #[tokio::test]
    async fn atomic_write_replaces_file_without_leftover_temp_files() {
        let dir =
            std::env::temp_dir().join(format!("fluac_atomic_write_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir).await;
        fs::create_dir_all(&dir).await.unwrap();

        let path = dir.join("app_config.json");
        write_file_atomic(&path, b"{\"v\":1}").await.unwrap();
        assert_eq!(fs::read(&path).await.unwrap(), b"{\"v\":1}".to_vec());

        write_file_atomic(&path, b"{\"v\":2}").await.unwrap();
        assert_eq!(fs::read(&path).await.unwrap(), b"{\"v\":2}".to_vec());

        let mut names = Vec::new();
        let mut entries = fs::read_dir(&dir).await.unwrap();
        while let Some(entry) = entries.next_entry().await.unwrap() {
            names.push(entry.file_name().to_string_lossy().to_string());
        }
        assert_eq!(names, vec!["app_config.json".to_string()]);

        let _ = fs::remove_dir_all(&dir).await;
    }

    #[tokio::test]
    async fn total_backup_retention_prunes_beyond_global_limit() {
        let dir =
            std::env::temp_dir().join(format!("fluac_backup_test_total_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir).await;
        fs::create_dir_all(&dir).await.unwrap();

        for i in 0..(MAX_TOTAL_AUTO_BACKUPS + 5) {
            let path = dir.join(format!("macro_v1_0000000000000_{i:06}.json"));
            fs::write(&path, format!("{{\"i\":{i}}}")).await.unwrap();
        }
        fs::write(dir.join("notes.txt"), b"keep me").await.unwrap();

        prune_backups_dir(&dir).await;

        let mut json_files = 0;
        let mut entries = fs::read_dir(&dir).await.unwrap();
        while let Some(entry) = entries.next_entry().await.unwrap() {
            if entry.path().extension().and_then(|ext| ext.to_str()) == Some("json") {
                json_files += 1;
            }
        }

        assert_eq!(json_files, MAX_TOTAL_AUTO_BACKUPS);
        assert!(dir.join("notes.txt").exists());

        let _ = fs::remove_dir_all(&dir).await;
    }

    #[test]
    fn backup_metadata_is_filled_on_export() {
        let backup = BackupFile::new(AppConfigFile::default(), Vec::new());

        assert!(!backup.app_version.is_empty());
        assert!(!backup.os.is_empty());
        assert!(backup.created_at_unix_ms > 0);
    }

    #[tokio::test]
    async fn backup_skips_identical_content_and_keeps_distinct_snapshots() {
        let dir =
            std::env::temp_dir().join(format!("fluac_backup_test_dedup_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir).await;

        backup_bytes_into(&dir, "app_config_v1", b"{\"a\":1}").await;
        backup_bytes_into(&dir, "app_config_v1", b"{\"a\":2}").await;
        backup_bytes_into(&dir, "app_config_v1", b"{\"a\":1}").await;

        let files = backup_group_paths(&dir, "app_config_v1").await;
        assert_eq!(files.len(), 2);

        let _ = fs::remove_dir_all(&dir).await;
    }

    #[tokio::test]
    async fn backup_retention_prunes_oldest_beyond_limit() {
        let dir = std::env::temp_dir().join(format!(
            "fluac_backup_test_retention_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir).await;

        for i in 0..(MAX_AUTO_BACKUPS_PER_GROUP + 3) {
            backup_bytes_into(&dir, "app_config_v1", format!("{{\"i\":{i}}}").as_bytes()).await;
        }

        let files = backup_group_paths(&dir, "app_config_v1").await;
        assert_eq!(files.len(), MAX_AUTO_BACKUPS_PER_GROUP);

        let oldest_kept = fs::read(&files[0]).await.unwrap();
        assert_eq!(oldest_kept, b"{\"i\":3}".to_vec());

        let _ = fs::remove_dir_all(&dir).await;
    }

    #[tokio::test]
    async fn backup_groups_are_pruned_independently() {
        let dir =
            std::env::temp_dir().join(format!("fluac_backup_test_groups_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir).await;

        for i in 0..(MAX_AUTO_BACKUPS_PER_GROUP + 1) {
            backup_bytes_into(&dir, "app_config_v1", format!("{{\"i\":{i}}}").as_bytes()).await;
        }
        backup_bytes_into(&dir, "macro_v1", b"{\"m\":1}").await;

        let app_files = backup_group_paths(&dir, "app_config_v1").await;
        let macro_files = backup_group_paths(&dir, "macro_v1").await;
        assert_eq!(app_files.len(), MAX_AUTO_BACKUPS_PER_GROUP);
        assert_eq!(macro_files.len(), 1);

        let _ = fs::remove_dir_all(&dir).await;
    }

    #[test]
    fn detect_profile_collision_catches_sanitized_and_case_conflicts() {
        let profiles = vec!["my_profile".to_string(), "Work".to_string()];

        assert_eq!(
            detect_profile_collision("my profile", &profiles, None).as_deref(),
            Some("my_profile")
        );
        assert_eq!(
            detect_profile_collision("work", &profiles, None).as_deref(),
            Some("Work")
        );
        assert_eq!(
            detect_profile_collision("Default", &profiles, None).as_deref(),
            Some("default")
        );
        assert!(detect_profile_collision("my_profile", &profiles, None).is_none());
        assert!(detect_profile_collision("Gaming", &profiles, None).is_none());
    }

    #[tokio::test]
    async fn replace_via_backup_preserves_original_on_error() {
        let dir =
            std::env::temp_dir().join(format!("fluac_backup_replace_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir).await;
        fs::create_dir_all(&dir).await.unwrap();

        let target = dir.join("app_config.json");
        let backup = dir.join("app_config.json.bak.tmp");
        let missing_temp = dir.join("missing.tmp");
        fs::write(&target, b"original").await.unwrap();

        assert!(replace_via_backup(&missing_temp, &target, &backup)
            .await
            .is_err());
        assert_eq!(fs::read(&target).await.unwrap(), b"original");
        assert!(!backup.exists());

        let valid_temp = dir.join("valid.tmp");
        fs::write(&valid_temp, b"updated").await.unwrap();
        assert!(replace_via_backup(&valid_temp, &target, &backup)
            .await
            .is_ok());
        assert_eq!(fs::read(&target).await.unwrap(), b"updated");
        assert!(!backup.exists());

        let _ = fs::remove_dir_all(&dir).await;
    }
}
