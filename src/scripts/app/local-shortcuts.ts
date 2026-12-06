import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

type RuntimeHotkeys = {
    toggle_start_stop: string;
    pick_position: string;
    toggle_macro_recording: string;
    panic_stop: string;
};

const MODIFIER_KEYS = new Set(["control", "shift", "alt", "meta"]);

const CODE_TO_SHORTCUT: Record<string, string> = {
    Space: "Space",
    Tab: "Tab",
    Enter: "Enter",
    Escape: "Escape",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    ArrowUp: "ArrowUp",
    ArrowDown: "ArrowDown",
    ArrowLeft: "ArrowLeft",
    ArrowRight: "ArrowRight",
    CapsLock: "CapsLock",
    PrintScreen: "PrintScreen",
    ScrollLock: "ScrollLock",
    Pause: "Pause",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
};

function normalizeMainKey(event: KeyboardEvent): string | null {
    const key = event.key ?? "";
    if (!key || key === "Dead") return null;

    const lower = key.toLowerCase();
    if (MODIFIER_KEYS.has(lower)) {
        return null;
    }

    const code = event.code ?? "";
    if (/^Key[A-Z]$/i.test(code)) return code.slice(3).toUpperCase();
    if (/^Digit[0-9]$/i.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(code)) return code.toUpperCase();
    if (/^Numpad[0-9]$/i.test(code)) return code;
    if (code.startsWith("Numpad")) return code;
    if (CODE_TO_SHORTCUT[code]) return CODE_TO_SHORTCUT[code];

    if (key === " ") return "Space";
    if (key.length === 1 && /^[\x20-\x7E]$/.test(key)) return key.toUpperCase();
    return key.replace(/\s+/g, "");
}

function normalizeShortcutToken(token: string): string {
    const trimmed = token.trim();
    const lower = trimmed.toLowerCase();
    if (lower === "ctrl" || lower === "control" || lower === "commandorcontrol") {
        return "Ctrl";
    }
    if (lower === "shift") return "Shift";
    if (lower === "alt" || lower === "option") return "Alt";
    if (lower === "win" || lower === "meta" || lower === "super" || lower === "cmd" || lower === "command") {
        return "Win";
    }
    if (/^key([a-z])$/i.test(trimmed)) return trimmed.slice(3).toUpperCase();
    if (/^digit([0-9])$/i.test(trimmed)) return trimmed.slice(5);
    if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(trimmed)) return trimmed.toUpperCase();
    if (lower === "space") return "Space";
    if (trimmed.length === 1) return trimmed.toUpperCase();
    return trimmed;
}

function normalizeShortcutString(raw: string): string {
    const parts = raw
        .split("+")
        .map(normalizeShortcutToken)
        .filter(Boolean);
    const mods = new Set<string>();
    let main = "";
    for (const part of parts) {
        if (part === "Ctrl" || part === "Shift" || part === "Alt" || part === "Win") {
            mods.add(part);
        } else {
            main = part;
        }
    }
    if (!main) return "";
    const ordered: string[] = [];
    if (mods.has("Ctrl")) ordered.push("Ctrl");
    if (mods.has("Shift")) ordered.push("Shift");
    if (mods.has("Alt")) ordered.push("Alt");
    if (mods.has("Win")) ordered.push("Win");
    ordered.push(main);
    return ordered.join("+");
}

function hasModifierOrFunctionKey(normalizedShortcut: string): boolean {
    if (!normalizedShortcut) return false;
    const parts = normalizedShortcut.split("+");
    if (parts.length > 1) return true;
    return /^F([1-9]|1[0-9]|2[0-4])$/.test(parts[0] ?? "");
}

function buildShortcut(event: KeyboardEvent): string | null {
    const main = normalizeMainKey(event);
    if (!main) return null;

    const parts: string[] = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.shiftKey) parts.push("Shift");
    if (event.altKey) parts.push("Alt");
    if (event.metaKey) parts.push("Win");
    parts.push(main);
    return parts.join("+");
}

export function initLocalShortcuts() {
    let hotkeys: RuntimeHotkeys = {
        toggle_start_stop: "F6",
        pick_position: "Ctrl+P",
        toggle_macro_recording: "Ctrl+Shift+R",
        panic_stop: "Ctrl+Shift+Backspace",
    };

    const updateHotkeys = async () => {
        try {
            const fetched = await invoke<RuntimeHotkeys>("get_hotkeys");
            hotkeys = {
                toggle_start_stop: normalizeShortcutString(fetched.toggle_start_stop),
                pick_position: normalizeShortcutString(fetched.pick_position),
                toggle_macro_recording: normalizeShortcutString(fetched.toggle_macro_recording),
                panic_stop: normalizeShortcutString(fetched.panic_stop),
            };
        } catch (error) {
            console.error("Failed to fetch hotkeys for local intercept", error);
        }
    };

    void updateHotkeys();

    void listen("settings-applied", () => {
        void updateHotkeys();
    });

    void listen("hotkeys-updated", () => {
        void updateHotkeys();
    });

    const isCapturing = (): boolean => {
        if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA") {
            return true;
        }
        if (document.querySelector(".listening") || document.querySelector(".kb-record-btn.running")) {
            return true;
        }
        return false;
    };

    window.addEventListener("keydown", (event) => {
        if (isCapturing()) return;

        const shortcut = buildShortcut(event);
        if (!shortcut || !hasModifierOrFunctionKey(shortcut)) return;

        if (shortcut === hotkeys.toggle_start_stop) {
            event.preventDefault();
            event.stopPropagation();
            document.getElementById("start-btn")?.click();
        } else if (shortcut === hotkeys.toggle_macro_recording) {
            event.preventDefault();
            event.stopPropagation();
            document.getElementById("macro-record-btn")?.click();
        } else if (shortcut === hotkeys.pick_position) {
            event.preventDefault();
            event.stopPropagation();
            document.getElementById("pick-btn")?.click();
        } else if (shortcut === hotkeys.panic_stop) {
            event.preventDefault();
            event.stopPropagation();
            void invoke("panic_stop");
        }
    }, true);
}
