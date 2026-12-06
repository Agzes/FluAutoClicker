import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getPlatformCapabilities } from "./platform-capabilities";
import { updateSliderFill, updateIndicator, formatDuration } from "./utils";
import { t } from "./i18n";

export type AppMode = "mouse" | "keyboard" | "macro";

function isAppMode(value: string | undefined | null): value is AppMode {
    return value === "mouse" || value === "keyboard" || value === "macro";
}

export function getSelectedMode(): AppMode {
    const activeTab = document.querySelector<HTMLElement>(
        ".mode-tabs .tab.active",
    );
    const activeSection = document.querySelector<HTMLElement>(
        ".content-section.active",
    );
    const tabMode = activeTab?.dataset.tab;
    const sectionMode = activeSection?.id.endsWith("-section")
        ? activeSection.id.slice(0, -"section".length - 1)
        : null;

    if (isAppMode(tabMode)) {
        return tabMode;
    }

    if (isAppMode(sectionMode)) {
        return sectionMode;
    }

    return "mouse";
}

export function setSelectedMode(mode: AppMode) {
    const tabs = document.querySelectorAll<HTMLElement>(".mode-tabs .tab");
    const sections = document.querySelectorAll<HTMLElement>(".content-section");
    const tabContainer = document.querySelector<HTMLElement>(".mode-tabs");
    const targetTab = document.querySelector<HTMLElement>(
        `.mode-tabs .tab[data-tab="${mode}"]`,
    );
    const activeElement = document.activeElement;

    if (
        activeElement instanceof HTMLElement &&
        activeElement !== document.body &&
        !activeElement.classList.contains("tab")
    ) {
        activeElement.blur();
    }

    tabs.forEach((tab) => {
        const selected = tab.dataset.tab === mode;
        tab.classList.toggle("active", selected);
        tab.setAttribute("aria-selected", String(selected));
    });
    sections.forEach((section) =>
        section.classList.toggle("active", section.id === `${mode}-section`),
    );

    if (tabContainer && targetTab) {
        updateIndicator(tabContainer, targetTab);
    }

    const content = document.getElementById("content");
    if (content) {
        content.classList.toggle("macro-content-active", mode === "macro");
        content.scrollTop = 0;
        requestAnimationFrame(() => {
            content.scrollTop = 0;
        });
    }

    void invoke("set_active_app_mode", { mode }).catch((error) => {
        console.error("Failed to sync active app mode", error);
    });

    const updateCPSFn = (window as any).flu_update_cps;
    if (typeof updateCPSFn === "function") {
        updateCPSFn();
    }

    window.dispatchEvent(new CustomEvent("flu:mode-changed", { detail: mode }));
}

