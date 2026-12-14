import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { save } from "@tauri-apps/plugin-dialog";
import { closeDrawer, openDrawer } from "../drawer";
import { notify } from "../notifications";
import { createSlideIndicator } from "../utils";
import { t } from "../i18n";
import { toBackendConfig } from "./backend";
import {
    applyMouseButtonSupport,
    gatherConfig,
    generateConfigUi,
    setupConfigListeners,
} from "./config-ui";
import { initBatchEdit } from "./batch-edit";
import {
    initRecordingSettingsUi,
    syncRecordingOptionsToUi,
    applyRecordAvailability,
    setMacroRecordingState,
} from "./recording";
import { applyRepeatModeToUi, initRepeatSettingsListeners, refreshMacroRepeatIndicators } from "./repeat";
import {
    getSelectedMacroActionIds,
    renderActions,
    loadActionsFromBackend,
    updateCurrentActionHighlight,
    initMacroEditorShortcuts,
} from "./render";
import { initMacroScrollbar } from "./scrollbar";
import { macroState } from "./state";
import type {
    MacroActionType,
    MacroCapabilities,
    MacroRecordingOptions,
    MacroRepeatState,
} from "./types";

let macroReadyPromise: Promise<void> | null = null;

function initRecordButton(recordButton: HTMLElement | null) {
    if (!recordButton) {
        return;
    }

    let stoppedOnPointerDown = false;

    recordButton.addEventListener("pointerdown", () => {
        if (!recordButton.classList.contains("active")) {
            return;
        }
        stoppedOnPointerDown = true;
        void invoke("stop_macro_recording")
            .then(() => {
                notify(
                    t("macro.recording_stopped", "Macro recording stopped"),
                    "info",
                    1800,
                );
            })
            .catch((error) => {
                notify(
                    error instanceof Error ? error.message : String(error),
                    "error",
                    3200,
                );
            });
    });

    recordButton.addEventListener("click", async () => {
        if (stoppedOnPointerDown) {
            stoppedOnPointerDown = false;
            return;
        }
        if (!macroState.capabilities.recording_supported) {
            notify(
                macroState.capabilities.recording_reason ||
                    t(
                        "macro.recording_unavailable",
                        "Live macro recording is not available on this system.",
                    ),
                "warning",
                3600,
            );
            return;
        }

        const playerState = await invoke<string>("get_macro_player_state");
        try {
            if (playerState === "recording") {
                await invoke("stop_macro_recording");
                notify(
                    t("macro.recording_stopped", "Macro recording stopped"),
                    "info",
                    1800,
                );
            } else {
                await invoke("start_macro_recording");
                notify(
                    t(
                        "macro.recording_started",
                        "Recording started. New actions will be added to this macro.",
                    ),
                    "success",
                    2600,
                );
            }
        } catch (error) {
            notify(
                error instanceof Error ? error.message : String(error),
                "error",
                3200,
            );
        }
    });
}

