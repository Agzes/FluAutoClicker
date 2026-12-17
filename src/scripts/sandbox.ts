import { appWindow } from "./app-window";
import { createSlideIndicator, updateIndicator, getSystemAccentColor } from "./utils";
import { initWebviewErrorModal } from "./webview-error-modal";
import { initWindowEffects } from "./window-effects";
import { applyWindowControlIcons, WINDOW_CONTROL_ICONS_STORAGE_KEY } from "./window-control-icons";
import { initCustomScrollbar } from "./custom-scrollbar";
import { t, initI18n } from "./i18n";

type TabMode = "cps" | "mouse" | "keyboard" | "macro";

function applySurfaceThemeFromStorage() {
    const surfaceTheme = localStorage.getItem("flu-surface-theme") || "dark";
    if (surfaceTheme === "amoled" || surfaceTheme === "light") {
        document.documentElement.setAttribute("data-theme", surfaceTheme);
    } else {
        document.documentElement.removeAttribute("data-theme");
    }
}

function getRelativeLuminance(hex: string): number {
    const clean = hex.trim().replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(clean)) return 0.5;
    const value = Number.parseInt(clean, 16);
    const toLinear = (c: number) => {
        const n = c / 255;
        return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    };
    return (
        0.2126 * toLinear((value >> 16) & 255) +
        0.7152 * toLinear((value >> 8) & 255) +
        0.0722 * toLinear(value & 255)
    );
}

function getContrastTextColor(hex: string): string {
    return getRelativeLuminance(hex) < 0.24 ? "#ffffff" : "#111111";
}