export function initInputs() {
    let isLinux = false;
    void getPlatformCapabilities().then((capabilities) => {
        isLinux = capabilities.os === "linux";
        updateCPS();
    });

    let sliderResizeFrame = 0;
    const refreshVisibleSliderFills = () => {
        sliderResizeFrame = 0;
        document.querySelectorAll(".interval-slider").forEach((slider) => {
            const input = slider as HTMLInputElement;
            if (input.clientWidth > 0) updateSliderFill(input);
        });
    };
    const scheduleSliderResizeRefresh = () => {
        if (sliderResizeFrame) cancelAnimationFrame(sliderResizeFrame);
        sliderResizeFrame = requestAnimationFrame(refreshVisibleSliderFills);
    };

    window.addEventListener("resize", scheduleSliderResizeRefresh);

    const INTRA_CLICK_GAP_MS = 25;

    function readTimingMs(prefix: "mouse" | "kb"): number {
        const h =
            parseInt(
                (document.getElementById(`${prefix}-hours`) as HTMLInputElement)
                    ?.value,
            ) || 0;
        const m =
            parseInt(
                (
                    document.getElementById(
                        `${prefix}-minutes`,
                    ) as HTMLInputElement
                )?.value,
            ) || 0;
        const s =
            parseInt(
                (
                    document.getElementById(
                        `${prefix}-seconds`,
                    ) as HTMLInputElement
                )?.value,
            ) || 0;
        const ms =
            parseInt(
                (document.getElementById(`${prefix}-ms`) as HTMLInputElement)
                    ?.value,
            ) || 0;
        return h * 3600000 + m * 60000 + s * 1000 + ms;
    }

    function readHoldDurationMs(
        durationId: string,
        unitToggleId: string,
    ): number {
        const raw =
            parseInt(
                (document.getElementById(durationId) as HTMLInputElement)
                    ?.value,
            ) || 0;
        const unit =
            document
                .querySelector(`#${unitToggleId} .toggle-option.active`)
                ?.getAttribute("data-value") || "ms";
        return Math.max(0, unit === "s" ? raw * 1000 : raw);
    }

    function getEffectiveCps(mode: "mouse" | "keyboard"): number | null {
        const intervalMs = readTimingMs(mode === "keyboard" ? "kb" : "mouse");

        if (mode === "keyboard") {
            const kbMode =
                document
                    .querySelector("#kb-mode-toggle .toggle-option.active")
                    ?.getAttribute("data-value") || "press";
            const holdMs =
                kbMode === "hold"
                    ? readHoldDurationMs(
                          "kb-hold-duration",
                          "kb-hold-mode-toggle",
                      )
                    : 0;
            const cycleMs = intervalMs + holdMs;
            return cycleMs < 3 ? null : 1000 / cycleMs;
        }

        const clickMode =
            document
                .querySelector("#press-hold-toggle .toggle-option.active")
                ?.getAttribute("data-value") || "press";
        if (clickMode === "hold") {
            const holdMs = readHoldDurationMs(
                "mouse-hold-duration",
                "mouse-hold-mode-toggle",
            );
            const cycleMs = intervalMs + holdMs;
            return cycleMs < 3 ? null : 1000 / cycleMs;
        }

        const clickType =
            document
                .querySelector("#mouse-click-type-toggle .toggle-option.active")
                ?.getAttribute("data-value") || "single";
        const clicksPerCycle =
            clickType === "triple" ? 3 : clickType === "double" ? 2 : 1;
        const cycleMs = intervalMs + (clicksPerCycle - 1) * INTRA_CLICK_GAP_MS;
        return cycleMs < 3 ? null : (clicksPerCycle * 1000) / cycleMs;
    }

    function updateCPS() {
        const mode = getSelectedMode();
        const cpsEl = document.querySelector(".start-cps");
        if (!cpsEl) return;

        if (mode === "macro") {
            const totalMs = (window as any).flu_macro_duration || 0;
            cpsEl.textContent = t("cps_test.show_duration", undefined, {
                duration: formatDuration(totalMs),
            });
            return;
        }

        const effectiveCps = getEffectiveCps(mode);
        if (effectiveCps !== null) {
            const formattedCps =
                effectiveCps < 0.1
                    ? effectiveCps.toFixed(2)
                    : effectiveCps.toFixed(1);
            cpsEl.textContent = t("cps_test.show_cps", undefined, {
                cps: formattedCps,
            });
        } else {
            cpsEl.textContent = t("cps_test.infinity");
        }

        if (mode === "mouse") {
            const totalMs = readTimingMs("mouse");
            const runtimeCps =
                totalMs === 0
                    ? isLinux
                        ? 0
                        : 10000
                    : Math.max(1, Math.round(1000 / totalMs));
            invoke("set_cps", { cps: runtimeCps });
        }
    }

    (window as any).flu_update_cps = updateCPS;
    window.addEventListener("settings-applied", updateCPS);

    [
        "mouse-hours",
        "mouse-minutes",
        "mouse-seconds",
        "mouse-ms",
        "mouse-variation",
        "mouse-hold-duration",
    ].forEach((id) => {
        document.getElementById(id)?.addEventListener("input", updateCPS);
    });

    [
        "#press-hold-toggle .toggle-option",
        "#mouse-hold-mode-toggle .toggle-option",
        "#mouse-click-type-toggle .toggle-option",
    ].forEach((selector) => {
        document.querySelectorAll(selector).forEach((opt) => {
            opt.addEventListener("click", () => {
                requestAnimationFrame(updateCPS);
            });
        });
    });

    [
        "#kb-mode-toggle .toggle-option",
        "#kb-hold-mode-toggle .toggle-option",
    ].forEach((selector) => {
        document.querySelectorAll(selector).forEach((opt) => {
            opt.addEventListener("click", () => {
                requestAnimationFrame(updateCPS);
            });
        });
    });

    updateCPS();

    const mouseSlider = document.getElementById(
        "mouse-slider",
    ) as HTMLInputElement;
    const mouseMs = document.getElementById("mouse-ms") as HTMLInputElement;
    if (mouseSlider && mouseMs) {
        mouseSlider.addEventListener("input", () => {
            mouseMs.value = mouseSlider.value;
            updateCPS();
            updateSliderFill(mouseSlider);
        });
        mouseMs.addEventListener("input", () => {
            const val = parseInt(mouseMs.value) || 0;
            mouseSlider.value = Math.min(val, 1000).toString();
            updateCPS();
            updateSliderFill(mouseSlider);
        });
        updateSliderFill(mouseSlider);
    }

    const kbSlider = document.getElementById("kb-slider") as HTMLInputElement;
    const kbMs = document.getElementById("kb-ms") as HTMLInputElement;
    const kbVariation = document.getElementById(
        "kb-variation",
    ) as HTMLInputElement;
    if (kbSlider && kbMs) {
        function updateKbCps() {
            const totalMs = readTimingMs("kb");
            const cps = totalMs > 0 ? Math.round(1000 / totalMs) : 10000;
            invoke("set_keyboard_cps", { cps });
            invoke("set_keyboard_interval_ms", { intervalMs: totalMs });

            const variation = parseInt(kbVariation?.value) || 0;
            invoke("set_keyboard_variation_ms", { variation });
            updateCPS();
        }

        ["kb-hours", "kb-minutes", "kb-seconds"].forEach((id) => {
            document.getElementById(id)?.addEventListener("input", updateKbCps);
        });
        document
            .getElementById("kb-hold-duration")
            ?.addEventListener("input", updateCPS);

        kbSlider.addEventListener("input", () => {
            kbMs.value = kbSlider.value;
            updateSliderFill(kbSlider);
            updateKbCps();
        });
        kbMs.addEventListener("input", () => {
            const val = parseInt(kbMs.value) || 0;
            kbSlider.value = Math.min(val, 1000).toString();
            updateSliderFill(kbSlider);
            updateKbCps();
        });

        if (kbVariation) {
            kbVariation.addEventListener("input", () => {
                const variation = parseInt(kbVariation.value) || 0;
                invoke("set_keyboard_variation_ms", { variation });
            });
        }
        updateKbCps();
    }

    const numInputs = document.querySelectorAll('input[type="number"]');
    numInputs.forEach((input) => {
        const inputEl = input as HTMLInputElement;
        inputEl.addEventListener("focus", () => {
            if (inputEl.value === "0") {
                inputEl.value = "";
            } else {
                inputEl.select();
            }
        });
        inputEl.addEventListener("blur", () => {
            if (inputEl.value === "") {
                inputEl.value = "0";
                inputEl.dispatchEvent(new Event("input"));
            }
        });
        inputEl.addEventListener(
            "wheel",
            (e: any) => {
                e.preventDefault();
                const step = parseFloat(inputEl.getAttribute("step") || "1");
                const val = parseFloat(inputEl.value) || 0;
                inputEl.value = (
                    e.deltaY < 0 ? val + step : Math.max(0, val - step)
                ).toString();
                inputEl.dispatchEvent(new Event("input"));
            },
            { passive: false },
        );
    });

    updateCPS();
}

