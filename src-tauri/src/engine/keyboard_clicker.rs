use crate::engine::state::{AppState, ClickMode, HoldUnit, RepeatMode, RepeatUnit};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
const WINDOWS_MAX_TOTAL_CPS: u32 = 650;

#[cfg(not(target_os = "linux"))]
use enigo::{Direction, Enigo, Key as KeyCode, Keyboard, Settings};

#[cfg(not(target_os = "linux"))]
use crate::engine::state::KeyboardModifier;

#[cfg(target_os = "linux")]
use evdev::{EventType, InputEvent, KeyCode};

#[cfg(target_os = "linux")]
fn string_to_key(key_str: &str) -> Option<KeyCode> {
    match key_str.to_lowercase().as_str() {
        "a" => Some(KeyCode::KEY_A),
        "b" => Some(KeyCode::KEY_B),
        "c" => Some(KeyCode::KEY_C),
        "d" => Some(KeyCode::KEY_D),
        "e" => Some(KeyCode::KEY_E),
        "f" => Some(KeyCode::KEY_F),
        "g" => Some(KeyCode::KEY_G),
        "h" => Some(KeyCode::KEY_H),
        "i" => Some(KeyCode::KEY_I),
        "j" => Some(KeyCode::KEY_J),
        "k" => Some(KeyCode::KEY_K),
        "l" => Some(KeyCode::KEY_L),
        "m" => Some(KeyCode::KEY_M),
        "n" => Some(KeyCode::KEY_N),
        "o" => Some(KeyCode::KEY_O),
        "p" => Some(KeyCode::KEY_P),
        "q" => Some(KeyCode::KEY_Q),
        "r" => Some(KeyCode::KEY_R),
        "s" => Some(KeyCode::KEY_S),
        "t" => Some(KeyCode::KEY_T),
        "u" => Some(KeyCode::KEY_U),
        "v" => Some(KeyCode::KEY_V),
        "w" => Some(KeyCode::KEY_W),
        "x" => Some(KeyCode::KEY_X),
        "y" => Some(KeyCode::KEY_Y),
        "z" => Some(KeyCode::KEY_Z),

        "0" => Some(KeyCode::KEY_0),
        "1" => Some(KeyCode::KEY_1),
        "2" => Some(KeyCode::KEY_2),
        "3" => Some(KeyCode::KEY_3),
        "4" => Some(KeyCode::KEY_4),
        "5" => Some(KeyCode::KEY_5),
        "6" => Some(KeyCode::KEY_6),
        "7" => Some(KeyCode::KEY_7),
        "8" => Some(KeyCode::KEY_8),
        "9" => Some(KeyCode::KEY_9),

        "f1" => Some(KeyCode::KEY_F1),
        "f2" => Some(KeyCode::KEY_F2),
        "f3" => Some(KeyCode::KEY_F3),
        "f4" => Some(KeyCode::KEY_F4),
        "f5" => Some(KeyCode::KEY_F5),
        "f6" => Some(KeyCode::KEY_F6),
        "f7" => Some(KeyCode::KEY_F7),
        "f8" => Some(KeyCode::KEY_F8),
        "f9" => Some(KeyCode::KEY_F9),
        "f10" => Some(KeyCode::KEY_F10),
        "f11" => Some(KeyCode::KEY_F11),
        "f12" => Some(KeyCode::KEY_F12),

        "escape" | "esc" => Some(KeyCode::KEY_ESC),
        "space" => Some(KeyCode::KEY_SPACE),
        "enter" | "return" => Some(KeyCode::KEY_ENTER),
        "tab" => Some(KeyCode::KEY_TAB),
        "backspace" | "back" => Some(KeyCode::KEY_BACKSPACE),
        "delete" | "del" => Some(KeyCode::KEY_DELETE),
        "insert" | "ins" => Some(KeyCode::KEY_INSERT),
        "home" => Some(KeyCode::KEY_HOME),
        "end" => Some(KeyCode::KEY_END),
        "pageup" | "page_up" | "pgup" => Some(KeyCode::KEY_PAGEUP),
        "pagedown" | "page_down" | "pgdn" => Some(KeyCode::KEY_PAGEDOWN),

        "arrowup" | "up" => Some(KeyCode::KEY_UP),
        "arrowdown" | "down" => Some(KeyCode::KEY_DOWN),
        "arrowleft" | "left" => Some(KeyCode::KEY_LEFT),
        "arrowright" | "right" => Some(KeyCode::KEY_RIGHT),

        "grave" | "`" => Some(KeyCode::KEY_GRAVE),
        "minus" | "-" => Some(KeyCode::KEY_MINUS),
        "equal" | "=" => Some(KeyCode::KEY_EQUAL),
        "leftbrace" | "[" => Some(KeyCode::KEY_LEFTBRACE),
        "rightbrace" | "]" => Some(KeyCode::KEY_RIGHTBRACE),
        "backslash" | "\\" => Some(KeyCode::KEY_BACKSLASH),
        "semicolon" | ";" => Some(KeyCode::KEY_SEMICOLON),
        "apostrophe" | "'" => Some(KeyCode::KEY_APOSTROPHE),
        "comma" | "," => Some(KeyCode::KEY_COMMA),
        "dot" | "." => Some(KeyCode::KEY_DOT),
        "slash" | "/" => Some(KeyCode::KEY_SLASH),

        "kp0" => Some(KeyCode::KEY_KP0),
        "kp1" => Some(KeyCode::KEY_KP1),
        "kp2" => Some(KeyCode::KEY_KP2),
        "kp3" => Some(KeyCode::KEY_KP3),
        "kp4" => Some(KeyCode::KEY_KP4),
        "kp5" => Some(KeyCode::KEY_KP5),
        "kp6" => Some(KeyCode::KEY_KP6),
        "kp7" => Some(KeyCode::KEY_KP7),
        "kp8" => Some(KeyCode::KEY_KP8),
        "kp9" => Some(KeyCode::KEY_KP9),
        "kpenter" | "numpad_enter" => Some(KeyCode::KEY_KPENTER),
        "kpplus" | "kp+" | "numpad_+" => Some(KeyCode::KEY_KPPLUS),
        "kpminus" | "kp-" | "numpad_-" => Some(KeyCode::KEY_KPMINUS),
        "kpasterisk" | "kp*" | "numpad_*" => Some(KeyCode::KEY_KPASTERISK),
        "kpdot" | "kp." | "numpad_." => Some(KeyCode::KEY_KPDOT),
        "kpslash" | "kp/" | "numpad_/" => Some(KeyCode::KEY_KPSLASH),
        "numlock" | "num_lock" => Some(KeyCode::KEY_NUMLOCK),

        "capslock" | "caps" => Some(KeyCode::KEY_CAPSLOCK),

        "ctrl" | "control" => Some(KeyCode::KEY_LEFTCTRL),
        "shift" => Some(KeyCode::KEY_LEFTSHIFT),
        "alt" => Some(KeyCode::KEY_LEFTALT),
        "win" | "meta" | "super" => Some(KeyCode::KEY_LEFTMETA),
        _ => None,
    }
}