function initAddActionDrawer() {
    const selectionView = document.getElementById("macro-add-selection-view");
    const configView = document.getElementById("macro-config-view");
    const configContent = document.getElementById("macro-config-content");
    const configTitle = document.getElementById("macro-config-title");
    const saveButton = document.getElementById("macro-config-save");
    const backButton = document.getElementById("macro-config-back");

    if (
        !selectionView ||
        !configView ||
        !configContent ||
        !configTitle
    ) {
        return;
    }

    const quickAddTypes = ["mouse", "move", "keyboard", "sleep", "scroll"] as const;
    const lastQuickConfig: Record<string, Record<string, unknown>> = {
        mouse: {
            type: "mouse",
            button: "left",
            action: "press",
            clicks: 1,
            position: null,
        },
        move: {
            type: "move",
            x: 0,
            y: 0,
            style: "instant",
        },
        keyboard: {
            type: "keyboard",
            key: "a",
            modifiers: [],
            action: "press",
        },
        sleep: {
            type: "sleep",
            duration_ms: 100,
        },
        scroll: {
            type: "scroll",
            clicks: -1,
        },
    };

    let currentType: MacroActionType | null = null;
    let editingActionId: number | null = null;
    let quickAddBusy = false;

    const showSelectionView = () => {
        editingActionId = null;
        selectionView.style.display = "flex";
        selectionView.classList.remove("view-fade-in");
        void selectionView.offsetWidth;
        selectionView.classList.add("view-fade-in");
        configView.style.display = "none";
    };

    const syncConfigIndicators = () => {
        window.setTimeout(() => {
            configContent
                .querySelectorAll(".toggle-row, .multi-button-row")
                .forEach((row) => {
                    const activeButton =
                        row.querySelector<HTMLElement>(".active");
                    if (!activeButton) {
                        return;
                    }

                    createSlideIndicator(row, activeButton, true);
                    if (activeButton.dataset.value === "hold") {
                        row.parentElement
                            ?.querySelector(".expandable-content")
                            ?.classList.add("expanded");
                    }
                    if (activeButton.dataset.value === "custom") {
                        document
                            .getElementById("cfg-mouse-coord-section")
                            ?.classList.add("expanded");
                    }
                });
        }, 50);
    };

    const openConfigDrawerFor = (
        actionType: MacroActionType,
        options: {
            editingId?: number | null;
            rawConfig?: Record<string, unknown>;
            showBack?: boolean;
        } = {},
    ) => {
        editingActionId = options.editingId ?? null;
        currentType = actionType;
        selectionView.style.display = "none";
        configView.style.display = "flex";
        configView.classList.remove("view-fade-in");
        void configView.offsetWidth;
        configView.classList.add("view-fade-in");

        if (backButton) {
            backButton.style.display = options.showBack ? "" : "none";
        }

        configTitle.textContent = t(
            "macro.configure_action",
            "Configure {type} Action",
            {
                type:
                    currentType.charAt(0).toUpperCase() +
                    currentType.slice(1),
            },
        );
        configContent.innerHTML = generateConfigUi(currentType);
        applyMouseButtonSupport(configContent);
        setupConfigListeners(currentType, configContent, options.rawConfig);

        openDrawer(
            "section-macro-add",
            editingActionId !== null
                ? t("macro.drawer.edit_title", "Edit Macro Action")
                : t("macro.drawer.add_title", "Add Macro Action"),
            editingActionId !== null ? "&#57714;" : "&#58490;",
        );
        syncConfigIndicators();
    };

    document.querySelectorAll(".macro-add-item-trigger").forEach((trigger) => {
        trigger.addEventListener("click", () => {
            const actionType = trigger.getAttribute("data-action");
            if (
                !actionType ||
                !quickAddTypes.includes(actionType as (typeof quickAddTypes)[number])
            ) {
                return;
            }

            openConfigDrawerFor(actionType as MacroActionType, { showBack: true });
        });
    });

    const quickAddActionAt = async (
        actionType: (typeof quickAddTypes)[number],
        placement: { afterId?: number | null; beforeId?: number | null },
    ) => {
        if (quickAddBusy) {
            return;
        }
        const payload = lastQuickConfig[actionType];
        if (!payload) {
            return;
        }

        quickAddBusy = true;
        try {
            const afterId = placement.afterId ?? null;
            const beforeId = placement.beforeId ?? null;
            const newIds = await invoke<number[]>("add_macro_actions", {
                actionJsons: [JSON.stringify(payload)],
                action_jsons: [JSON.stringify(payload)],
                afterId,
                after_id: afterId,
                beforeId,
                before_id: beforeId,
            });
            await loadActionsFromBackend({ animateNew: true });
            const insertedId = newIds[0];
            if (insertedId !== undefined) {
                const listItem = document.querySelector<HTMLElement>(
                    `.macro-action-item[data-action-id="${insertedId}"]`,
                );
                listItem?.scrollIntoView({
                    block: "nearest",
                    behavior: "smooth",
                });
            }
        } catch (error) {
            console.error("Failed to quick-add macro action", error);
            notify(
                t(
                    "macro.action_save_error",
                    "Could not save this macro action. Check the values and try again.",
                ),
                "error",
                2600,
            );
        } finally {
            quickAddBusy = false;
        }
    };

    type QuickDropPlacement = {
        afterId: number | null;
        beforeId: number | null;
        lineTop: number;
        lineLeft: number;
        lineWidth: number;
    };

    const resolveQuickDropPlacement = (
        clientX: number,
        clientY: number,
    ): QuickDropPlacement | null => {
        const listContainer = document.getElementById("macro-list-container");
        if (!listContainer) {
            return null;
        }

        const listRect = listContainer.getBoundingClientRect();
        const isInside =
            clientX >= listRect.left - 8 &&
            clientX <= listRect.right + 8 &&
            clientY >= listRect.top - 8 &&
            clientY <= listRect.bottom + 8;
        if (!isInside) {
            return null;
        }

        const items = Array.from(
            listContainer.querySelectorAll<HTMLElement>(".macro-action-item"),
        );
        const lineLeft = listRect.left + 8;
        const lineWidth = Math.max(40, listRect.width - 16);

        if (items.length === 0) {
            return {
                afterId: null,
                beforeId: null,
                lineTop: Math.min(
                    listRect.bottom - 12,
                    Math.max(listRect.top + 12, listRect.top + listRect.height / 2),
                ),
                lineLeft,
                lineWidth,
            };
        }

        for (const item of items) {
            const rect = item.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            const rawId = Number(item.getAttribute("data-action-id"));
            const actionId = Number.isFinite(rawId) ? rawId : null;
            if (clientY <= midY) {
                return {
                    afterId: null,
                    beforeId: actionId,
                    lineTop: Math.max(listRect.top, Math.min(listRect.bottom, rect.top - 1)),
                    lineLeft,
                    lineWidth,
                };
            }
        }

        const lastItem = items[items.length - 1];
        const lastRect = lastItem.getBoundingClientRect();
        const lastId = Number(lastItem.getAttribute("data-action-id"));
        return {
            afterId: Number.isFinite(lastId) ? lastId : null,
            beforeId: null,
            lineTop: Math.max(listRect.top, Math.min(listRect.bottom, lastRect.bottom + 1)),
            lineLeft,
            lineWidth,
        };
    };

    document
        .querySelectorAll<HTMLElement>(".macro-quick-add-btn[data-action]")
        .forEach((button) => {
            const actionType = button.getAttribute("data-action");
            if (
                !actionType ||
                !quickAddTypes.includes(actionType as (typeof quickAddTypes)[number])
            ) {
                return;
            }
            const typedAction = actionType as (typeof quickAddTypes)[number];
            let suppressNextClick = false;

            button.addEventListener("pointerdown", (startEvent: PointerEvent) => {
                if (startEvent.button !== 0 || quickAddBusy) {
                    return;
                }

                const pointerId = startEvent.pointerId;
                const startX = startEvent.clientX;
                const startY = startEvent.clientY;
                let hasDragged = false;
                let ghostEl: HTMLElement | null = null;
                let dropLineEl: HTMLElement | null = null;
                const listContainer = document.getElementById("macro-list-container");

                const updateDragVisuals = (clientX: number, clientY: number) => {
                    if (ghostEl) {
                        ghostEl.style.left = `${clientX}px`;
                        ghostEl.style.top = `${clientY}px`;
                    }

                    if (listContainer) {
                        const rect = listContainer.getBoundingClientRect();
                        if (clientX >= rect.left && clientX <= rect.right) {
                            if (clientY >= rect.top && clientY <= rect.top + 28) {
                                listContainer.scrollTop -= 6;
                            } else if (clientY <= rect.bottom && clientY >= rect.bottom - 28) {
                                listContainer.scrollTop += 6;
                            }
                        }
                    }

                    const placement = resolveQuickDropPlacement(clientX, clientY);
                    if (placement && dropLineEl) {
                        dropLineEl.style.display = "block";
                        dropLineEl.style.top = `${placement.lineTop}px`;
                        dropLineEl.style.left = `${placement.lineLeft}px`;
                        dropLineEl.style.width = `${placement.lineWidth}px`;
                    } else if (dropLineEl) {
                        dropLineEl.style.display = "none";
                    }
                };

                const cleanup = () => {
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                    window.removeEventListener("pointercancel", onCancel);
                    window.removeEventListener("keydown", onKeyDown);
                    button.classList.remove("is-dragging");
                    listContainer?.classList.remove("dragging");
                    ghostEl?.remove();
                    dropLineEl?.remove();
                    ghostEl = null;
                    dropLineEl = null;
                };

                const onKeyDown = (event: KeyboardEvent) => {
                    if (event.key === "Escape") {
                        cleanup();
                        if (hasDragged) {
                            suppressNextClick = true;
                        }
                    }
                };

                const onMove = (moveEvent: PointerEvent) => {
                    if (moveEvent.pointerId !== pointerId) {
                        return;
                    }
                    if (!hasDragged) {
                        const dist = Math.hypot(
                            moveEvent.clientX - startX,
                            moveEvent.clientY - startY,
                        );
                        if (dist < 5) {
                            return;
                        }
                        hasDragged = true;
                        button.classList.add("is-dragging");
                        listContainer?.classList.add("dragging");

                        const btnRect = button.getBoundingClientRect();
                        ghostEl = button.cloneNode(true) as HTMLElement;
                        ghostEl.classList.remove("is-dragging");
                        ghostEl.classList.add("macro-quick-drag-ghost");
                        ghostEl.removeAttribute("data-action");
                        ghostEl.removeAttribute("title");
                        ghostEl.setAttribute("aria-hidden", "true");
                        ghostEl.style.width = `${btnRect.width}px`;
                        ghostEl.style.height = `${btnRect.height}px`;
                        document.body.appendChild(ghostEl);

                        dropLineEl = document.createElement("div");
                        dropLineEl.className = "macro-quick-drop-line";
                        dropLineEl.style.display = "none";
                        document.body.appendChild(dropLineEl);
                    }

                    moveEvent.preventDefault();
                    updateDragVisuals(moveEvent.clientX, moveEvent.clientY);
                };

                const onUp = (upEvent: PointerEvent) => {
                    if (upEvent.pointerId !== pointerId) {
                        return;
                    }
                    const didDrag = hasDragged;
                    const finalPlacement = didDrag
                        ? resolveQuickDropPlacement(upEvent.clientX, upEvent.clientY)
                        : null;
                    cleanup();

                    if (didDrag) {
                        suppressNextClick = true;
                        window.setTimeout(() => {
                            suppressNextClick = false;
                        }, 120);
                        if (finalPlacement) {
                            void quickAddActionAt(typedAction, {
                                afterId: finalPlacement.afterId,
                                beforeId: finalPlacement.beforeId,
                            });
                        }
                    }
                };

                const onCancel = (cancelEvent: PointerEvent) => {
                    if (cancelEvent.pointerId !== pointerId) {
                        return;
                    }
                    const didDrag = hasDragged;
                    cleanup();
                    if (didDrag) {
                        suppressNextClick = true;
                        window.setTimeout(() => {
                            suppressNextClick = false;
                        }, 120);
                    }
                };

                window.addEventListener("pointermove", onMove, { passive: false });
                window.addEventListener("pointerup", onUp);
                window.addEventListener("pointercancel", onCancel);
                window.addEventListener("keydown", onKeyDown);
            });

            button.addEventListener("click", async () => {
                if (suppressNextClick) {
                    suppressNextClick = false;
                    return;
                }
                const selected = getSelectedMacroActionIds();
                const afterId =
                    selected.length > 0
                        ? selected[selected.length - 1]
                        : null;
                await quickAddActionAt(typedAction, { afterId });
            });

            button.addEventListener("contextmenu", (event) => {
                event.preventDefault();
                openConfigDrawerFor(typedAction, {
                    rawConfig: lastQuickConfig[typedAction],
                    showBack: false,
                });
            });
        });

    window.addEventListener("flu:edit-macro-action", (event: Event) => {
        const detail = (event as CustomEvent<{ actionId: number }>).detail;
        const actionId = detail.actionId;

        const rawAction = macroState.rawActions?.find(
            (a) => Number(a.id) === actionId,
        );
        if (!rawAction || !rawAction.config?.type) {
            return;
        }

        openConfigDrawerFor(rawAction.config.type, {
            editingId: actionId,
            rawConfig: rawAction.config,
            showBack: false,
        });
    });

    backButton?.addEventListener("click", showSelectionView);

    saveButton?.addEventListener("click", async () => {
        if (!currentType) {
            return;
        }

        const draft = gatherConfig(currentType);
        const payload = toBackendConfig(currentType, draft);
        if (!payload) {
            return;
        }

        try {
            const actionJson = JSON.stringify(payload);
            if (editingActionId !== null) {
                await invoke("update_macro_action", {
                    actionId: editingActionId,
                    action_id: editingActionId,
                    actionJson,
                    action_json: actionJson,
                });
                await loadActionsFromBackend({ animateNew: false });
                notify(
                    t("macro.action_updated", "Macro action updated"),
                    "success",
                    1800,
                );
            } else {
                lastQuickConfig[currentType] = payload;
                const selected = getSelectedMacroActionIds();
                const afterId =
                    selected.length > 0 ? selected[selected.length - 1] : null;
                await invoke<number[]>("add_macro_actions", {
                    actionJsons: [actionJson],
                    action_jsons: [actionJson],
                    afterId,
                    after_id: afterId,
                });
                await loadActionsFromBackend({ animateNew: true });
                notify(
                    t("macro.action_added", "Macro action added"),
                    "success",
                    1800,
                );
            }
            closeDrawer();
        } catch (error) {
            console.error("Failed to save macro action", error);
            notify(
                t(
                    "macro.action_save_error",
                    "Could not save this macro action. Check the values and try again.",
                ),
                "error",
                2600,
            );
        }
    });
}

