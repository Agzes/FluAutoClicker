import { listen } from "@tauri-apps/api/event";
import { t } from "./i18n";
import { macroState } from "./macro/state";

type ClickerProgressPayload = {
    unit?: string;
    current?: number;
    total?: number;
    remaining_secs?: number | null;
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

function setProgressBar(visible: boolean, percent = 0, label = "", meta = "") {
    const bar = document.getElementById("run-progress-bar");
    const fill = document.getElementById("run-progress-fill");
    const labelEl = document.getElementById("run-progress-label");
    const metaEl = document.getElementById("run-progress-meta");
    if (!bar) return;

    bar.classList.toggle("visible", visible);
    if (!visible) {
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

export function initRunProgress() {
    void listen<ClickerProgressPayload>("clicker-progress", (event) => {
        const payload = event.payload || {};
        const current = Number(payload.current ?? 0);
        const total = Math.max(1, Number(payload.total ?? 1));
        const unit = payload.unit === "seconds" ? "seconds" : "times";
        const remaining =
            typeof payload.remaining_secs === "number"
                ? payload.remaining_secs
                : null;

        scheduleRender(() => {
            const pct = (current / total) * 100;
            const label = t("progress.mouse_running", "Mouse Clicker");
            const countText =
                unit === "seconds"
                    ? `${formatRemainingSecs(current)} / ${formatRemainingSecs(total)}`
                    : `${current} / ${total}`;
            const meta =
                remaining !== null && remaining > 0
                    ? `${countText} · ~${formatRemainingSecs(remaining)}`
                    : countText;
            setProgressBar(true, pct, label, meta);
        });
    });

    void listen<ClickerProgressPayload>("keyboard-progress", (event) => {
        const payload = event.payload || {};
        const current = Number(payload.current ?? 0);
        const total = Math.max(1, Number(payload.total ?? 1));
        const unit = payload.unit === "seconds" ? "seconds" : "times";
        const remaining =
            typeof payload.remaining_secs === "number"
                ? payload.remaining_secs
                : null;

        scheduleRender(() => {
            const pct = (current / total) * 100;
            const label = t("progress.keyboard_running", "Keyboard Clicker");
            const countText =
                unit === "seconds"
                    ? `${formatRemainingSecs(current)} / ${formatRemainingSecs(total)}`
                    : `${current} / ${total}`;
            const meta =
                remaining !== null && remaining > 0
                    ? `${countText} · ~${formatRemainingSecs(remaining)}`
                    : countText;
            setProgressBar(true, pct, label, meta);
        });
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
        if (!event.payload?.running) hideProgressBar();
    });

    void listen<{ running?: boolean }>("keyboard-status-changed", (event) => {
        if (!event.payload?.running) hideProgressBar();
    });

    void listen<{ state?: string }>("macro-status-changed", (event) => {
        const state = String(event.payload?.state || "");
        if (state === "stopped" || state === "error") {
            hideProgressBar();
        }
    });
}