#[cfg(not(target_os = "linux"))]
fn string_to_enigo_key(key_str: &str) -> KeyCode {
    match key_str.to_lowercase().as_str() {
        "a" => KeyCode::A,
        "b" => KeyCode::B,
        "c" => KeyCode::C,
        "d" => KeyCode::D,
        "e" => KeyCode::E,
        "f" => KeyCode::F,
        "g" => KeyCode::G,
        "h" => KeyCode::H,
        "i" => KeyCode::I,
        "j" => KeyCode::J,
        "k" => KeyCode::K,
        "l" => KeyCode::L,
        "m" => KeyCode::M,
        "n" => KeyCode::N,
        "o" => KeyCode::O,
        "p" => KeyCode::P,
        "q" => KeyCode::Q,
        "r" => KeyCode::R,
        "s" => KeyCode::S,
        "t" => KeyCode::T,
        "u" => KeyCode::U,
        "v" => KeyCode::V,
        "w" => KeyCode::W,
        "x" => KeyCode::X,
        "y" => KeyCode::Y,
        "z" => KeyCode::Z,
        "0" => KeyCode::Unicode('0'),
        "1" => KeyCode::Unicode('1'),
        "2" => KeyCode::Unicode('2'),
        "3" => KeyCode::Unicode('3'),
        "4" => KeyCode::Unicode('4'),
        "5" => KeyCode::Unicode('5'),
        "6" => KeyCode::Unicode('6'),
        "7" => KeyCode::Unicode('7'),
        "8" => KeyCode::Unicode('8'),
        "9" => KeyCode::Unicode('9'),
        "f1" => KeyCode::F1,
        "f2" => KeyCode::F2,
        "f3" => KeyCode::F3,
        "f4" => KeyCode::F4,
        "f5" => KeyCode::F5,
        "f6" => KeyCode::F6,
        "f7" => KeyCode::F7,
        "f8" => KeyCode::F8,
        "f9" => KeyCode::F9,
        "f10" => KeyCode::F10,
        "f11" => KeyCode::F11,
        "f12" => KeyCode::F12,
        "escape" | "esc" => KeyCode::Escape,
        "space" => KeyCode::Space,
        "enter" | "return" => KeyCode::Return,
        "tab" => KeyCode::Tab,
        "backspace" | "back" => KeyCode::Backspace,
        "delete" | "del" => KeyCode::Delete,
        "insert" | "ins" => KeyCode::Insert,
        "home" => KeyCode::Home,
        "end" => KeyCode::End,
        "pageup" | "page_up" | "pgup" => KeyCode::PageUp,
        "pagedown" | "page_down" | "pgdn" => KeyCode::PageDown,
        "arrowup" | "up" => KeyCode::UpArrow,
        "arrowdown" | "down" => KeyCode::DownArrow,
        "arrowleft" | "left" => KeyCode::LeftArrow,
        "arrowright" | "right" => KeyCode::RightArrow,
        "capslock" | "caps" => KeyCode::CapsLock,
        "kp0" | "numpad0" => KeyCode::Num0,
        "kp1" | "numpad1" => KeyCode::Num1,
        "kp2" | "numpad2" => KeyCode::Num2,
        "kp3" | "numpad3" => KeyCode::Num3,
        "kp4" | "numpad4" => KeyCode::Num4,
        "kp5" | "numpad5" => KeyCode::Num5,
        "kp6" | "numpad6" => KeyCode::Num6,
        "kp7" | "numpad7" => KeyCode::Num7,
        "kp8" | "numpad8" => KeyCode::Num8,
        "kp9" | "numpad9" => KeyCode::Num9,
        "kpdot" => KeyCode::Unicode('.'),
        "kpslash" => KeyCode::Unicode('/'),
        "kpasterisk" => KeyCode::Unicode('*'),
        "kpminus" => KeyCode::Unicode('-'),
        "kpplus" => KeyCode::Unicode('+'),
        "kpenter" => KeyCode::Return,
        "ctrl" | "control" => KeyCode::Control,
        "shift" => KeyCode::Shift,
        "alt" => KeyCode::Alt,
        "win" | "meta" | "super" => KeyCode::Meta,
        _ => KeyCode::Unicode(key_str.chars().next().unwrap_or(' ')),
    }
}

