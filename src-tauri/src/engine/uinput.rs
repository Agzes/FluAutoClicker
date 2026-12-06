#[cfg(target_os = "linux")]
use enigo::{Enigo, Mouse, Settings};
#[cfg(target_os = "linux")]
use evdev::uinput::VirtualDevice;
#[cfg(target_os = "linux")]
use evdev::{AbsInfo, AbsoluteAxisCode, AttributeSet, KeyCode, RelativeAxisCode, UinputAbsSetup};

#[cfg(target_os = "linux")]
pub const UINPUT_ABS_MAX: i32 = 32767;

#[cfg(target_os = "linux")]
pub fn scale_screen_coords_to_uinput(
    x: i32,
    y: i32,
    screen_width: i32,
    screen_height: i32,
) -> (i32, i32) {
    let max_x = (screen_width.max(2) - 1) as i64;
    let max_y = (screen_height.max(2) - 1) as i64;
    let abs_x = ((x as i64 * UINPUT_ABS_MAX as i64) / max_x).clamp(0, UINPUT_ABS_MAX as i64) as i32;
    let abs_y = ((y as i64 * UINPUT_ABS_MAX as i64) / max_y).clamp(0, UINPUT_ABS_MAX as i64) as i32;
    (abs_x, abs_y)
}

#[cfg(target_os = "linux")]
pub fn scale_cursor_to_uinput(x: i32, y: i32) -> (i32, i32) {
    let (width, height) = Enigo::new(&Settings::default())
        .ok()
        .and_then(|enigo| enigo.main_display().ok())
        .filter(|(w, h)| *w > 1 && *h > 1)
        .unwrap_or((1920, 1080));
    scale_screen_coords_to_uinput(x, y, width, height)
}

#[cfg(target_os = "linux")]
pub fn setup_uinput() -> Option<VirtualDevice> {
    let mut keys = AttributeSet::<KeyCode>::new();
    keys.insert(KeyCode::BTN_LEFT);
    keys.insert(KeyCode::BTN_RIGHT);
    keys.insert(KeyCode::BTN_MIDDLE);
    keys.insert(KeyCode::BTN_SIDE);
    keys.insert(KeyCode::BTN_EXTRA);

    let mut rels = AttributeSet::<RelativeAxisCode>::new();
    rels.insert(RelativeAxisCode::REL_X);
    rels.insert(RelativeAxisCode::REL_Y);
    rels.insert(RelativeAxisCode::REL_WHEEL);

    let abs_info = AbsInfo::new(0, 0, 32767, 0, 0, 0);
    let abs_x = UinputAbsSetup::new(AbsoluteAxisCode::ABS_X, abs_info);
    let abs_y = UinputAbsSetup::new(AbsoluteAxisCode::ABS_Y, abs_info);

    VirtualDevice::builder()
        .ok()?
        .name("FluAutoClicker Virtual Mouse")
        .with_keys(&keys)
        .ok()?
        .with_absolute_axis(&abs_x)
        .ok()?
        .with_absolute_axis(&abs_y)
        .ok()?
        .with_relative_axes(&rels)
        .ok()?
        .build()
        .ok()
}

#[cfg(target_os = "linux")]
pub fn setup_keyboard_uinput() -> Option<VirtualDevice> {
    let mut keys = AttributeSet::<KeyCode>::new();

    for key in [
        KeyCode::KEY_F1,
        KeyCode::KEY_F2,
        KeyCode::KEY_F3,
        KeyCode::KEY_F4,
        KeyCode::KEY_F5,
        KeyCode::KEY_F6,
        KeyCode::KEY_F7,
        KeyCode::KEY_F8,
        KeyCode::KEY_F9,
        KeyCode::KEY_F10,
        KeyCode::KEY_F11,
        KeyCode::KEY_F12,
        KeyCode::KEY_ESC,
        KeyCode::KEY_0,
        KeyCode::KEY_1,
        KeyCode::KEY_2,
        KeyCode::KEY_3,
        KeyCode::KEY_4,
        KeyCode::KEY_5,
        KeyCode::KEY_6,
        KeyCode::KEY_7,
        KeyCode::KEY_8,
        KeyCode::KEY_9,
        KeyCode::KEY_A,
        KeyCode::KEY_B,
        KeyCode::KEY_C,
        KeyCode::KEY_D,
        KeyCode::KEY_E,
        KeyCode::KEY_F,
        KeyCode::KEY_G,
        KeyCode::KEY_H,
        KeyCode::KEY_I,
        KeyCode::KEY_J,
        KeyCode::KEY_K,
        KeyCode::KEY_L,
        KeyCode::KEY_M,
        KeyCode::KEY_N,
        KeyCode::KEY_O,
        KeyCode::KEY_P,
        KeyCode::KEY_Q,
        KeyCode::KEY_R,
        KeyCode::KEY_S,
        KeyCode::KEY_T,
        KeyCode::KEY_U,
        KeyCode::KEY_V,
        KeyCode::KEY_W,
        KeyCode::KEY_X,
        KeyCode::KEY_Y,
        KeyCode::KEY_Z,
        KeyCode::KEY_LEFTCTRL,
        KeyCode::KEY_RIGHTCTRL,
        KeyCode::KEY_LEFTSHIFT,
        KeyCode::KEY_RIGHTSHIFT,
        KeyCode::KEY_LEFTALT,
        KeyCode::KEY_RIGHTALT,
        KeyCode::KEY_LEFTMETA,
        KeyCode::KEY_RIGHTMETA,
        KeyCode::KEY_SPACE,
        KeyCode::KEY_ENTER,
        KeyCode::KEY_TAB,
        KeyCode::KEY_BACKSPACE,
        KeyCode::KEY_DELETE,
        KeyCode::KEY_INSERT,
        KeyCode::KEY_HOME,
        KeyCode::KEY_END,
        KeyCode::KEY_PAGEUP,
        KeyCode::KEY_PAGEDOWN,
        KeyCode::KEY_UP,
        KeyCode::KEY_DOWN,
        KeyCode::KEY_LEFT,
        KeyCode::KEY_RIGHT,
        KeyCode::KEY_KP0,
        KeyCode::KEY_KP1,
        KeyCode::KEY_KP2,
        KeyCode::KEY_KP3,
        KeyCode::KEY_KP4,
        KeyCode::KEY_KP5,
        KeyCode::KEY_KP6,
        KeyCode::KEY_KP7,
        KeyCode::KEY_KP8,
        KeyCode::KEY_KP9,
        KeyCode::KEY_KPENTER,
        KeyCode::KEY_KPPLUS,
        KeyCode::KEY_KPMINUS,
        KeyCode::KEY_KPASTERISK,
        KeyCode::KEY_KPDOT,
        KeyCode::KEY_KPSLASH,
        KeyCode::KEY_NUMLOCK,
        KeyCode::KEY_CAPSLOCK,
        KeyCode::KEY_GRAVE,
        KeyCode::KEY_MINUS,
        KeyCode::KEY_EQUAL,
        KeyCode::KEY_LEFTBRACE,
        KeyCode::KEY_RIGHTBRACE,
        KeyCode::KEY_BACKSLASH,
        KeyCode::KEY_SEMICOLON,
        KeyCode::KEY_APOSTROPHE,
        KeyCode::KEY_COMMA,
        KeyCode::KEY_DOT,
        KeyCode::KEY_SLASH,
    ] {
        keys.insert(key);
    }

    VirtualDevice::builder()
        .ok()?
        .name("FluAutoClicker Virtual Keyboard")
        .with_keys(&keys)
        .ok()?
        .build()
        .ok()
}
