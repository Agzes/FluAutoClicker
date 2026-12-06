import type { AppMode } from "./ui";

export type AppEventMap = {
    "flu:mode-changed": AppMode;
    "flu:settings-applied": unknown;
    "settings-applied": undefined;
    "flu-mode-tabs-layout": undefined;
    "flu-language-changed": { language: string };
    "flu-update-channel-changed": undefined;
    "flu:window-restored": undefined;
    "flu:always-on-top-changed": boolean;
};

export function emitAppEvent<K extends keyof AppEventMap>(
    type: K,
    ...args: AppEventMap[K] extends undefined ? [] : [detail: AppEventMap[K]]
): void {
    const detail = args[0];
    window.dispatchEvent(
        detail === undefined ? new CustomEvent(type) : new CustomEvent(type, { detail }),
    );
}

export function onAppEvent<K extends keyof AppEventMap>(
    type: K,
    handler: (detail: AppEventMap[K]) => void,
): () => void {
    const listener = (event: Event) => {
        handler((event as CustomEvent<AppEventMap[K]>).detail);
    };
    window.addEventListener(type, listener);
    return () => window.removeEventListener(type, listener);
}