#[cfg(not(target_os = "linux"))]
fn modifier_to_enigo_keys(modifier: KeyboardModifier) -> Vec<KeyCode> {
    let mut keys = Vec::new();

    if modifier.has_ctrl() {
        keys.push(KeyCode::Control);
    }
    if modifier.has_alt() {
        keys.push(KeyCode::Alt);
    }
    if modifier.has_shift() {
        keys.push(KeyCode::Shift);
    }
    if modifier.has_win() {
        keys.push(KeyCode::Meta);
    }

    keys
}

#[cfg(target_os = "windows")]
fn windows_letter_scan(key_str: &str) -> Option<u16> {
    let mut chars = key_str.chars();
    let ch = chars.next()?.to_ascii_lowercase();
    if chars.next().is_some() {
        return None;
    }

    match ch {
        'a' => Some(0x1E),
        'b' => Some(0x30),
        'c' => Some(0x2E),
        'd' => Some(0x20),
        'e' => Some(0x12),
        'f' => Some(0x21),
        'g' => Some(0x22),
        'h' => Some(0x23),
        'i' => Some(0x17),
        'j' => Some(0x24),
        'k' => Some(0x25),
        'l' => Some(0x26),
        'm' => Some(0x32),
        'n' => Some(0x31),
        'o' => Some(0x18),
        'p' => Some(0x19),
        'q' => Some(0x10),
        'r' => Some(0x13),
        's' => Some(0x1F),
        't' => Some(0x14),
        'u' => Some(0x16),
        'v' => Some(0x2F),
        'w' => Some(0x11),
        'x' => Some(0x2D),
        'y' => Some(0x15),
        'z' => Some(0x2C),
        _ => None,
    }
}