function resolveSandboxAccent(baseColor: string): string {
    const clean = baseColor.trim().replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(clean)) return baseColor;
    const normalized = `#${clean.toUpperCase()}`;
    const theme = document.documentElement.getAttribute("data-theme") || "dark";
    const bgLum = theme === "light" ? getRelativeLuminance("#f7f7f7") : 0;
    const lum = getRelativeLuminance(normalized);
    const ratio = (Math.max(lum, bgLum) + 0.05) / (Math.min(lum, bgLum) + 0.05);
    if (ratio >= 1.25) return normalized;

    const value = Number.parseInt(clean, 16);
    const r = ((value >> 16) & 255) / 255;
    const g = ((value >> 8) & 255) / 255;
    const b = (value & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let h = 0;
    if (delta !== 0) {
        if (max === r) h = 60 * (((g - b) / delta) % 6);
        else if (max === g) h = 60 * ((b - r) / delta + 2);
        else h = 60 * ((r - g) / delta + 4);
    }
    const s = max === 0 ? 0 : delta / max;
    const v = 1 - max;
    const c = v * s;
    const hs = h / 60;
    const x = c * (1 - Math.abs((hs % 2) - 1));
    const m = v - c;
    let rr: number;
    let gg: number;
    let bb: number;
    if (hs >= 0 && hs < 1) [rr, gg, bb] = [c, x, 0];
    else if (hs < 2) [rr, gg, bb] = [x, c, 0];
    else if (hs < 3) [rr, gg, bb] = [0, c, x];
    else if (hs < 4) [rr, gg, bb] = [0, x, c];
    else if (hs < 5) [rr, gg, bb] = [x, 0, c];
    else [rr, gg, bb] = [c, 0, x];
    return `#${[rr + m, gg + m, bb + m]
        .map((ch) => Math.round(ch * 255).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;
}

async function syncThemeFromStorage() {
    applySurfaceThemeFromStorage();
    const mode = localStorage.getItem("flu-theme-mode") || "solid";
    let color = localStorage.getItem("flu-theme-color") || "#77B6DD";
    if (mode === "system") {
        const sys = await getSystemAccentColor();
        if (sys) color = sys;
    }
    const effective = resolveSandboxAccent(color);
    document.documentElement.style.setProperty("--accent", effective);
    const dimColor = effective.length === 7 ? `${effective}66` : effective;
    document.documentElement.style.setProperty("--accent-dim", dimColor);
    document.documentElement.style.setProperty(
        "--accent-text",
        getContrastTextColor(effective),
    );
    document.body.classList.toggle("font-no-italic", localStorage.getItem("flu-no-italic") === "true");
}

window.addEventListener("storage", (event) => {
    if (
        event.key === "flu-surface-theme" ||
        event.key === "flu-theme-mode" ||
        event.key === "flu-theme-color" ||
        event.key === "flu-no-italic"
    ) {
        void syncThemeFromStorage();
    }
});

function formatButton(button: number): string {
    switch (button) {
        case 0:
            return "LMB";
        case 1:
            return "MMB";
        case 2:
            return "RMB";
        case 3:
            return "X1";
        case 4:
            return "X2";
        default:
            return `B${button}`;
    }
}

function formatMs(ms: number): string {
    if (ms < 10) return `${ms.toFixed(1)}ms`;
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
}

type PendingLog = {
    container: HTMLElement | null;
    emptyEl: HTMLElement | null;
    iconHtml: string;
    title: string;
    details: string;
    suffix: string;
    maxItems: number;
};

const pendingLogs: PendingLog[] = [];
let logFlushScheduled = false;

function flushLogs() {
    logFlushScheduled = false;
    const count = pendingLogs.length;
    if (count === 0) return;
    const start = Math.max(0, count - 24);
    for (let i = start; i < count; i++) {
        const entry = pendingLogs[i];
        const { container, emptyEl, iconHtml, title, details, suffix, maxItems } = entry;
        if (!container) continue;
        if (emptyEl) emptyEl.style.display = "none";

        const item = document.createElement("div");
        item.className = "macro-action-item adding";

        const icon = document.createElement("div");
        icon.className = "action-icon";
        icon.innerHTML = iconHtml;

        const info = document.createElement("div");
        info.className = "action-info";

        const name = document.createElement("div");
        name.className = "action-name";
        name.textContent = title;

        const det = document.createElement("div");
        det.className = "action-details";
        det.textContent = details;

        info.append(name, det);

        const right = document.createElement("span");
        right.className = "action-detail-suffix";
        right.textContent = suffix;

        item.append(icon, info, right);
        container.insertBefore(item, container.firstChild);

        while (container.children.length > maxItems + (emptyEl ? 1 : 0)) {
            const last = container.lastElementChild;
            if (!last || last === emptyEl) break;
            last.remove();
        }
    }
    pendingLogs.length = 0;
}

function appendLogItem(
    container: HTMLElement | null,
    emptyEl: HTMLElement | null,
    iconHtml: string,
    title: string,
    details: string,
    suffix: string,
    maxItems = 100,
) {
    if (!container) return;
    pendingLogs.push({ container, emptyEl, iconHtml, title, details, suffix, maxItems });
    if (!logFlushScheduled) {
        logFlushScheduled = true;
        requestAnimationFrame(flushLogs);
    }
}

window.addEventListener("DOMContentLoaded", async () => {
    initI18n();
    initWebviewErrorModal();
    await initWindowEffects();
    await syncThemeFromStorage();
    applyWindowControlIcons();

    document.querySelectorAll<HTMLElement>(".sb-log-col .macro-list-row").forEach((row) => {
        const list = row.querySelector<HTMLElement>(".macro-list-container");
        const track = row.querySelector<HTMLElement>(".macro-scrollbar");
        const thumb = row.querySelector<HTMLElement>(".macro-scrollbar-thumb");
        if (list && track && thumb) initCustomScrollbar(list, track, thumb);
    });

    const closeBtn = document.getElementById("close-btn");
    const minimizeBtn = document.getElementById("minimize-btn");
    const maximizeBtn = document.getElementById("maximize-btn");
    closeBtn?.addEventListener("click", () => void appWindow.close());
    minimizeBtn?.addEventListener("click", () => void appWindow.minimize());
    maximizeBtn?.addEventListener("click", async () => {
        try {
            await appWindow.toggleMaximize();
            applyWindowControlIcons({ maximized: await appWindow.isMaximized() });
        } catch (err) {
            console.error("Failed to toggle maximize", err);
        }
    });

    window.addEventListener("storage", (e) => {
        if (
            e.key === "flu-theme-color" ||
            e.key === "flu-theme-mode" ||
            e.key === "flu-no-italic"
        ) {
            void syncThemeFromStorage();
        }
        if (e.key === WINDOW_CONTROL_ICONS_STORAGE_KEY) applyWindowControlIcons();
        if (e.key === "flu-language") initI18n();
    });

    const tabsEl = document.getElementById("sandbox-tabs");
    const tabPanels: Record<TabMode, HTMLElement | null> = {
        cps: document.getElementById("tab-cps"),
        mouse: document.getElementById("tab-mouse"),
        keyboard: document.getElementById("tab-keyboard"),
        macro: document.getElementById("tab-macro"),
    };
    let activeTab: TabMode = "cps";

    if (tabsEl) {
        const tabs = tabsEl.querySelectorAll<HTMLElement>(".tab");
        const syncTabLabelWidths = () => {
            tabs.forEach((tab) => {
                const label = tab.querySelector<HTMLElement>(".tab-label");
                if (!label) return;
                label.style.removeProperty("--tab-label-w");
                const prevWeight = label.style.fontWeight;
                label.style.fontWeight = "500";
                const naturalWidth =
                    Math.ceil(
                        Math.max(label.scrollWidth, label.getBoundingClientRect().width),
                    ) + 2;
                label.style.fontWeight = prevWeight;
                if (naturalWidth > 2) {
                    label.style.setProperty("--tab-label-w", `${naturalWidth}px`);
                }
            });
        };

        const updateModeTabsCompact = (remeasure = false) => {
            const header = tabsEl.closest("header");
            if (!header) return;
            const titleGroup = header.querySelector<HTMLElement>(".title-group");
            const windowControls = header.querySelector<HTMLElement>(".window-controls");
            const headerWidth = header.clientWidth;
            if (headerWidth <= 0) return;

            const wasCompact = tabsEl.classList.contains("compact");
            if (wasCompact) tabsEl.classList.remove("compact");
            if (remeasure || wasCompact) syncTabLabelWidths();

            const tabsFullWidth = Math.ceil(tabsEl.getBoundingClientRect().width);
            const titleWidth = titleGroup
                ? Math.ceil(titleGroup.getBoundingClientRect().width)
                : 0;
            const controlsWidth = windowControls
                ? Math.ceil(windowControls.getBoundingClientRect().width)
                : 0;
            const sideReserve = Math.max(titleWidth, controlsWidth) * 2 + 24;
            const shouldCompact = tabsFullWidth > headerWidth - sideReserve;

            const changed = wasCompact !== shouldCompact;
            tabsEl.classList.toggle("compact", shouldCompact);

            if (changed || remeasure) {
                const cur = tabsEl.querySelector<HTMLElement>(".tab.active");
                if (cur) createSlideIndicator(tabsEl, cur, true);
            }
        };

        updateModeTabsCompact(true);

        const header = tabsEl.closest("header");
        if (typeof ResizeObserver !== "undefined") {
            if (header) {
                new ResizeObserver(() => {
                    updateModeTabsCompact(false);
                }).observe(header);
            }
            const tabObserver = new ResizeObserver(() => {
                const cur = tabsEl.querySelector<HTMLElement>(".tab.active");
                if (cur) updateIndicator(tabsEl, cur, undefined, true);
            });
            tabs.forEach((tab) => tabObserver.observe(tab));
        }

        tabsEl.addEventListener("transitionend", (event: TransitionEvent) => {
            if (
                event.propertyName === "width" ||
                event.propertyName === "padding-left" ||
                event.propertyName === "padding-right" ||
                event.propertyName === "gap"
            ) {
                const cur = tabsEl.querySelector<HTMLElement>(".tab.active");
                if (cur) updateIndicator(tabsEl, cur, undefined, true);
            }
        });

        document.fonts?.ready.then(() => {
            updateModeTabsCompact(true);
        });
        window.addEventListener("resize", () => {
            updateModeTabsCompact(false);
        });

        tabs.forEach((btn) => {
            btn.addEventListener("click", () => {
                const next = btn.dataset.tab as TabMode | undefined;
                if (!next) return;
                activeTab = next;
                if (next !== "cps") {
                    document.body.classList.remove("high-performance-mode");
                }
                tabs.forEach((b) => {
                    const active = b === btn;
                    b.classList.toggle("active", active);
                    b.setAttribute("aria-selected", String(active));
                });
                updateIndicator(tabsEl, btn);
                (Object.keys(tabPanels) as TabMode[]).forEach((key) => {
                    tabPanels[key]?.classList.toggle("active", key === next);
                });
            });
        });
    }

    const modeRow = document.getElementById("cps-mode-row");
    const timeRow = document.getElementById("cps-time-row");
    const clickArea = document.getElementById("cps-click-area");
    const mainDisplay = document.getElementById("cps-main-display");
    const liveRateEl = document.getElementById("cps-live-rate");
    const medianEl = document.getElementById("cps-median-display");
    const minMaxEl = document.getElementById("cps-minmax-display");
    const accuracyEl = document.getElementById("cps-accuracy-display");
    const cpsLogEl = document.getElementById("cps-history-log");
    const cpsEmptyEl = document.getElementById("cps-history-empty");
    const statusHint = document.getElementById("cps-status-hint");
    const resultText = document.getElementById("cps-result-text");
    const retryBtn = document.getElementById("cps-retry-btn") as HTMLButtonElement | null;

    let cpsMode: "click" | "hold" = "click";
    let clickCount = 0;
    let isRunning = false;
    let isFinished = false;
    let startTime = 0;
    let duration = 5;
    let timer: number | null = null;
    let intervalCount = 0;
    let minInterval = Infinity;
    let maxInterval = 0;
    let meanInterval = 0;
    let m2Interval = 0;
    const recentIntervals = new Float64Array(64);
    let recentIdx = 0;
    let lastClickTime = 0;
    let holdStartTime = 0;
    let isHolding = false;
    let totalHoldTime = 0;
    let lastClickPulse = 0;
    const facts = t(
        "cps.facts",
        "Rust ensures blazing speed and safety.|Crafted with love and ∞ cups of tea.|It will always be free and open-source.|Personalize your UI with dynamic themes.|Ultralight code minimizes system usage.|Star FluAutoClicker on github.",
    )
        .split("|")
        .map((s) => s.trim());

    function recordInterval(dt: number) {
        intervalCount += 1;
        if (dt < minInterval) minInterval = dt;
        if (dt > maxInterval) maxInterval = dt;
        const delta = dt - meanInterval;
        meanInterval += delta / intervalCount;
        m2Interval += delta * (dt - meanInterval);
        recentIntervals[recentIdx] = dt;
        recentIdx = (recentIdx + 1) & 63;
    }

    function calcStats() {
        if (intervalCount === 0) return { median: 0, min: 0, max: 0, accuracy: 0 };
        const n = Math.min(intervalCount, 64);
        const slice = Array.from(recentIntervals.subarray(0, n)).sort((a, b) => a - b);
        const mid = n >> 1;
        const median = n & 1 ? slice[mid] : (slice[mid - 1] + slice[mid]) / 2;
        const variance = intervalCount > 1 ? m2Interval / intervalCount : 0;
        const cv = meanInterval > 0 ? (Math.sqrt(variance) / meanInterval) * 100 : 0;
        const accuracy = Math.max(0, Math.min(100, 100 - cv));
        return { median, min: minInterval, max: maxInterval, accuracy };
    }

    function updateDisplayLoop() {
        if (!isFinished && isRunning && mainDisplay) {
            const now = performance.now();
            const elapsed = Math.max(0.05, (now - startTime) / 1000);
            clickArea?.classList.toggle("clicking", now - lastClickPulse < 65 || isHolding);
            if (cpsMode === "click") {
                const stats = calcStats();
                mainDisplay.textContent = String(clickCount);
                if (liveRateEl) liveRateEl.textContent = (clickCount / elapsed).toFixed(1);
                if (medianEl) medianEl.textContent = intervalCount ? formatMs(stats.median) : "-";
                if (minMaxEl) {
                    minMaxEl.textContent = intervalCount
                        ? `${Math.round(stats.min)}/${Math.round(stats.max)}ms`
                        : "-";
                }
                if (accuracyEl) accuracyEl.textContent = intervalCount ? `${Math.round(stats.accuracy)}%` : "-";
            } else {
                const held = totalHoldTime + (isHolding ? now - holdStartTime : 0);
                mainDisplay.textContent = held > 0 ? `${Math.round(held)}ms` : "HOLD!";
                const pct = Math.min(100, (held / (duration * 1000)) * 100);
                if (liveRateEl) liveRateEl.textContent = `${pct.toFixed(0)}%`;
                if (medianEl) medianEl.textContent = `${(held / 1000).toFixed(2)}s`;
                if (minMaxEl) minMaxEl.textContent = "-";
                if (accuracyEl) accuracyEl.textContent = "-";
            }
            requestAnimationFrame(updateDisplayLoop);
        }
    }

    function finishCpsTest() {
        isRunning = false;
        isFinished = true;
        document.body.classList.remove("high-performance-mode");
        clickArea?.classList.remove("clicking");
        if (timer !== null) {
            window.clearInterval(timer);
            timer = null;
        }
        if (isHolding) {
            totalHoldTime += performance.now() - holdStartTime;
            isHolding = false;
        }
        if (retryBtn) {
            retryBtn.disabled = false;
            retryBtn.classList.add("ready");
        }
        if (cpsMode === "click") {
            const cps = clickCount / duration;
            const stats = calcStats();
            if (mainDisplay) mainDisplay.textContent = `${cps.toFixed(1)} CPS`;
            if (liveRateEl) liveRateEl.textContent = cps.toFixed(1);
            if (medianEl) medianEl.textContent = intervalCount ? formatMs(stats.median) : "-";
            if (minMaxEl) {
                minMaxEl.textContent = intervalCount
                    ? `${Math.round(stats.min)}/${Math.round(stats.max)}ms`
                    : "-";
            }
            if (accuracyEl) accuracyEl.textContent = intervalCount ? `${Math.round(stats.accuracy)}%` : "-";
            if (statusHint) statusHint.textContent = `${clickCount} CLICKS IN ${duration}S`;
            if (resultText && intervalCount > 0) {
                resultText.textContent = `${formatMs(stats.median)} / ${Math.round(stats.accuracy)}% acc`;
            }
            appendLogItem(
                cpsLogEl,
                cpsEmptyEl,
                `<span class="icon">&#58633;</span>`,
                `${cps.toFixed(1)} CPS`,
                `Click, ${duration}s, ${clickCount} clicks`,
                intervalCount ? `${Math.round(stats.accuracy)}%` : "-",
                30,
            );
        } else {
            const pct = Math.min(100, (totalHoldTime / (duration * 1000)) * 100);
            if (mainDisplay) mainDisplay.textContent = `${pct.toFixed(1)}%`;
            if (liveRateEl) liveRateEl.textContent = `${pct.toFixed(1)}%`;
            if (medianEl) medianEl.textContent = `${(totalHoldTime / 1000).toFixed(2)}s`;
            if (statusHint) statusHint.textContent = `HELD ${(totalHoldTime / 1000).toFixed(2)}S`;
            if (resultText) resultText.textContent = `${Math.round(totalHoldTime)}ms total hold`;
            appendLogItem(
                cpsLogEl,
                cpsEmptyEl,
                `<span class="icon">&#58633;</span>`,
                `${pct.toFixed(1)}% Hold`,
                `Hold, ${duration}s`,
                `${Math.round(totalHoldTime)}ms`,
                30,
            );
        }
    }

    function resetCpsTest() {
        isRunning = false;
        isFinished = false;
        document.body.classList.remove("high-performance-mode");
        clickArea?.classList.remove("clicking");
        clickCount = 0;
        intervalCount = 0;
        minInterval = Infinity;
        maxInterval = 0;
        meanInterval = 0;
        m2Interval = 0;
        recentIdx = 0;
        lastClickTime = 0;
        lastClickPulse = 0;
        totalHoldTime = 0;
        isHolding = false;
        if (timer !== null) {
            window.clearInterval(timer);
            timer = null;
        }
        if (mainDisplay) {
            mainDisplay.textContent = cpsMode === "click" ? t("cps.start", "CLICK!") : t("cps.hold", "HOLD!");
        }
        if (liveRateEl) liveRateEl.textContent = "0.0";
        if (medianEl) medianEl.textContent = "-";
        if (minMaxEl) minMaxEl.textContent = "-";
        if (accuracyEl) accuracyEl.textContent = "-";
        if (statusHint) {
            const readyText = cpsMode === "click"
                ? t("cps.ready_to_start", "READY TO START")
                : t("cps.ready_to_hold", "READY TO HOLD");
            statusHint.textContent = `${readyText} (${duration}S)`;
        }
        if (resultText) resultText.textContent = facts[Math.floor(Math.random() * facts.length)] || "";
        if (retryBtn) {
            retryBtn.disabled = true;
            retryBtn.classList.remove("ready");
        }
    }

    function startCpsTimer() {
        isRunning = true;
        startTime = performance.now();
        document.body.classList.add("high-performance-mode");
        requestAnimationFrame(updateDisplayLoop);
        timer = window.setInterval(() => {
            const elapsed = (performance.now() - startTime) / 1000;
            const remaining = Math.max(0, duration - elapsed);
            if (statusHint) statusHint.textContent = `${remaining.toFixed(1)}S LEFT`;
            if (remaining <= 0) finishCpsTest();
        }, 30);
    }

    if (modeRow) {
        const activeBtn = modeRow.querySelector(".multi-btn.active") as HTMLElement | null;
        if (activeBtn) createSlideIndicator(modeRow, activeBtn, true);
        modeRow.querySelectorAll<HTMLElement>(".multi-btn").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (isRunning || isFinished) return;
                modeRow.querySelectorAll(".multi-btn").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                updateIndicator(modeRow, btn);
                cpsMode = btn.dataset.value === "hold" ? "hold" : "click";
                resetCpsTest();
            });
        });
    }

    if (timeRow) {
        const activeBtn = timeRow.querySelector(".multi-btn.active") as HTMLElement | null;
        if (activeBtn) createSlideIndicator(timeRow, activeBtn, true);
        timeRow.querySelectorAll<HTMLElement>(".multi-btn").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (isRunning || isFinished) return;
                timeRow.querySelectorAll(".multi-btn").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                updateIndicator(timeRow, btn);
                duration = Number(btn.dataset.value) || 5;
                resetCpsTest();
            });
        });
    }

    clickArea?.addEventListener("mousedown", (e) => {
        if (activeTab !== "cps" || e.button !== 0 || isFinished) return;
        const now = performance.now();
        lastClickPulse = now;
        if (cpsMode === "click") {
            if (!isRunning) startCpsTimer();
            clickCount += 1;
            if (lastClickTime > 0) recordInterval(now - lastClickTime);
            lastClickTime = now;
        } else {
            if (!isRunning) startCpsTimer();
            isHolding = true;
            holdStartTime = now;
        }
    });

    window.addEventListener("mouseup", () => {
        if (cpsMode === "hold" && isHolding && isRunning) {
            totalHoldTime += performance.now() - holdStartTime;
            isHolding = false;
        }
    });

    retryBtn?.addEventListener("click", resetCpsTest);
    resetCpsTest();

    const mousePad = document.getElementById("mouse-pad");
    const mouseHzEl = document.getElementById("mouse-hz-readout");
    const mouseCoordsEl = document.getElementById("mouse-coords");
    const mouseHintEl = document.getElementById("mouse-scroll-hint");
    const mousePeakEl = document.getElementById("mouse-peak-hz");
    const mouseAvgEl = document.getElementById("mouse-avg-delta");
    const mouseClicksEl = document.getElementById("mouse-clicks-count");
    const mouseScrollsEl = document.getElementById("mouse-scroll-count");
    const mouseLogEl = document.getElementById("mouse-log");
    const mouseEmptyEl = document.getElementById("mouse-empty");
    const mouseResetBtn = document.getElementById("mouse-reset-btn");

    let mouseClicks = 0;
    let mouseScrolls = 0;
    let peakHz = 0;
    let lastMoveTs = 0;
    let lastMouseEventTs = 0;
    const moveDeltas: number[] = [];

    mousePad?.addEventListener("pointermove", (e) => {
        if (activeTab !== "mouse") return;
        const rect = mousePad.getBoundingClientRect();
        if (mouseCoordsEl) {
            mouseCoordsEl.textContent = `X: ${Math.round(e.clientX - rect.left)}, Y: ${Math.round(e.clientY - rect.top)}`;
        }
        const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
        const sample = events.length > 0 ? events : [e];
        for (const ev of sample) {
            if (lastMoveTs > 0) {
                const dt = ev.timeStamp - lastMoveTs;
                if (dt > 0.2 && dt < 250) {
                    moveDeltas.push(dt);
                    if (moveDeltas.length > 48) moveDeltas.shift();
                }
            }
            lastMoveTs = ev.timeStamp;
        }
        if (moveDeltas.length >= 4) {
            const avgDt = moveDeltas.reduce((s, v) => s + v, 0) / moveDeltas.length;
            const hz = Math.round(1000 / avgDt);
            if (hz > peakHz && hz <= 8000) peakHz = hz;
            if (mouseHzEl) mouseHzEl.textContent = `~${hz} Hz`;
            if (mousePeakEl) mousePeakEl.textContent = `~${peakHz} Hz`;
            if (mouseAvgEl) mouseAvgEl.textContent = `${avgDt.toFixed(1)}ms`;
        }
    });

    mousePad?.addEventListener("mousedown", (e) => {
        if (activeTab !== "mouse") return;
        if (e.button >= 1) e.preventDefault();
        mousePad.classList.add("clicking");
        document.querySelector(`[data-m-btn="${e.button}"]`)?.classList.add("active");
        mouseClicks += 1;
        if (mouseClicksEl) mouseClicksEl.textContent = String(mouseClicks);
        const now = performance.now();
        const dt = lastMouseEventTs > 0 ? `+${Math.round(now - lastMouseEventTs)}ms` : "0ms";
        lastMouseEventTs = now;
        const rect = mousePad.getBoundingClientRect();
        const pos = `X: ${Math.round(e.clientX - rect.left)}, Y: ${Math.round(e.clientY - rect.top)}`;
        if (mouseHintEl) mouseHintEl.textContent = `${formatButton(e.button)} DOWN`;
        appendLogItem(mouseLogEl, mouseEmptyEl, `<span class="icon">&#57998;</span>`, `${formatButton(e.button)} down`, pos, dt);
    });

    window.addEventListener("mouseup", (e) => {
        mousePad?.classList.remove("clicking");
        document.querySelector(`[data-m-btn="${e.button}"]`)?.classList.remove("active");
        if (activeTab !== "mouse") return;
        if (e.button >= 1) e.preventDefault();
        const now = performance.now();
        const dt = lastMouseEventTs > 0 ? `+${Math.round(now - lastMouseEventTs)}ms` : "0ms";
        lastMouseEventTs = now;
        if (mouseHintEl) mouseHintEl.textContent = `${formatButton(e.button)} UP`;
        appendLogItem(mouseLogEl, mouseEmptyEl, `<span class="icon">&#57998;</span>`, `${formatButton(e.button)} up`, `Button ${e.button}`, dt);
    });

    mousePad?.addEventListener("auxclick", (e) => {
        if (activeTab === "mouse") e.preventDefault();
    });
    mousePad?.addEventListener("contextmenu", (e) => {
        if (activeTab === "mouse") e.preventDefault();
    });

    mousePad?.addEventListener(
        "wheel",
        (e) => {
            if (activeTab !== "mouse") return;
            e.preventDefault();
            mouseScrolls += 1;
            if (mouseScrollsEl) mouseScrollsEl.textContent = String(mouseScrolls);
            const now = performance.now();
            const dt = lastMouseEventTs > 0 ? `+${Math.round(now - lastMouseEventTs)}ms` : "0ms";
            lastMouseEventTs = now;
            const dir = e.deltaY < 0 ? "Scroll Up" : "Scroll Down";
            if (mouseHintEl) mouseHintEl.textContent = dir.toUpperCase();
            appendLogItem(mouseLogEl, mouseEmptyEl, `<span class="icon">&#57998;</span>`, dir, `ΔY: ${Math.round(e.deltaY)}`, dt);
        },
        { passive: false },
    );

    mouseResetBtn?.addEventListener("click", () => {
        mouseClicks = 0;
        mouseScrolls = 0;
        peakHz = 0;
        lastMoveTs = 0;
        lastMouseEventTs = 0;
        moveDeltas.length = 0;
        if (mouseHzEl) mouseHzEl.textContent = "~0 Hz";
        if (mousePeakEl) mousePeakEl.textContent = "~0 Hz";
        if (mouseAvgEl) mouseAvgEl.textContent = "-";
        if (mouseClicksEl) mouseClicksEl.textContent = "0";
        if (mouseScrollsEl) mouseScrollsEl.textContent = "0";
        if (mouseHintEl) mouseHintEl.textContent = t("input_test.mouse_hint", "APPROX. POLLING RATE, MOVE OR CLICK");
        if (mouseLogEl) mouseLogEl.querySelectorAll(".macro-action-item").forEach((el) => el.remove());
        if (mouseEmptyEl) mouseEmptyEl.style.display = "flex";
    });

    const kbLast = document.getElementById("kb-tester-last");
    const kbCode = document.getElementById("kb-tester-code");
    const kbReset = document.getElementById("kb-tester-reset");
    const kbContainer = document.getElementById("sb-kb-container");
    const kbMenuBtn = document.getElementById("sb-kb-menu-btn");
    const kbBackBtn = document.getElementById("sb-kb-back-btn");
    const kbLog = document.getElementById("kb-tester-log");
    const kbEmpty = document.getElementById("kb-tester-empty");
    const kbStatHeld = document.getElementById("kb-stat-held");
    const kbStatNkro = document.getElementById("kb-stat-nkro");
    const kbStatHold = document.getElementById("kb-stat-hold");
    const kbStatPresses = document.getElementById("kb-stat-presses");

    const heldKeys = new Set<string>();
    const keyDownAt = new Map<string, number>();
    let maxNkro = 0;
    let kbPresses = 0;
    let holdSum = 0;
    let holdCount = 0;

    function updateKbStatus() {
        if (kbStatHeld) kbStatHeld.textContent = String(heldKeys.size);
        if (kbStatNkro) kbStatNkro.textContent = String(maxNkro);
        if (kbStatHold) kbStatHold.textContent = holdCount > 0 ? formatMs(holdSum / holdCount) : "-";
        if (kbStatPresses) kbStatPresses.textContent = String(kbPresses);
    }

    updateKbStatus();

    kbMenuBtn?.addEventListener("click", () => {
        kbContainer?.classList.toggle("numpad-active");
    });
    kbBackBtn?.addEventListener("click", () => {
        kbContainer?.classList.remove("numpad-active");
    });

    kbReset?.addEventListener("click", () => {
        heldKeys.clear();
        keyDownAt.clear();
        maxNkro = 0;
        kbPresses = 0;
        holdSum = 0;
        holdCount = 0;
        kbContainer?.querySelectorAll(".kb-key").forEach((el) => {
            el.classList.remove("active");
        });
        if (kbLast) kbLast.textContent = "...";
        if (kbCode) kbCode.textContent = "-";
        updateKbStatus();
        if (kbLog) kbLog.querySelectorAll(".macro-action-item").forEach((el) => el.remove());
        if (kbEmpty) kbEmpty.style.display = "flex";
    });

    const pad = document.getElementById("sandbox-pad");
    const readout = document.getElementById("sandbox-readout");
    const coords = document.getElementById("sandbox-coords");
    const deltaEl = document.getElementById("sandbox-delta");
    const summaryEl = document.getElementById("sandbox-summary");
    const sbClear = document.getElementById("sandbox-clear-btn");
    const sbLog = document.getElementById("sandbox-log");
    const sbEmpty = document.getElementById("sandbox-empty");
    const sbStatHits = document.getElementById("sb-stat-hits");
    const sbStatRate = document.getElementById("sb-stat-rate");
    const sbStatAvg = document.getElementById("sb-stat-avg");
    const sbStatMinMax = document.getElementById("sb-stat-minmax");

    let clicks = 0;
    let keys = 0;
    let scrolls = 0;
    let firstHitAt = 0;
    let lastSbAt = 0;
    const sbDeltas: number[] = [];

    function updateMacroStats() {
        const total = clicks + keys + scrolls;
        if (sbStatHits) sbStatHits.textContent = String(total);
        if (total > 1 && firstHitAt > 0) {
            const elapsedSec = Math.max(0.05, (lastSbAt - firstHitAt) / 1000);
            if (sbStatRate) sbStatRate.textContent = `${(total / elapsedSec).toFixed(1)}/s`;
        } else if (sbStatRate) {
            sbStatRate.textContent = "0.0/s";
        }
        if (sbDeltas.length > 0) {
            const avg = sbDeltas.reduce((s, v) => s + v, 0) / sbDeltas.length;
            const min = Math.min(...sbDeltas);
            const max = Math.max(...sbDeltas);
            if (sbStatAvg) sbStatAvg.textContent = formatMs(avg);
            if (sbStatMinMax) sbStatMinMax.textContent = `${Math.round(min)}/${Math.round(max)}ms`;
        } else {
            if (sbStatAvg) sbStatAvg.textContent = "-";
            if (sbStatMinMax) sbStatMinMax.textContent = "-";
        }
        if (summaryEl) {
            summaryEl.textContent = `${t("input_test.sandbox_clicks", "Clicks:")} ${clicks}, ${t("input_test.sandbox_keys", "Keys:")} ${keys}, ${t("input_test.sandbox_scrolls", "Scroll:")} ${scrolls}`;
        }
    }

    function logSandbox(title: string, details: string, iconHtml: string, countDelta = true) {
        const now = performance.now();
        if (firstHitAt === 0) firstHitAt = now;
        const rawDelta = lastSbAt > 0 ? now - lastSbAt : 0;
        if (countDelta && lastSbAt > 0 && rawDelta < 10000) {
            sbDeltas.push(rawDelta);
            if (sbDeltas.length > 120) sbDeltas.shift();
        }
        const delta = lastSbAt > 0 ? `+${Math.round(rawDelta)}ms` : "0ms";
        lastSbAt = now;
        if (readout) readout.textContent = title;
        if (deltaEl) deltaEl.textContent = delta;
        updateMacroStats();
        appendLogItem(sbLog, sbEmpty, iconHtml, title, details, delta);
    }

    pad?.addEventListener("pointermove", (e) => {
        if (activeTab !== "macro") return;
        const rect = pad.getBoundingClientRect();
        if (coords) {
            coords.textContent = `X: ${Math.round(e.clientX - rect.left)}, Y: ${Math.round(e.clientY - rect.top)}`;
        }
    });

    pad?.addEventListener("mousedown", (e) => {
        if (activeTab !== "macro") return;
        if (e.button >= 1) e.preventDefault();
        pad.classList.add("clicking");
        clicks += 1;
        const rect = pad.getBoundingClientRect();
        const pos = `X: ${Math.round(e.clientX - rect.left)}, Y: ${Math.round(e.clientY - rect.top)}`;
        logSandbox(`${formatButton(e.button)} down`, pos, `<span class="icon">&#57998;</span>`);
    });

    pad?.addEventListener("mouseup", (e) => {
        pad.classList.remove("clicking");
        if (activeTab !== "macro") return;
        if (e.button >= 1) e.preventDefault();
        const rect = pad.getBoundingClientRect();
        const pos = `X: ${Math.round(e.clientX - rect.left)}, Y: ${Math.round(e.clientY - rect.top)}`;
        logSandbox(`${formatButton(e.button)} up`, pos, `<span class="icon">&#57998;</span>`, false);
    });

    pad?.addEventListener("auxclick", (e) => {
        if (activeTab === "macro") e.preventDefault();
    });
    pad?.addEventListener("contextmenu", (e) => {
        if (activeTab === "macro") e.preventDefault();
    });

    pad?.addEventListener(
        "wheel",
        (e) => {
            if (activeTab !== "macro") return;
            e.preventDefault();
            scrolls += 1;
            const dir = e.deltaY < 0 ? "Up" : "Down";
            logSandbox(`Scroll ${dir}`, `ΔY: ${Math.round(e.deltaY)}`, `<span class="icon">&#58405;</span>`);
        },
        { passive: false },
    );

    sbClear?.addEventListener("click", () => {
        clicks = 0;
        keys = 0;
        scrolls = 0;
        firstHitAt = 0;
        lastSbAt = 0;
        sbDeltas.length = 0;
        if (readout) readout.textContent = t("input_test.sandbox_ready", "READY");
        if (deltaEl) deltaEl.textContent = t("input_test.sandbox_target_hint", "TARGET PAD, RUN AUTOCLICKER OR MACRO HERE");
        if (summaryEl) summaryEl.textContent = t("input_test.sandbox_empty", "Waiting for mouse or keyboard input...");
        if (sbStatHits) sbStatHits.textContent = "0";
        if (sbStatRate) sbStatRate.textContent = "0.0/s";
        if (sbStatAvg) sbStatAvg.textContent = "-";
        if (sbStatMinMax) sbStatMinMax.textContent = "-";
        if (sbLog) sbLog.querySelectorAll(".macro-action-item").forEach((el) => el.remove());
        if (sbEmpty) sbEmpty.style.display = "flex";
    });

    window.addEventListener(
        "keydown",
        (e) => {
            if (activeTab === "keyboard") {
                e.preventDefault();
                const code = e.code || e.key;
                const label = e.key === " " ? "Space" : e.key.toUpperCase();
                heldKeys.add(code);
                if (heldKeys.size > maxNkro) maxNkro = heldKeys.size;
                if (!e.repeat) {
                    kbPresses += 1;
                    keyDownAt.set(code, performance.now());
                }
                if (kbLast) kbLast.textContent = label;
                if (kbCode) kbCode.textContent = code;
                updateKbStatus();
                kbContainer?.querySelectorAll<HTMLElement>(`.kb-key[data-code="${code}"]`).forEach((el) => {
                    el.classList.add("active");
                });
                if (!e.repeat) {
                    appendLogItem(
                        kbLog,
                        kbEmpty,
                        `<span class="icon">&#57988;</span>`,
                        label,
                        `${code}, NKRO ${heldKeys.size}`,
                        "DOWN",
                    );
                }
            } else if (activeTab === "macro") {
                if (e.repeat) return;
                e.preventDefault();
                keys += 1;
                const label = e.key === " " ? "Space" : e.key;
                logSandbox(`Down ${label}`, e.code, `<span class="icon">&#57988;</span>`);
            }
        },
        true,
    );

    window.addEventListener(
        "keyup",
        (e) => {
            if (activeTab === "keyboard") {
                e.preventDefault();
                const code = e.code || e.key;
                const label = e.key === " " ? "Space" : e.key.toUpperCase();
                heldKeys.delete(code);
                const downAt = keyDownAt.get(code);
                if (downAt !== undefined) {
                    keyDownAt.delete(code);
                    holdSum += performance.now() - downAt;
                    holdCount += 1;
                }
                updateKbStatus();
                kbContainer?.querySelectorAll<HTMLElement>(`.kb-key[data-code="${code}"]`).forEach((el) => {
                    el.classList.remove("active");
                });
                appendLogItem(
                    kbLog,
                    kbEmpty,
                    `<span class="icon">&#57988;</span>`,
                    label,
                    `${code}, NKRO ${heldKeys.size}`,
                    "UP",
                );
            } else if (activeTab === "macro") {
                e.preventDefault();
                const label = e.key === " " ? "Space" : e.key;
                logSandbox(`Up ${label}`, e.code, `<span class="icon">&#57988;</span>`, false);
            }
        },
        true,
    );

    window.addEventListener("blur", () => {
        heldKeys.clear();
        keyDownAt.clear();
        kbContainer?.querySelectorAll<HTMLElement>(".kb-key.active").forEach((el) => el.classList.remove("active"));
        clickArea?.classList.remove("clicking");
        mousePad?.classList.remove("clicking");
        pad?.classList.remove("clicking");
        document.querySelectorAll("[data-m-btn].active").forEach((el) => el.classList.remove("active"));
        updateKbStatus();
    });
});
