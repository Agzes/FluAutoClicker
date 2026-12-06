import { listen } from "@tauri-apps/api/event";
import { t } from "./i18n";
import { macroState } from "./macro/state";

type ClickerProgressPayload = {
    unit?: string;
    current?: number;
    total?: number;
    remaining_secs?: number | null;
    clicks?: number;
    elapsed_ms?: number;
    actual_cps?: number;
};

type MacroStepPayload = {
    action_id?: number | null;
    action_index?: number;
    total_actions?: number;
    iteration?: number;
    max_iterations?: number | null;
    mode?: string;
    elapsed_ms?: number;
    duration_ms?: number | null;
};

let pendingRender: (() => void) | null = null;
let rafId: number | null = null;

function scheduleRender(fn: () => void) {
    pendingRender = fn;
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
        rafId = null;
        const task = pendingRender;
        pendingRender = null;
        task?.();
    });
}

function formatRemainingSecs(secs: number): string {
    const safe = Math.max(0, Math.round(secs));
    if (safe < 60) return `${safe}s`;
    const mins = Math.floor(safe / 60);
    const rem = safe % 60;
    if (mins < 60) return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

function describeMacroAction(actionId: number): string {
    const action = macroState.actions.find((item) => item.id === actionId);
    if (!action) return t("tab.macro", "Macro");

    const data = action as unknown as Record<string, unknown>;
    const type = String(data.type || "");
    if (
        type === "MouseDown" ||
        type === "MouseUp" ||
        type === "MouseClick"
    ) {
        const x = typeof data.x === "number" ? data.x : null;
        const y = typeof data.y === "number" ? data.y : null;
        const label = t("progress.action_click", "Click");
        return x !== null && y !== null ? `${label} (${x}, ${y})` : label;
    }
    if (type === "MouseMove") {
        const x = typeof data.x === "number" ? data.x : null;
        const y = typeof data.y === "number" ? data.y : null;
        const label = t("progress.action_move", "Move");
        return x !== null && y !== null ? `${label} (${x}, ${y})` : label;
    }
    if (type === "MouseScroll") {
        return t("progress.action_scroll", "Scroll");
    }
    if (type === "KeyDown" || type === "KeyUp" || type === "KeyPress") {
        const key = typeof data.key === "string" ? data.key : "";
        const label = t("progress.action_key", "Key");
        return key ? `${label} ${key}` : label;
    }
    if (type === "Delay") {
        const ms = typeof data.duration_ms === "number" ? data.duration_ms : 0;
        return `${t("progress.action_delay", "Delay")} ${ms}ms`;
    }
    return t("tab.macro", "Macro");
}

const RUN_PROGRESS_STORAGE_KEY = "flu-show-run-progress";

export function isRunProgressEnabled(): boolean {
    return localStorage.getItem(RUN_PROGRESS_STORAGE_KEY) !== "false";
}

export function setRunProgressEnabled(enabled: boolean) {
    localStorage.setItem(RUN_PROGRESS_STORAGE_KEY, String(enabled));
    if (!enabled) {
        hideProgressBar();
    }
}

function setProgressBar(visible: boolean, percent = 0, label = "", meta = "") {
    const bar = document.getElementById("run-progress-bar");
    const fill = document.getElementById("run-progress-fill");
    const labelEl = document.getElementById("run-progress-label");
    const metaEl = document.getElementById("run-progress-meta");
    if (!bar) return;

    const shouldShow = visible && isRunProgressEnabled();
    bar.classList.toggle("visible", shouldShow);
    if (!shouldShow) {
        if (fill) fill.style.width = "0%";
        return;
    }

    const clamped = Math.max(0, Math.min(100, percent));
    if (fill) fill.style.width = `${clamped.toFixed(1)}%`;
    if (labelEl) labelEl.textContent = label;
    if (metaEl) metaEl.textContent = meta;
}

function hideProgressBar() {
    pendingRender = null;
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    setProgressBar(false);
}

function renderClickerProgress(label: string, payload: ClickerProgressPayload) {
    const unit = payload.unit || "times";
    const clicks = Number(payload.clicks ?? payload.current ?? 0);
    const actualCps = typeof payload.actual_cps === "number" ? payload.actual_cps : 0;
    const elapsedSecs =
        typeof payload.elapsed_ms === "number" ? payload.elapsed_ms / 1000 : 0;
    const cpsPart = actualCps > 0 ? ` · ${actualCps.toFixed(1)} CPS` : "";

    scheduleRender(() => {
        if (unit === "infinite") {
            const elapsedPart = elapsedSecs > 0 ? ` · ${formatRemainingSecs(elapsedSecs)}` : "";
            setProgressBar(true, 0, label, `${clicks}${cpsPart}${elapsedPart}`);
            return;
        }

        const current = Number(payload.current ?? 0);
        const total = Math.max(1, Number(payload.total ?? 1));
        const remaining =
            typeof payload.remaining_secs === "number"
                ? payload.remaining_secs
                : null;
        const pct = (current / total) * 100;
        const countText =
            unit === "seconds"
                ? `${formatRemainingSecs(current)} / ${formatRemainingSecs(total)}`
                : `${current} / ${total}`;
        const remPart =
            remaining !== null && remaining > 0
                ? ` · ~${formatRemainingSecs(remaining)}`
                : "";
        setProgressBar(true, pct, label, `${countText}${cpsPart}${remPart}`);
    });
}

export function initRunProgress() {
    void listen<ClickerProgressPayload>("clicker-progress", (event) => {
        renderClickerProgress(
            t("progress.mouse_running", "Mouse Clicker"),
            event.payload || {},
        );
    });

    void listen<ClickerProgressPayload>("keyboard-progress", (event) => {
        renderClickerProgress(
            t("progress.keyboard_running", "Keyboard Clicker"),
            event.payload || {},
        );
    });

    void listen<MacroStepPayload>("macro-step-changed", (event) => {
        const payload = event.payload || {};
        if (payload.action_id === null || payload.action_id === undefined) {
            hideProgressBar();
            return;
        }

        const actionId = Number(payload.action_id);
        const actionIndex = Number(payload.action_index ?? 0);
        const totalActions = Math.max(1, Number(payload.total_actions ?? 1));
        const iteration = Number(payload.iteration ?? 0);
        const maxIterations =
            typeof payload.max_iterations === "number" &&
            payload.max_iterations > 0
                ? payload.max_iterations
                : null;
        const mode = String(payload.mode || "infinite");
        const elapsedMs = Number(payload.elapsed_ms ?? 0);
        const durationMs =
            typeof payload.duration_ms === "number" && payload.duration_ms > 0
                ? payload.duration_ms
                : null;

        scheduleRender(() => {
            let pct = ((actionIndex + 1) / totalActions) * 100;
            if (mode === "finite_seconds" && durationMs) {
                pct = (elapsedMs / durationMs) * 100;
            } else if (mode === "finite_times" && maxIterations) {
                pct =
                    ((iteration + (actionIndex + 1) / totalActions) /
                        maxIterations) *
                    100;
            }

            const actionLabel = Number.isFinite(actionId)
                ? describeMacroAction(actionId)
                : t("tab.macro", "Macro");
            const stepText = `${t("progress.step", "Step")} ${actionIndex + 1}/${totalActions}`;
            const iterText = maxIterations
                ? `${iteration + 1}/${maxIterations}`
                : `#${iteration + 1}`;
            setProgressBar(true, pct, actionLabel, `${stepText} · ${iterText}`);
        });
    });

    void listen<{ running?: boolean }>("status-changed", (event) => {
        if (!event.payload?.running) {
            hideProgressBar();
            return;
        }
        scheduleRender(() => {
            setProgressBar(
                true,
                0,
                t("progress.mouse_running", "Mouse Clicker"),
                t(
                    "progress.waiting_focus",
                    "Switch focus away from FluAutoClicker to begin",
                ),
            );
        });
    });

    void listen<{ running?: boolean }>("keyboard-status-changed", (event) => {
        if (!event.payload?.running) {
            hideProgressBar();
            return;
        }
        scheduleRender(() => {
            setProgressBar(
                true,
                0,
                t("progress.keyboard_running", "Keyboard Clicker"),
                t(
                    "progress.waiting_focus",
                    "Switch focus away from FluAutoClicker to begin",
                ),
            );
        });
    });

    void listen<{ state?: string }>("macro-status-changed", (event) => {
        const state = String(event.payload?.state || "");
        if (state === "stopped" || state === "error") {
            hideProgressBar();
        }
    });
}