#[cfg(target_os = "windows")]
fn enigo_press_key(enigo: &mut Enigo, key_str: &str, key: KeyCode, direction: Direction) {
    if let Some(scan) = windows_letter_scan(key_str) {
        let _ = enigo.raw(scan, direction);
    } else {
        let _ = enigo.key(key, direction);
    }
}

#[cfg(all(not(target_os = "linux"), not(target_os = "windows")))]
fn enigo_press_key(enigo: &mut Enigo, _key_str: &str, key: KeyCode, direction: Direction) {
    let _ = enigo.key(key, direction);
}

#[cfg(target_os = "linux")]
async fn perform_keyboard_press(device: &mut evdev::uinput::VirtualDevice, state: &AppState) {
    let key_str = state.keyboard_key.lock().await.clone();
    let modifiers = *state.keyboard_modifiers.lock().await;
    let mode = *state.kb_click_mode.lock().await;

    let key = (!key_str.trim().is_empty())
        .then(|| string_to_key(&key_str))
        .flatten();
    let modifier_keys = modifiers.to_keys();

    if key.is_none() && modifier_keys.is_empty() {
        return;
    }

    match mode {
        ClickMode::Press => {
            for &mod_key in &modifier_keys {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, mod_key.0, 1),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }

            if let Some(key) = key {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, key.0, 1),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                    InputEvent::new(EventType::KEY.0, key.0, 0),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }

            for &mod_key in modifier_keys.iter().rev() {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, mod_key.0, 0),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }
        }
        ClickMode::Hold => {
            let hold_duration = state.kb_hold_duration.load(Ordering::SeqCst);
            let unit = *state.kb_hold_unit.lock().await;
            let duration_ms = match unit {
                HoldUnit::Milliseconds => hold_duration,
                HoldUnit::Seconds => hold_duration * 1000,
            };

            for &mod_key in &modifier_keys {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, mod_key.0, 1),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }

            if let Some(key) = key {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, key.0, 1),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }

            wait_interval(
                (duration_ms as u64).saturating_mul(1000),
                &state.kb_is_running,
            )
            .await;

            if let Some(key) = key {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, key.0, 0),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }

            for &mod_key in modifier_keys.iter().rev() {
                let _ = device.emit(&[
                    InputEvent::new(EventType::KEY.0, mod_key.0, 0),
                    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0),
                ]);
            }
        }
    }
}