function initClearButton(recordButton: HTMLElement | null) {
    const modal = document.getElementById("macro-clear-confirm-modal");
    const modalText = document.getElementById("macro-clear-confirm-text");

    const clearMacro = async () => {
        try {
            await invoke("clear_macros");
            macroState.actions = [];
            macroState.rawActions = [];
            renderActions();
            setMacroRecordingState(recordButton, false);
            notify(t("macro.cleared", "Macro cleared"), "info", 1800);
        } catch (error) {
            console.error("Failed to clear macros", error);
            notify(
                t(
                    "macro.clear_error",
                    "Could not clear the macro. Try again in a moment.",
                ),
                "error",
                2600,
            );
        }
    };

    const hideConfirm = () => {
        if (!modal) return;
        modal.classList.remove("active");
        window.setTimeout(() => {
            modal.style.display = "none";
            document.getElementById("content")?.classList.remove("blurred");
        }, 220);
    };

    const showConfirm = (count: number) => {
        if (!modal) return;
        if (modalText) {
            modalText.textContent = t(
                "macro.clear_confirm",
                "Clear all {count} actions?",
                {
                    count: String(count),
                },
            );
        }
        modal.style.display = "flex";
        document.getElementById("content")?.classList.add("blurred");
        requestAnimationFrame(() => modal.classList.add("active"));
    };

    document
        .getElementById("macro-clear-btn")
        ?.addEventListener("click", () => {
            if (macroState.actions.length === 0) {
                void clearMacro();
                return;
            }
            showConfirm(macroState.actions.length);
        });

    document
        .getElementById("macro-clear-confirm-close")
        ?.addEventListener("click", hideConfirm);
    document
        .getElementById("macro-clear-confirm-apply")
        ?.addEventListener("click", () => {
            hideConfirm();
            void clearMacro();
        });
    modal?.addEventListener("click", (event) => {
        if (event.target === modal) {
            hideConfirm();
        }
    });
}

