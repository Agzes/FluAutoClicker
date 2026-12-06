use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64};
#[cfg(target_os = "linux")]
use std::sync::Arc;
use std::sync::Mutex as StdMutex;
use std::time::Instant;
use tokio::sync::Mutex;

#[cfg(target_os = "linux")]
use evdev::uinput::VirtualDevice;
#[cfg(target_os = "linux")]
use evdev::KeyCode;

use super::macro_engine::state::MacroEngineState;

#[derive(Clone, Copy, Default, PartialEq)]
pub enum MouseButton {
    #[default]
    Left,
    Middle,
    Right,
    Front,
    Back,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum ClickMode {
    #[default]
    Press,
    Hold,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum ClickType {
    #[default]
    Single,
    Double,
    Triple,
}

impl ClickType {
    pub fn clicks_per_cycle(self) -> u32 {
        match self {
            ClickType::Single => 1,
            ClickType::Double => 2,
            ClickType::Triple => 3,
        }
    }
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum RepeatMode {
    #[default]
    Infinite,
    Finite,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum RepeatUnit {
    #[default]
    Times,
    Seconds,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum PositionMode {
    #[default]
    Current,
    Custom,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum HoldUnit {
    #[default]
    Milliseconds,
    Seconds,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum JigglerPattern {
    #[default]
    Random,

    Linear,

    Circle,

    OZone,

    Lissajous,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub enum KeyboardModifier {
    #[default]
    None,
    Ctrl,
    Shift,
    Alt,
    Win,
    CtrlShift,
    CtrlAlt,
    CtrlWin,
    ShiftAlt,
    ShiftWin,
    AltWin,
    CtrlShiftAlt,
    CtrlShiftWin,
    CtrlAltWin,
    ShiftAltWin,
    CtrlShiftAltWin,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct RuntimeHotkeys {
    pub toggle_start_stop: String,
    pub pick_position: String,
    pub toggle_macro_recording: String,
    pub panic_stop: String,
}

impl Default for RuntimeHotkeys {
    fn default() -> Self {
        Self {
            toggle_start_stop: "F6".to_string(),
            pick_position: "Ctrl+P".to_string(),
            toggle_macro_recording: "Ctrl+Shift+R".to_string(),
            panic_stop: "Ctrl+Shift+Backspace".to_string(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum HotkeyAction {
    ToggleStartStop,
    PickPosition,
    ToggleMacroRecording,
    PanicStop,
}

impl HotkeyAction {
    pub const ALL: [HotkeyAction; 4] = [
        HotkeyAction::ToggleStartStop,
        HotkeyAction::PickPosition,
        HotkeyAction::ToggleMacroRecording,
        HotkeyAction::PanicStop,
    ];

    #[cfg(target_os = "linux")]
    pub fn id(self) -> &'static str {
        match self {
            HotkeyAction::ToggleStartStop => "toggle_start_stop",
            HotkeyAction::PickPosition => "pick_position",
            HotkeyAction::ToggleMacroRecording => "toggle_macro_recording",
            HotkeyAction::PanicStop => "panic_stop",
        }
    }

    #[cfg(target_os = "linux")]
    pub fn title(self) -> &'static str {
        match self {
            HotkeyAction::ToggleStartStop => "Toggle Start/Stop",
            HotkeyAction::PickPosition => "Pick Position",
            HotkeyAction::ToggleMacroRecording => "Macro Recording",
            HotkeyAction::PanicStop => "Panic Stop",
        }
    }

    pub fn shortcut(self, hotkeys: &RuntimeHotkeys) -> &str {
        match self {
            HotkeyAction::ToggleStartStop => hotkeys.toggle_start_stop.as_str(),
            HotkeyAction::PickPosition => hotkeys.pick_position.as_str(),
            HotkeyAction::ToggleMacroRecording => hotkeys.toggle_macro_recording.as_str(),
            HotkeyAction::PanicStop => hotkeys.panic_stop.as_str(),
        }
    }
}

pub struct ToggleHotkeyPressState {
    pub started_at: Instant,
    pub was_running_before_press: bool,
    pub mode: String,
}

impl KeyboardModifier {
    #[cfg(target_os = "linux")]
    pub fn to_keys(self) -> Vec<KeyCode> {
        let mut keys = Vec::new();

        if self.has_ctrl() {
            keys.push(KeyCode::KEY_LEFTCTRL);
        }
        if self.has_alt() {
            keys.push(KeyCode::KEY_LEFTALT);
        }
        if self.has_shift() {
            keys.push(KeyCode::KEY_LEFTSHIFT);
        }
        if self.has_win() {
            keys.push(KeyCode::KEY_LEFTMETA);
        }

        keys
    }

    const CTRL_BIT: u8 = 1 << 0;
    const SHIFT_BIT: u8 = 1 << 1;
    const ALT_BIT: u8 = 1 << 2;
    const WIN_BIT: u8 = 1 << 3;

    const fn modifier_bits(&self) -> u8 {
        match self {
            KeyboardModifier::None => 0,
            KeyboardModifier::Ctrl => Self::CTRL_BIT,
            KeyboardModifier::Shift => Self::SHIFT_BIT,
            KeyboardModifier::Alt => Self::ALT_BIT,
            KeyboardModifier::Win => Self::WIN_BIT,
            KeyboardModifier::CtrlShift => Self::CTRL_BIT | Self::SHIFT_BIT,
            KeyboardModifier::CtrlAlt => Self::CTRL_BIT | Self::ALT_BIT,
            KeyboardModifier::CtrlWin => Self::CTRL_BIT | Self::WIN_BIT,
            KeyboardModifier::ShiftAlt => Self::SHIFT_BIT | Self::ALT_BIT,
            KeyboardModifier::ShiftWin => Self::SHIFT_BIT | Self::WIN_BIT,
            KeyboardModifier::AltWin => Self::ALT_BIT | Self::WIN_BIT,
            KeyboardModifier::CtrlShiftAlt => Self::CTRL_BIT | Self::SHIFT_BIT | Self::ALT_BIT,
            KeyboardModifier::CtrlShiftWin => Self::CTRL_BIT | Self::SHIFT_BIT | Self::WIN_BIT,
            KeyboardModifier::CtrlAltWin => Self::CTRL_BIT | Self::ALT_BIT | Self::WIN_BIT,
            KeyboardModifier::ShiftAltWin => Self::SHIFT_BIT | Self::ALT_BIT | Self::WIN_BIT,
            KeyboardModifier::CtrlShiftAltWin => {
                Self::CTRL_BIT | Self::SHIFT_BIT | Self::ALT_BIT | Self::WIN_BIT
            }
        }
    }

    pub const fn has_ctrl(&self) -> bool {
        self.modifier_bits() & Self::CTRL_BIT != 0
    }

    pub const fn has_alt(&self) -> bool {
        self.modifier_bits() & Self::ALT_BIT != 0
    }

    pub const fn has_shift(&self) -> bool {
        self.modifier_bits() & Self::SHIFT_BIT != 0
    }

    pub const fn has_win(&self) -> bool {
        self.modifier_bits() & Self::WIN_BIT != 0
    }

    pub fn from_str(s: &str) -> Self {
        let mut ctrl = false;
        let mut alt = false;
        let mut shift = false;
        let mut win = false;

        for part in s.to_lowercase().split('+').map(str::trim) {
            match part {
                "ctrl" | "control" => ctrl = true,
                "alt" => alt = true,
                "shift" => shift = true,
                "win" | "meta" | "super" => win = true,
                "none" | "" => {}
                _ => return KeyboardModifier::None,
            }
        }

        match (ctrl, alt, shift, win) {
            (false, false, false, false) => KeyboardModifier::None,
            (true, false, false, false) => KeyboardModifier::Ctrl,
            (false, false, true, false) => KeyboardModifier::Shift,
            (false, true, false, false) => KeyboardModifier::Alt,
            (false, false, false, true) => KeyboardModifier::Win,
            (true, false, true, false) => KeyboardModifier::CtrlShift,
            (true, true, false, false) => KeyboardModifier::CtrlAlt,
            (true, false, false, true) => KeyboardModifier::CtrlWin,
            (false, true, true, false) => KeyboardModifier::ShiftAlt,
            (false, false, true, true) => KeyboardModifier::ShiftWin,
            (false, true, false, true) => KeyboardModifier::AltWin,
            (true, true, true, false) => KeyboardModifier::CtrlShiftAlt,
            (true, false, true, true) => KeyboardModifier::CtrlShiftWin,
            (true, true, false, true) => KeyboardModifier::CtrlAltWin,
            (false, true, true, true) => KeyboardModifier::ShiftAltWin,
            (true, true, true, true) => KeyboardModifier::CtrlShiftAltWin,
        }
    }
}

pub struct AppState {
    pub is_running: AtomicBool,
    pub is_main_focused: AtomicBool,
    pub is_cps_test_focused: AtomicBool,
    pub is_jiggler_active: AtomicBool,
    pub minimize_to_tray: AtomicBool,
    pub is_quitting: AtomicBool,
    pub startup_enabled: StdMutex<Option<bool>>,
    pub stop_on_custom_position_move: AtomicBool,
    pub acrylic_enabled: AtomicBool,
    pub cps: AtomicU32,
    pub mouse_interval_us: AtomicU64,
    pub jiggler_distance: AtomicU32,
    pub jiggler_interval: AtomicU32,
    pub jiggler_pattern: Mutex<JigglerPattern>,
    pub ozone_anchor_ready: AtomicBool,
    pub ozone_wait_for_click_anchor: AtomicBool,
    pub ozone_center_x: AtomicI32,
    pub ozone_center_y: AtomicI32,
    pub hotkeys: Mutex<RuntimeHotkeys>,
    pub active_mode: StdMutex<String>,
    pub hotkeys_suspended: AtomicBool,
    pub toggle_hotkey_press_state: StdMutex<Option<ToggleHotkeyPressState>>,

    pub mouse_button: Mutex<MouseButton>,
    pub click_mode: Mutex<ClickMode>,
    pub click_type: Mutex<ClickType>,
    pub hold_duration: AtomicU32,
    pub hold_unit: Mutex<HoldUnit>,
    pub repeat_mode: Mutex<RepeatMode>,
    pub repeat_count: AtomicU32,
    pub repeat_unit: Mutex<RepeatUnit>,
    pub position_mode: Mutex<PositionMode>,
    pub coord_x: AtomicI32,
    pub coord_y: AtomicI32,
    pub variation_ms: AtomicU32,

    pub keyboard_key: Mutex<String>,
    pub keyboard_modifiers: Mutex<KeyboardModifier>,
    pub kb_click_mode: Mutex<ClickMode>,
    pub kb_hold_duration: AtomicU32,
    pub kb_hold_unit: Mutex<HoldUnit>,
    pub kb_repeat_mode: Mutex<RepeatMode>,
    pub kb_repeat_count: AtomicU32,
    pub kb_repeat_unit: Mutex<RepeatUnit>,
    pub kb_is_running: AtomicBool,
    pub kb_cps: AtomicU32,
    pub kb_interval_ms: AtomicU32,
    pub kb_variation_ms: AtomicU32,

    #[cfg(target_os = "linux")]
    pub keyboard_uinput_device: Arc<Mutex<Option<VirtualDevice>>>,

    #[cfg(target_os = "linux")]
    pub uinput_device: Arc<Mutex<Option<VirtualDevice>>>,

    pub macro_engine: MacroEngineState,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            is_running: AtomicBool::new(false),
            is_main_focused: AtomicBool::new(true),
            is_cps_test_focused: AtomicBool::new(false),
            is_jiggler_active: AtomicBool::new(false),
            minimize_to_tray: AtomicBool::new(false),
            is_quitting: AtomicBool::new(false),
            startup_enabled: StdMutex::new(None),
            stop_on_custom_position_move: AtomicBool::new(true),
            acrylic_enabled: AtomicBool::new(false),
            cps: AtomicU32::new(10),
            mouse_interval_us: AtomicU64::new(100_000),
            jiggler_distance: AtomicU32::new(20),
            jiggler_interval: AtomicU32::new(30_000),
            jiggler_pattern: Mutex::new(JigglerPattern::Random),
            ozone_anchor_ready: AtomicBool::new(false),
            ozone_wait_for_click_anchor: AtomicBool::new(false),
            ozone_center_x: AtomicI32::new(0),
            ozone_center_y: AtomicI32::new(0),
            hotkeys: Mutex::new(RuntimeHotkeys::default()),
            active_mode: StdMutex::new("mouse".to_string()),
            hotkeys_suspended: AtomicBool::new(false),
            toggle_hotkey_press_state: StdMutex::new(None),

            mouse_button: Mutex::new(MouseButton::Left),
            click_mode: Mutex::new(ClickMode::Press),
            click_type: Mutex::new(ClickType::Single),
            hold_duration: AtomicU32::new(100),
            hold_unit: Mutex::new(HoldUnit::Milliseconds),
            repeat_mode: Mutex::new(RepeatMode::Infinite),
            repeat_count: AtomicU32::new(10),
            repeat_unit: Mutex::new(RepeatUnit::Times),
            position_mode: Mutex::new(PositionMode::Current),
            coord_x: AtomicI32::new(841),
            coord_y: AtomicI32::new(425),
            variation_ms: AtomicU32::new(0),

            keyboard_key: Mutex::new("a".to_string()),
            keyboard_modifiers: Mutex::new(KeyboardModifier::None),
            kb_click_mode: Mutex::new(ClickMode::Press),
            kb_hold_duration: AtomicU32::new(100),
            kb_hold_unit: Mutex::new(HoldUnit::Milliseconds),
            kb_repeat_mode: Mutex::new(RepeatMode::Infinite),
            kb_repeat_count: AtomicU32::new(10),
            kb_repeat_unit: Mutex::new(RepeatUnit::Times),
            kb_is_running: AtomicBool::new(false),
            kb_cps: AtomicU32::new(10),
            kb_interval_ms: AtomicU32::new(100),
            kb_variation_ms: AtomicU32::new(0),

            #[cfg(target_os = "linux")]
            keyboard_uinput_device: Arc::new(Mutex::new(None)),

            #[cfg(target_os = "linux")]
            uinput_device: Arc::new(Mutex::new(None)),

            macro_engine: MacroEngineState::default(),
        }
    }
}

pub fn compute_actual_cps(clicks: u32, elapsed: std::time::Duration) -> f64 {
    let secs = elapsed.as_secs_f64();
    if secs <= 0.05 || clicks == 0 {
        return 0.0;
    }
    ((clicks as f64 / secs) * 10.0).round() / 10.0
}

#[allow(clippy::too_many_arguments)]
pub fn emit_run_progress(
    app: &tauri::AppHandle,
    event_name: &str,
    unit: &str,
    current: u64,
    total: u64,
    remaining_secs: Option<u64>,
    clicks: u32,
    elapsed: std::time::Duration,
) {
    use tauri::Emitter;
    let _ = app.emit(
        event_name,
        serde_json::json!({
            "unit": unit,
            "current": current,
            "total": total,
            "remaining_secs": remaining_secs,
            "clicks": clicks,
            "elapsed_ms": elapsed.as_millis() as u64,
            "actual_cps": compute_actual_cps(clicks, elapsed),
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn compute_actual_cps_rounds_to_one_decimal() {
        assert_eq!(compute_actual_cps(0, Duration::from_secs(1)), 0.0);
        assert_eq!(compute_actual_cps(10, Duration::from_millis(10)), 0.0);
        assert_eq!(compute_actual_cps(15, Duration::from_secs(1)), 15.0);
        assert_eq!(compute_actual_cps(25, Duration::from_millis(2000)), 12.5);
    }
}