async fn wait_interval(interval_us: u64, running: &std::sync::atomic::AtomicBool) {
    if interval_us == 0 {
        return;
    }

    if interval_us >= 20_000 {
        let target = std::time::Instant::now() + std::time::Duration::from_micros(interval_us);
        while running.load(Ordering::SeqCst) {
            let Some(remaining) = target.checked_duration_since(std::time::Instant::now()) else {
                break;
            };
            let chunk = remaining.min(std::time::Duration::from_millis(100));
            tokio::time::sleep(chunk).await;
        }
        return;
    }

    #[cfg(target_os = "windows")]
    {
        let target = std::time::Instant::now() + std::time::Duration::from_micros(interval_us);
        while running.load(Ordering::SeqCst) {
            let Some(remaining) = target.checked_duration_since(std::time::Instant::now()) else {
                break;
            };
            if remaining > std::time::Duration::from_micros(250) {
                std::thread::yield_now();
            } else {
                std::hint::spin_loop();
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if interval_us < 1000 {
            std::thread::sleep(std::time::Duration::from_micros(interval_us));
        } else {
            tokio::time::sleep(tokio::time::Duration::from_micros(interval_us)).await;
        }
    }
}

pub async fn keyboard_clicker_task(state: Arc<AppState>, app: AppHandle) {
    #[cfg(not(target_os = "linux"))]
    let mut enigo = Enigo::new(&Settings::default()).expect("Enigo init failed");

    let mut click_count: u32 = 0;
    let mut start_time = std::time::Instant::now();
    let mut last_progress_emit = std::time::Instant::now() - std::time::Duration::from_millis(200);

    loop {
        if state.kb_is_running.load(Ordering::SeqCst) {
            if state.is_main_focused.load(Ordering::SeqCst)
                && !state.is_cps_test_focused.load(Ordering::SeqCst)
            {
                if click_count == 0 {
                    start_time = std::time::Instant::now();
                }
                tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;
                continue;
            }

            let step_started = std::time::Instant::now();
            let repeat_mode = *state.kb_repeat_mode.lock().await;
            if repeat_mode == RepeatMode::Finite {
                let repeat_count = state.kb_repeat_count.load(Ordering::SeqCst);
                let repeat_unit = *state.kb_repeat_unit.lock().await;

                match repeat_unit {
                    RepeatUnit::Times => {
                        if click_count >= repeat_count {
                            state.kb_is_running.store(false, Ordering::SeqCst);
                            let _ = app.emit(
                                "keyboard-status-changed",
                                serde_json::json!({ "running": false }),
                            );
                            let _ = app
                                .emit("keyboard-completed", serde_json::json!({ "unit": "times" }));
                            click_count = 0;
                            continue;
                        }
                    }
                    RepeatUnit::Seconds => {
                        let elapsed = start_time.elapsed().as_secs();
                        if elapsed >= repeat_count as u64 {
                            state.kb_is_running.store(false, Ordering::SeqCst);
                            let _ = app.emit(
                                "keyboard-status-changed",
                                serde_json::json!({ "running": false }),
                            );
                            let _ = app.emit(
                                "keyboard-completed",
                                serde_json::json!({ "unit": "seconds" }),
                            );
                            start_time = std::time::Instant::now();
                            continue;
                        }
                        if last_progress_emit.elapsed().as_millis() >= 200 {
                            last_progress_emit = std::time::Instant::now();
                            let remaining = (repeat_count as u64).saturating_sub(elapsed);
                            crate::engine::state::emit_run_progress(
                                &app,
                                "keyboard-progress",
                                "seconds",
                                elapsed,
                                repeat_count as u64,
                                Some(remaining),
                                click_count,
                                start_time.elapsed(),
                            );
                        }
                    }
                }
            }

            let interval_ms = state.kb_interval_ms.load(Ordering::SeqCst);

            let interval_us = if interval_ms == 0 {
                200
            } else {
                (interval_ms as u64 * 1000).max(200).min(u32::MAX as u64) as u32
            };

            let variation_ms = state.kb_variation_ms.load(Ordering::SeqCst);
            let final_interval_us = if variation_ms > 0 {
                use rand::Rng;
                let mut rng = rand::thread_rng();
                let variation_us = rng.gen_range(0..=variation_ms * 1000) as u64;

                if rng.gen_bool(0.5) {
                    (interval_us as u64 + variation_us) as u32
                } else {
                    (interval_us as u64).saturating_sub(variation_us) as u32
                }
            } else {
                interval_us
            };

            #[cfg(target_os = "windows")]
            let final_interval_us = {
                let mut final_interval_us = final_interval_us;
                let min_interval_us = 1_000_000u32 / WINDOWS_MAX_TOTAL_CPS;
                final_interval_us = final_interval_us.max(min_interval_us);
                final_interval_us
            };

            #[cfg(target_os = "linux")]
            {
                let mut device_guard = state.keyboard_uinput_device.lock().await;
                if let Some(ref mut device) = *device_guard {
                    perform_keyboard_press(device, &state).await;
                } else {
                    drop(device_guard);
                    let mut dg = state.keyboard_uinput_device.lock().await;
                    *dg = crate::engine::uinput::setup_keyboard_uinput();
                    if let Some(ref mut device) = *dg {
                        perform_keyboard_press(device, &state).await;
                    }
                }
            }

            #[cfg(not(target_os = "linux"))]
            {
                perform_keyboard_press(&mut enigo, &state).await;
            }

            click_count = click_count.saturating_add(1);

            if repeat_mode == RepeatMode::Finite {
                let repeat_unit = *state.kb_repeat_unit.lock().await;
                if repeat_unit == RepeatUnit::Times {
                    let repeat_count = state.kb_repeat_count.load(Ordering::SeqCst);
                    if last_progress_emit.elapsed().as_millis() >= 100
                        || click_count >= repeat_count
                    {
                        last_progress_emit = std::time::Instant::now();
                        let elapsed = start_time.elapsed();
                        let remaining_secs = if click_count > 0 && repeat_count > click_count {
                            let secs_per_click = elapsed.as_secs_f64() / click_count as f64;
                            Some(
                                (secs_per_click * (repeat_count - click_count) as f64).ceil()
                                    as u64,
                            )
                        } else {
                            Some(0)
                        };
                        crate::engine::state::emit_run_progress(
                            &app,
                            "keyboard-progress",
                            "times",
                            click_count as u64,
                            repeat_count as u64,
                            remaining_secs,
                            click_count,
                            elapsed,
                        );
                    }
                }
            } else if last_progress_emit.elapsed().as_millis() >= 200 || click_count == 1 {
                last_progress_emit = std::time::Instant::now();
                let elapsed = start_time.elapsed();
                crate::engine::state::emit_run_progress(
                    &app,
                    "keyboard-progress",
                    "infinite",
                    click_count as u64,
                    0,
                    None,
                    click_count,
                    elapsed,
                );
            }

            let remaining_wait_us = (final_interval_us as u64)
                .saturating_sub(step_started.elapsed().as_micros() as u64);
            wait_interval(remaining_wait_us, &state.kb_is_running).await;
        } else {
            click_count = 0;
            start_time = std::time::Instant::now();
            tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;
        }
    }
}

#[cfg(not(target_os = "linux"))]
async fn perform_keyboard_press(enigo: &mut Enigo, state: &AppState) {
    let key_str = state.keyboard_key.lock().await.clone();
    let modifiers = *state.keyboard_modifiers.lock().await;
    let mode = *state.kb_click_mode.lock().await;

    let key = (!key_str.trim().is_empty()).then(|| string_to_enigo_key(&key_str));
    let enigo_mod_keys = modifier_to_enigo_keys(modifiers);

    if key.is_none() && enigo_mod_keys.is_empty() {
        return;
    }

    match mode {
        ClickMode::Press => {
            for &mod_key in &enigo_mod_keys {
                let _ = enigo.key(mod_key, Direction::Press);
            }

            if let Some(key) = key {
                enigo_press_key(enigo, &key_str, key, Direction::Click);
            }

            for &mod_key in enigo_mod_keys.iter().rev() {
                let _ = enigo.key(mod_key, Direction::Release);
            }
        }
        ClickMode::Hold => {
            let hold_duration = state.kb_hold_duration.load(Ordering::SeqCst);
            let unit = *state.kb_hold_unit.lock().await;
            let duration_ms = match unit {
                HoldUnit::Milliseconds => hold_duration,
                HoldUnit::Seconds => hold_duration * 1000,
            };

            for &mod_key in &enigo_mod_keys {
                let _ = enigo.key(mod_key, Direction::Press);
            }

            if let Some(key) = key {
                enigo_press_key(enigo, &key_str, key, Direction::Press);
            }

            wait_interval(
                (duration_ms as u64).saturating_mul(1000),
                &state.kb_is_running,
            )
            .await;

            if let Some(key) = key {
                enigo_press_key(enigo, &key_str, key, Direction::Release);
            }

            for &mod_key in enigo_mod_keys.iter().rev() {
                let _ = enigo.key(mod_key, Direction::Release);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_key_mapping_covers_ui_keys() {
        for key in [
            "a",
            "z",
            "0",
            "9",
            "f1",
            "f12",
            "escape",
            "space",
            "enter",
            "tab",
            "backspace",
            "delete",
            "insert",
            "home",
            "end",
            "pageup",
            "pagedown",
            "up",
            "down",
            "left",
            "right",
            "grave",
            "minus",
            "equal",
            "leftbrace",
            "rightbrace",
            "backslash",
            "semicolon",
            "apostrophe",
            "comma",
            "dot",
            "slash",
            "kp0",
            "kp9",
            "kpenter",
            "kpplus",
            "kpminus",
            "kpasterisk",
            "kpdot",
            "kpslash",
            "numlock",
            "capslock",
            "ctrl",
            "shift",
            "alt",
            "win",
        ] {
            assert!(
                string_to_key(key).is_some(),
                "{key} should map to an evdev key"
            );
        }
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn modifier_keys_use_runtime_order() {
        assert_eq!(
            modifier_to_enigo_keys(KeyboardModifier::CtrlShiftAltWin),
            vec![
                KeyCode::Control,
                KeyCode::Alt,
                KeyCode::Shift,
                KeyCode::Meta
            ]
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_letters_use_physical_scan_codes() {
        assert_eq!(windows_letter_scan("f"), Some(0x21));
        assert_eq!(windows_letter_scan("F"), Some(0x21));
        assert_eq!(windows_letter_scan("f1"), None);
    }
}