async function loadCapabilities(recordButton: HTMLElement | null) {
    macroState.capabilities = await invoke<MacroCapabilities>(
        "get_macro_capabilities",
    );
    applyRecordAvailability(recordButton);
}

async function loadRecordingOptions() {
    macroState.recordingOptions = await invoke<MacroRecordingOptions>(
        "get_macro_recording_options",
    );
    syncRecordingOptionsToUi();
}

async function loadMacroState(recordButton: HTMLElement | null) {
    const state = await invoke<MacroRepeatState>("load_macro");
    applyRepeatModeToUi(state.repeat_mode);
    await loadActionsFromBackend();
    const playerState = await invoke<string>("get_macro_player_state");
    setMacroRecordingState(recordButton, playerState === "recording");
    updateMacroPauseButton(playerState);
}

function applyImportedMacroSettings(payload: unknown) {
    const config = payload as {
        macro_settings?: {
            repeat_mode?: string;
            repeat_count?: number;
            repeat_duration_ms?: number;
        };
    };
    const settings = config.macro_settings;
    if (!settings) {
        return;
    }

    if (settings.repeat_mode === "finite_times") {
        applyRepeatModeToUi(`finite_times_${settings.repeat_count || 1}`);
    } else if (settings.repeat_mode === "finite_seconds") {
        applyRepeatModeToUi(
            `finite_seconds_${settings.repeat_duration_ms || 1000}`,
        );
    } else {
        applyRepeatModeToUi("infinite");
    }
}

