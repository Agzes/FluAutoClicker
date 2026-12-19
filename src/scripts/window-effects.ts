import { invoke } from "@tauri-apps/api/core";
import { appWindow } from "./app-window";

const ACRYLIC_STORAGE_KEY = "flu-window-acrylic";
export const WINDOW_OPACITY_ENABLED_STORAGE_KEY = "flu-window-opacity-enabled";
export const WINDOW_OPACITY_STORAGE_KEY = "flu-window-opacity";
export const WINDOW_OPACITY_MIN = 30;
export const WINDOW_OPACITY_MAX = 99;
export const WINDOW_OPACITY_DEFAULT = 85;
let acrylicEnabledState = false;
let acrylicNativeReady = false;
const currentWindow = appWindow;

export function isWindowOpacityEnabled(): boolean {
    return localStorage.getItem(WINDOW_OPACITY_ENABLED_STORAGE_KEY) === "true";
}

export function setWindowOpacityEnabled(enabled: boolean): void {
    localStorage.setItem(
        WINDOW_OPACITY_ENABLED_STORAGE_KEY,
        enabled ? "true" : "false",
    );
}

export function clampWindowOpacity(value: unknown): number {
    const parsed = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(parsed)) {
        return WINDOW_OPACITY_DEFAULT;
    }
    return Math.min(
        WINDOW_OPACITY_MAX,
        Math.max(WINDOW_OPACITY_MIN, Math.round(parsed)),
    );
}

export function getWindowOpacity(): number {
    const raw = localStorage.getItem(WINDOW_OPACITY_STORAGE_KEY);
    if (raw === null || raw === "") {
        return WINDOW_OPACITY_DEFAULT;
    }
    return clampWindowOpacity(raw);
}

let nativeOpacitySupported: boolean | null = null;

function setCssWindowOpacity(opacity: number) {
    if (opacity >= 100) {
        document.documentElement.removeAttribute("data-window-opacity");
        document.documentElement.style.removeProperty("--window-opacity");
    } else {
        document.documentElement.setAttribute("data-window-opacity", "1");
        document.documentElement.style.setProperty(
            "--window-opacity",
            String(opacity / 100),
        );
    }
}

export function applyWindowOpacity(
    value: unknown,
    enabled = isWindowOpacityEnabled(),
    persist = true,
): number {
    const opacity = clampWindowOpacity(value);
    if (persist) {
        localStorage.setItem(WINDOW_OPACITY_STORAGE_KEY, String(opacity));
        setWindowOpacityEnabled(enabled);
    }
    const effective = enabled ? opacity : 100;

    if (nativeOpacitySupported === true) {
        setCssWindowOpacity(100);
        void invoke<boolean>("set_window_opacity", {
            opacity: effective,
        }).catch((error) => {
            console.warn("Failed to set native window opacity", error);
        });
        return opacity;
    }

    if (nativeOpacitySupported === false) {
        setCssWindowOpacity(effective);
        return opacity;
    }

    void invoke<boolean>("set_window_opacity", { opacity: effective })
        .then((applied) => {
            nativeOpacitySupported = applied;
            if (applied) {
                setCssWindowOpacity(100);
            } else {
                setCssWindowOpacity(effective);
            }
        })
        .catch(() => {
            nativeOpacitySupported = false;
            setCssWindowOpacity(effective);
        });
    return opacity;
}

export function isAcrylicPreferred() {
    return localStorage.getItem(ACRYLIC_STORAGE_KEY) === "true";
}

export function setAcrylicPreferred(enabled: boolean) {
    localStorage.setItem(ACRYLIC_STORAGE_KEY, enabled ? "true" : "false");
}

export async function applyWindowEffects(enabled: boolean) {
    let acrylicApplied = false;
    const focused = document.hasFocus();

    try {
        acrylicApplied = await invoke<boolean>("set_window_acrylic", { enabled, focused });
    } catch (error) {
        console.warn("Failed to update acrylic window effect", error);
    }

    const active = enabled && acrylicApplied;
    acrylicEnabledState = enabled;
    acrylicNativeReady = active;
    document.body.classList.toggle("window-acrylic", active);
    document.documentElement.dataset.windowEffect = active ? "acrylic" : "default";

    return active;
}

async function reapplyAcrylic() {
    if (!acrylicEnabledState || !acrylicNativeReady) {
        return;
    }

    try {
        await invoke("set_window_acrylic", { enabled: true, focused: true });
    } catch (error) {
        console.warn("Failed to reapply acrylic", error);
    }
}

const unlisteners: Array<() => void> = [];
let windowListenersBound = false;

export function initWindowFocusState() {
    if (windowListenersBound) {
        return;
    }
    windowListenersBound = true;

    void currentWindow.onFocusChanged(() => {
        void reapplyAcrylic();
    }).then((unlisten) => unlisteners.push(unlisten));

    void currentWindow.onMoved(async () => {
        void reapplyAcrylic();
    }).then((unlisten) => unlisteners.push(unlisten));

    void currentWindow.onResized(() => {
        setTimeout(() => void reapplyAcrylic(), 100);
    }).then((unlisten) => unlisteners.push(unlisten));

    window.addEventListener("beforeunload", () => {
        unlisteners.forEach((unlisten) => unlisten());
        unlisteners.length = 0;
        windowListenersBound = false;
    }, { once: true });
}

export async function initWindowEffects() {
    initWindowFocusState();
    window.addEventListener("flu:settings-applied", () => {
        void applyWindowEffects(isAcrylicPreferred());
        applyWindowOpacity(getWindowOpacity(), isWindowOpacityEnabled(), false);
    });
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            setTimeout(() => void reapplyAcrylic(), 50);
        }
    });
    applyWindowOpacity(getWindowOpacity(), isWindowOpacityEnabled(), false);
    return applyWindowEffects(isAcrylicPreferred());
}