export function initTabs(
    updateIndicatorFn: typeof updateIndicator,
    createSlideIndicatorFn: any,
) {
    const tabContainer = document.querySelector<HTMLElement>(".mode-tabs");
    const tabs = document.querySelectorAll<HTMLElement>(".mode-tabs .tab");
    const sections = document.querySelectorAll<HTMLElement>(".content-section");

    if (tabContainer) {
        let cachedFullWidth = 0;
        const syncTabLabelWidths = () => {
            tabs.forEach((tab) => {
                const label = tab.querySelector<HTMLElement>(".tab-label");
                if (!label) return;
                label.style.removeProperty("--tab-label-w");
                const prevWeight = label.style.fontWeight;
                label.style.fontWeight = "500";
                const naturalWidth = Math.ceil(
                    Math.max(
                        label.scrollWidth,
                        label.getBoundingClientRect().width,
                    ),
                ) + 2;
                label.style.fontWeight = prevWeight;
                if (naturalWidth > 2) {
                    label.style.setProperty("--tab-label-w", `${naturalWidth}px`);
                }
            });
        };

        const measureFullWidth = () => {
            const wasCompact = tabContainer.classList.contains("compact");
            if (wasCompact) {
                tabContainer.classList.remove("compact");
            }
            syncTabLabelWidths();
            cachedFullWidth = tabContainer.offsetWidth;
            if (wasCompact) {
                tabContainer.classList.add("compact");
            }
        };

        const updateModeTabsCompact = (remeasure = false) => {
            const header = tabContainer.closest("header");
            if (!header) return;

            if (remeasure || cachedFullWidth === 0) {
                measureFullWidth();
            }

            const titleGroup = header.querySelector<HTMLElement>(".title-group");
            const windowControls =
                header.querySelector<HTMLElement>(".window-controls");
            const leftSpace = (titleGroup?.offsetWidth ?? 0) + 14;
            const rightSpace = (windowControls?.offsetWidth ?? 0) + 14;
            const availableWidth =
                header.clientWidth - 2 * Math.max(leftSpace, rightSpace);

            const shouldCompact = cachedFullWidth > availableWidth;
            const changed =
                tabContainer.classList.contains("compact") !== shouldCompact;
            tabContainer.classList.toggle("compact", shouldCompact);

            if (changed || remeasure) {
                const activeTab = tabContainer.querySelector(".tab.active");
                if (activeTab) {
                    createSlideIndicatorFn(tabContainer, activeTab, true);
                }
            }
        };

        updateModeTabsCompact(true);

        const header = tabContainer.closest("header");
        if (typeof ResizeObserver !== "undefined") {
            if (header) {
                const headerObserver = new ResizeObserver(() => {
                    updateModeTabsCompact(false);
                });
                headerObserver.observe(header);
            }

            const tabObserver = new ResizeObserver(() => {
                const activeTab = tabContainer.querySelector(".tab.active");
                if (!activeTab) return;
                updateIndicatorFn(tabContainer, activeTab, undefined, true);
            });
            tabs.forEach((tab) => tabObserver.observe(tab));
        }

        tabContainer.addEventListener("transitionend", (event: TransitionEvent) => {
            if (
                event.propertyName === "width" ||
                event.propertyName === "padding-left" ||
                event.propertyName === "padding-right" ||
                event.propertyName === "gap"
            ) {
                const activeTab = tabContainer.querySelector(".tab.active");
                if (activeTab) {
                    updateIndicatorFn(tabContainer, activeTab, undefined, true);
                }
            }
        });

        window.addEventListener("flu-mode-tabs-layout", () => {
            updateModeTabsCompact(true);
        });
        document.fonts?.ready.then(() => {
            updateModeTabsCompact(true);
        });
        window.addEventListener("resize", () => {
            updateModeTabsCompact(false);
        });
    }

    tabContainer?.addEventListener("keydown", (event: KeyboardEvent) => {
        if (
            !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
        ) {
            return;
        }
        const tabList = Array.from(tabs);
        const current = document.activeElement as HTMLElement | null;
        const index = current ? tabList.indexOf(current) : -1;
        if (index === -1) return;

        event.preventDefault();
        let nextIndex = index;
        if (event.key === "ArrowLeft") {
            nextIndex = (index - 1 + tabList.length) % tabList.length;
        } else if (event.key === "ArrowRight") {
            nextIndex = (index + 1) % tabList.length;
        } else if (event.key === "Home") {
            nextIndex = 0;
        } else if (event.key === "End") {
            nextIndex = tabList.length - 1;
        }

        const nextTab = tabList[nextIndex] as HTMLElement;
        nextTab.focus();
        nextTab.click();
    });

    tabs.forEach((tab) => {
        tab.addEventListener("click", async () => {
            const targetTab = tab.dataset.tab;
            if (!isAppMode(targetTab)) {
                return;
            }

            const startBtn = document.getElementById("start-btn");
            const isRunning = startBtn?.classList.contains("running");
            const activeTabEl = document.querySelector(
                ".mode-tabs .tab.active",
            );
            const activeTabName = (activeTabEl as HTMLElement | null)?.dataset
                .tab;

            if (isRunning && isAppMode(activeTabName)) {
                if (targetTab !== activeTabName) {
                    if (activeTabEl) {
                        activeTabEl.classList.remove("lock-flash");
                        void (activeTabEl as HTMLElement).offsetWidth;
                        activeTabEl.classList.add("lock-flash");
                        setTimeout(() => {
                            activeTabEl.classList.remove("lock-flash");
                        }, 400);
                    }
                    return;
                }
            }

            setSelectedMode(targetTab);

            sections.forEach((section) => {
                if (section.id === `${targetTab}-section`) {
                    requestAnimationFrame(() => {
                        section
                            .querySelectorAll(".toggle-row, .multi-button-row")
                            .forEach((row) => {
                                const activeBtn = row.querySelector(".active");
                                if (activeBtn) {
                                    updateIndicatorFn(row, activeBtn, undefined, true);
                                }
                            });
                    });
                }
            });
        });
    });

    const syncPressedStates = () => {
        document
            .querySelectorAll<HTMLElement>(
                ".multi-btn, .toggle-option, .segment-btn, .kb-key, .accent-preset-btn",
            )
            .forEach((element) => {
                element.setAttribute(
                    "aria-pressed",
                    String(element.classList.contains("active")),
                );
            });
    };

    syncPressedStates();
    document.addEventListener(
        "click",
        () => requestAnimationFrame(syncPressedStates),
        true,
    );
    window.addEventListener("settings-applied", syncPressedStates);
    window.addEventListener("flu:mode-changed", syncPressedStates);

    void listen<{ mode?: string }>("tray-mode-changed", (event) => {
        const mode = event.payload?.mode;
        if (isAppMode(mode)) {
            setSelectedMode(mode);
        }
    });
}

export function updateTabStates() {
    const startBtn = document.getElementById("start-btn");
    const isRunning = startBtn?.classList.contains("running");
    const activeTabEl = document.querySelector(".mode-tabs .tab.active");
    const activeTabName = (activeTabEl as HTMLElement | null)?.dataset.tab;

    const tabs = document.querySelectorAll<HTMLElement>(".mode-tabs .tab");
    tabs.forEach((tab) => {
        const tabName = tab.dataset.tab;
        const disabled = isRunning && isAppMode(activeTabName) && tabName !== activeTabName;
        tab.classList.toggle("disabled", disabled);
        tab.setAttribute("aria-disabled", String(disabled));
    });
}