function initMacroEventListeners(recordButton: HTMLElement | null) {
    let highlightFrameId: number | null = null;
    const scheduleHighlightUpdate = () => {
        if (highlightFrameId !== null) {
            return;
        }
        highlightFrameId = requestAnimationFrame(() => {
            highlightFrameId = null;
            updateCurrentActionHighlight();
        });
    };

    void listen<{ action_id?: unknown }>("macro-step-changed", (event) => {
        const rawId = event.payload?.action_id;
        if (rawId === null || rawId === undefined) {
            macroState.currentPlayingActionId = null;
        } else {
            const parsed = Number(rawId);
            macroState.currentPlayingActionId = Number.isFinite(parsed)
                ? parsed
                : null;
        }

        if ((window as any).flu_window_hidden) {
            return;
        }

        scheduleHighlightUpdate();
    });

    void listen<{ state?: string }>("macro-status-changed", (event) => {
        const state = String(event.payload?.state || "");
        setMacroRecordingState(recordButton, state === "recording");
        updateMacroPauseButton(state);
        if (state === "stopped" || state === "error") {
            if (highlightFrameId !== null) {
                cancelAnimationFrame(highlightFrameId);
                highlightFrameId = null;
            }
            macroState.currentPlayingActionId = null;
            updateCurrentActionHighlight();
        }
    });

    void listen("macro-actions-changed", () => {
        void loadActionsFromBackend({ animateNew: true }).catch((error) => {
            console.error("Failed to refresh macro actions", error);
        });
    });

    window.addEventListener("flu:settings-applied", (event) => {
        applyImportedMacroSettings((event as CustomEvent<unknown>).detail);
        void Promise.all([
            loadRecordingOptions(),
            loadActionsFromBackend(),
        ]).catch((error) => {
            console.error("Failed to refresh imported macro settings", error);
        });
    });

    window.addEventListener("flu:window-restored", () => {
        updateCurrentActionHighlight();
    });

    void listen<{ supported?: boolean; reason?: string | null }>(
        "macro-recording-availability",
        (event) => {
            macroState.capabilities = {
                ...macroState.capabilities,
                recording_supported: Boolean(event.payload?.supported),
                recording_reason: event.payload?.reason
                    ? String(event.payload.reason)
                    : null,
            };

            applyRecordAvailability(recordButton);
            if (
                !macroState.capabilities.recording_supported &&
                macroState.capabilities.recording_reason
            ) {
                notify(
                    macroState.capabilities.recording_reason,
                    "warning",
                    4200,
                );
            }
        },
    );
}

function initSpeedMultiplierUi() {
    const speedToggle = document.getElementById("macro-speed-toggle");
    const customWrapper = document.getElementById("macro-custom-speed-wrapper");
    const customValueInput = document.getElementById(
        "macro-custom-speed-value",
    ) as HTMLInputElement | null;

    if (!speedToggle) return;

    const updateSpeed = async (presetVal: string) => {
        let multiplier: number;
        if (presetVal === "custom") {
            if (customWrapper) {
                customWrapper.classList.remove("disabled");
                if (customValueInput) customValueInput.disabled = false;
            }
            multiplier = parseFloat(customValueInput?.value || "2.0") || 1.0;
        } else {
            if (customWrapper) {
                customWrapper.classList.add("disabled");
                if (customValueInput) customValueInput.disabled = true;
            }
            multiplier = parseFloat(presetVal) || 1.0;
        }

        try {
            await invoke("set_macro_speed_multiplier", { multiplier });
            (window as any).flu_macro_speed_multiplier = multiplier;
            renderActions();
        } catch (error) {
            console.error("Failed to set speed multiplier", error);
        }
    };

    speedToggle.addEventListener("click", (event) => {
        const button = (event.target as HTMLElement).closest(
            ".toggle-option",
        ) as HTMLElement | null;
        if (!button) return;

        speedToggle
            .querySelectorAll(".toggle-option")
            .forEach((entry) => entry.classList.remove("active"));
        button.classList.add("active");
        createSlideIndicator(speedToggle, button);

        const val = button.dataset.value || "1";
        void updateSpeed(val);
    });

    customValueInput?.addEventListener("input", () => {
        const val = speedToggle
            .querySelector(".toggle-option.active")
            ?.getAttribute("data-value");
        if (val === "custom") {
            void updateSpeed("custom");
        }
    });

    void invoke<number>("get_macro_speed_multiplier")
        .then((multiplier) => {
            (window as any).flu_macro_speed_multiplier = multiplier;
            const presets = ["1", "2", "5", "10", "100"];
            const presetStr = String(multiplier);
            let activeBtn: HTMLElement | null;
            if (presets.includes(presetStr)) {
                activeBtn = speedToggle.querySelector(
                    `.toggle-option[data-value="${presetStr}"]`,
                );
                if (customWrapper) {
                    customWrapper.classList.add("disabled");
                    if (customValueInput) customValueInput.disabled = true;
                }
            } else {
                activeBtn = speedToggle.querySelector(
                    '.toggle-option[data-value="custom"]',
                );
                if (customValueInput) {
                    customValueInput.value = presetStr;
                    customValueInput.disabled = false;
                }
                if (customWrapper) {
                    customWrapper.classList.remove("disabled");
                }
            }

            if (activeBtn) {
                speedToggle
                    .querySelectorAll(".toggle-option")
                    .forEach((entry) => entry.classList.remove("active"));
                activeBtn.classList.add("active");
                createSlideIndicator(speedToggle, activeBtn, true);
            }
        })
        .catch((error) => {
            console.error("Failed to load speed multiplier", error);
        });
}

function updateMacroPauseButton(state: string) {
    const pauseButton = document.getElementById(
        "macro-pause-btn",
    ) as HTMLButtonElement | null;
    const recordButton = document.getElementById(
        "macro-record-btn",
    ) as HTMLButtonElement | null;
    if (!pauseButton) return;

    const icon = pauseButton.querySelector(".icon");
    const label = pauseButton.querySelector("span:last-child");
    const isPlaying = state === "playing";
    const isPaused = state === "paused";
    const showPause = isPlaying || isPaused;

    pauseButton.hidden = !showPause;
    pauseButton.disabled = !showPause;
    pauseButton.classList.toggle("active", isPaused);
    if (recordButton) {
        recordButton.hidden = showPause;
    }

    if (icon) {
        icon.innerHTML = isPaused ? "&#xe13c;" : "&#xe12e;";
    }
    if (label) {
        const key = isPaused ? "macro.resume" : "macro.pause";
        const fallback = isPaused ? "Resume" : "Pause";
        label.setAttribute("data-i18n", key);
        label.textContent = t(key, fallback);
    }
}

function initPauseButton() {
    const pauseButton = document.getElementById(
        "macro-pause-btn",
    ) as HTMLButtonElement | null;
    if (!pauseButton) return;

    pauseButton.addEventListener("click", () => {
        if (pauseButton.disabled) return;
        void invoke<boolean>("toggle_macro_pause").catch((error) => {
            console.error("Failed to toggle macro pause", error);
            notify(
                error instanceof Error ? error.message : String(error),
                "error",
                2800,
            );
        });
    });
}

function isMacroFileName(name: string) {
    const lower = name.toLowerCase();
    return lower.endsWith(".flumacro") || lower.endsWith(".json");
}

async function importMacroFromText(contents: string) {
    const count = await invoke<number>("import_macro_json", { contents });
    notify(
        t("macro.imported", "Imported {count} macro actions", {
            count: String(count),
        }),
        "success",
        2600,
    );
}

async function importMacroFromPath(path: string) {
    const count = await invoke<number>("import_macro_file", { path });
    notify(
        t("macro.imported", "Imported {count} macro actions", {
            count: String(count),
        }),
        "success",
        2600,
    );
}

function initMacroImportExport() {
    const importBtn = document.getElementById("macro-import-btn");
    const exportBtn = document.getElementById("macro-export-btn");
    const macroSection = document.getElementById("macro-section");

    importBtn?.addEventListener("click", () => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".flumacro,.json,application/json";
        input.style.display = "none";
        input.addEventListener(
            "change",
            async () => {
                const file = input.files?.[0];
                input.remove();
                if (!file) return;
                try {
                    await importMacroFromText(await file.text());
                } catch (error) {
                    notify(
                        error instanceof Error ? error.message : String(error),
                        "error",
                        3200,
                    );
                }
            },
            { once: true },
        );
        document.body.appendChild(input);
        input.click();
    });

    exportBtn?.addEventListener("click", async () => {
        try {
            if (macroState.actions.length === 0) {
                notify(
                    t("macro.import_empty", "Add macro actions before exporting"),
                    "warning",
                    2400,
                );
                return;
            }
            const contents = await invoke<string>("export_macro_json");
            const path = await save({
                defaultPath: "macro.flumacro",
                filters: [
                    { name: "FluMacro", extensions: ["flumacro", "json"] },
                ],
            });
            if (!path) return;
            await invoke("save_export_file", { path, contents });
            notify(
                t("macro.exported", "Macro exported successfully"),
                "success",
                2600,
            );
        } catch (error) {
            notify(
                error instanceof Error ? error.message : String(error),
                "error",
                3200,
            );
        }
    });

    if (macroSection) {
        macroSection.addEventListener("dragover", (event) => {
            event.preventDefault();
            macroSection.classList.add("macro-drop-active");
        });
        macroSection.addEventListener("dragleave", (event) => {
            if (!macroSection.contains(event.relatedTarget as Node | null)) {
                macroSection.classList.remove("macro-drop-active");
            }
        });
        macroSection.addEventListener("drop", async (event) => {
            event.preventDefault();
            macroSection.classList.remove("macro-drop-active");
            const file = event.dataTransfer?.files?.[0];
            if (!file || !isMacroFileName(file.name)) return;
            try {
                await importMacroFromText(await file.text());
            } catch (error) {
                notify(
                    error instanceof Error ? error.message : String(error),
                    "error",
                    3200,
                );
            }
        });

        try {
            void getCurrentWebview().onDragDropEvent(async (event) => {
                if (!macroSection.classList.contains("active")) {
                    macroSection.classList.remove("macro-drop-active");
                    return;
                }
                if (event.payload.type === "over" || event.payload.type === "enter") {
                    macroSection.classList.add("macro-drop-active");
                } else if (event.payload.type === "leave") {
                    macroSection.classList.remove("macro-drop-active");
                } else if (event.payload.type === "drop") {
                    macroSection.classList.remove("macro-drop-active");
                    const droppedPath = event.payload.paths.find((p) =>
                        isMacroFileName(p),
                    );
                    if (!droppedPath) return;
                    try {
                        await importMacroFromPath(droppedPath);
                    } catch (error) {
                        notify(
                            error instanceof Error
                                ? error.message
                                : String(error),
                            "error",
                            3200,
                        );
                    }
                }
            });
        } catch {
            void 0;
        }
    }

    void listen<{ repeat_mode?: MacroRepeatState["repeat_mode"] }>(
        "macro-imported",
        (event) => {
            if (event.payload?.repeat_mode) {
                applyRepeatModeToUi(event.payload.repeat_mode);
            }
            void loadRecordingOptions();
        },
    );
}

export function initMacro() {
    const recordButton = document.getElementById("macro-record-btn");

    initRecordingSettingsUi();

    document
        .getElementById("macro-record-settings-btn")
        ?.addEventListener("click", () => {
            openDrawer(
                "section-macro-recording",
                t("macro.drawer.recording_title", "Recording Filters"),
                "&#58700;",
            );
            syncRecordingOptionsToUi();
        });

    document
        .getElementById("macro-repeat-btn")
        ?.addEventListener("click", () => {
            openDrawer(
                "section-macro-repeat",
                t("macro.repeat_title", "Repeat Settings"),
                "&#xe146;",
            );
            requestAnimationFrame(() => refreshMacroRepeatIndicators());
        });

    initRecordButton(recordButton);
    initPauseButton();
    initAddActionDrawer();
    initBatchEdit();
    initMacroImportExport();
    initClearButton(recordButton);
    initRepeatSettingsListeners();
    initSpeedMultiplierUi();

    macroReadyPromise = Promise.all([
        loadCapabilities(recordButton),
        loadRecordingOptions(),
        loadMacroState(recordButton),
    ])
        .then(() => undefined)
        .catch((error) => {
            macroReadyPromise = null;
            console.error("Failed to initialize macro state", error);
        });

    renderActions();
    initMacroEditorShortcuts();
    initMacroScrollbar();
    initMacroEventListeners(recordButton);
}

export async function ensureMacroReady() {
    await macroReadyPromise;
}
