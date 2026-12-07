import { invoke } from "@tauri-apps/api/core";
import { setKeyBadgeContent } from "../key-badges";
import {
    fromBackendAction,
    getHoldMs,
    normalizeKey,
    rawConfigToBackendPayload,
} from "./backend";
import { macroState } from "./state";
import type { MacroBackendAction, MacroUiAction } from "./types";
import { formatDuration } from "../utils";
import { t } from "../i18n";
import { notify } from "../notifications";

export function getMacroDurationMs(actions: MacroBackendAction[]): number {
    let totalMs = 0;
    for (let i = 0; i < actions.length; i += 1) {
        const action = actions[i];
        const config = action.config;
        if (!config || !config.type) continue;

        if (config.type === "sleep") {
            totalMs += Number(config.duration_ms) || 0;
        } else if (config.type === "mouse") {
            if (config.position) {
                totalMs += 10;
            }
            const act = config.action;
            if (act && typeof act === "object" && "hold" in act) {
                const hold = (act as { hold?: { duration_ms?: unknown } }).hold;
                const duration = Number(hold?.duration_ms);
                if (Number.isFinite(duration)) {
                    totalMs += duration;
                }
            } else if (act === "press" || !act) {
                const clicks = Math.min(
                    3,
                    Math.max(1, Number(config.clicks) || 1),
                );
                totalMs += clicks * 50 + (clicks - 1) * 25;
            }
        } else if (config.type === "keyboard") {
            const act = config.action;
            if (act && typeof act === "object" && "hold" in act) {
                const hold = (act as { hold?: { duration_ms?: unknown } }).hold;
                const duration = Number(hold?.duration_ms);
                if (Number.isFinite(duration)) {
                    totalMs += duration;
                }
            }
        } else if (config.type === "move") {
            const style = config.style;
            if (style && typeof style === "object") {
                if ("linear" in style) {
                    const linear = (
                        style as { linear?: { duration_ms?: unknown } }
                    ).linear;
                    const duration = Number(linear?.duration_ms);
                    if (Number.isFinite(duration)) {
                        totalMs += duration;
                    }
                } else if ("smooth" in style) {
                    const smooth = (
                        style as { smooth?: { duration_ms?: unknown } }
                    ).smooth;
                    const duration = Number(smooth?.duration_ms);
                    if (Number.isFinite(duration)) {
                        totalMs += duration;
                    }
                }
            }
        } else if (config.type === "raw_move") {
            const points = (config as { points?: unknown }).points;
            if (Array.isArray(points) && points.length >= 2) {
                const firstTs = Number((points[0] as unknown[])[2]) || 0;
                const lastTs =
                    Number((points[points.length - 1] as unknown[])[2]) || 0;
                if (lastTs >= firstTs) {
                    totalMs += lastTs - firstTs;
                }
            } else {
                totalMs += Number(config.duration_ms) || 0;
            }
        }

        const nextAction = actions[i + 1];
        if (nextAction) {
            const ts = Number(action.timestamp_ms) || 0;
            const nextTs = Number(nextAction.timestamp_ms) || 0;
            if (ts > 0 && nextTs >= ts) {
                totalMs += nextTs - ts;
            } else {
                totalMs += 5;
            }
        }
    }
    return totalMs;
}

type DropPosition = "before" | "after";

type PointerDragState = {
    actionId: number;
    pointerId: number;
    item: HTMLElement;
    startY: number;
    hasMoved: boolean;
    previousActions: MacroUiAction[];
};

let pointerDragState: PointerDragState | null = null;
let reorderRequestSerial = 0;
let reorderQueue: Promise<void> = Promise.resolve();
let selectedActionIds = new Set<number>();
let selectionAnchorId: number | null = null;
let copiedActionJsons: string[] = [];

function getListContainer() {
    return document.getElementById("macro-list-container");
}

function bindPointerDragListeners() {
    window.addEventListener("pointermove", handlePointerDragMove, {
        passive: false,
    });
    window.addEventListener("pointerup", handlePointerDragEnd, {
        passive: false,
    });
    window.addEventListener("pointercancel", handlePointerDragCancel);
}

function unbindPointerDragListeners() {
    window.removeEventListener("pointermove", handlePointerDragMove);
    window.removeEventListener("pointerup", handlePointerDragEnd);
    window.removeEventListener("pointercancel", handlePointerDragCancel);
}

function getActionItems() {
    const listContainer = getListContainer();
    if (!listContainer) {
        return [];
    }

    return Array.from(
        listContainer.querySelectorAll<HTMLElement>(".macro-action-item"),
    );
}

function getActionIdFromElement(element: HTMLElement | null) {
    const rawId = element?.getAttribute("data-action-id");
    const id = Number(rawId);
    return Number.isFinite(id) ? id : null;
}

function getDropPosition(
    item: HTMLElement,
    pointer: { clientY: number },
): DropPosition {
    const rect = item.getBoundingClientRect();
    return pointer.clientY > rect.top + rect.height / 2 ? "after" : "before";
}

function getDropTarget(clientY: number) {
    const listContainer = getListContainer();
    if (!listContainer || !pointerDragState) {
        return null;
    }

    const items = getActionItems().filter(
        (item) => getActionIdFromElement(item) !== pointerDragState?.actionId,
    );

    if (items.length === 0) {
        return null;
    }

    let closestItem = items[0];
    let closestDistance = Number.POSITIVE_INFINITY;

    items.forEach((item) => {
        const rect = item.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        const distance = Math.abs(clientY - midpoint);

        if (distance < closestDistance) {
            closestDistance = distance;
            closestItem = item;
        }
    });

    return {
        item: closestItem,
        position: getDropPosition(closestItem, { clientY }),
    };
}

function animateActionLayoutChange(updateLayout: () => void) {
    const previousRects = new Map<HTMLElement, DOMRect>();

    getActionItems().forEach((item) => {
        previousRects.set(item, item.getBoundingClientRect());
    });

    updateLayout();

    getActionItems().forEach((item) => {
        const previousRect = previousRects.get(item);
        if (!previousRect || item.classList.contains("dragging")) {
            return;
        }

        const nextRect = item.getBoundingClientRect();
        const deltaY = previousRect.top - nextRect.top;

        if (Math.abs(deltaY) < 1) {
            return;
        }

        item.animate(
            [
                { transform: `translateY(${deltaY}px)` },
                { transform: "translateY(0)" },
            ],
            {
                duration: 160,
                easing: "cubic-bezier(0.16, 1, 0.3, 1)",
            },
        );
    });
}

function moveDraggedElement(clientY: number) {
    if (!pointerDragState) {
        return;
    }

    if (!pointerDragState.hasMoved) {
        if (Math.abs(clientY - pointerDragState.startY) < 4) {
            return;
        }

        pointerDragState.hasMoved = true;
        getListContainer()?.classList.add("dragging");
        pointerDragState.item.classList.add("dragging");
    }

    const target = getDropTarget(clientY);
    if (!target) {
        return;
    }

    const draggedItem = pointerDragState.item;
    animateActionLayoutChange(() => {
        if (target.position === "after") {
            target.item.after(draggedItem);
        } else {
            target.item.before(draggedItem);
        }
    });
}

function getVisibleActionOrder() {
    const listContainer = getListContainer();
    if (!listContainer) {
        return [];
    }

    return Array.from(
        listContainer.querySelectorAll<HTMLElement>(".macro-action-item"),
    )
        .map((item) => getActionIdFromElement(item))
        .filter((id): id is number => id !== null);
}

function finishPointerDrag(commit: boolean) {
    const dragState = pointerDragState;
    if (!dragState) {
        return;
    }

    unbindPointerDragListeners();
    pointerDragState = null;
    dragState.item.classList.remove("dragging", "drag-pressed");
    getListContainer()?.classList.remove("dragging");

    if (commit) {
        applyVisibleActionOrder(dragState.previousActions);
    } else {
        renderActions();
    }
}

function handlePointerDragMove(event: PointerEvent) {
    if (!pointerDragState || pointerDragState.pointerId !== event.pointerId) {
        return;
    }

    event.preventDefault();
    moveDraggedElement(event.clientY);
}

function handlePointerDragEnd(event: PointerEvent) {
    if (!pointerDragState || pointerDragState.pointerId !== event.pointerId) {
        return;
    }

    event.preventDefault();
    moveDraggedElement(event.clientY);
    finishPointerDrag(true);
}

function handlePointerDragCancel(event: PointerEvent) {
    if (!pointerDragState || pointerDragState.pointerId !== event.pointerId) {
        return;
    }

    finishPointerDrag(false);
}

function persistActionOrder(
    actionIds: number[],
    previousActions: MacroUiAction[],
) {
    const requestSerial = ++reorderRequestSerial;
    const nextActionIds = [...actionIds];

    reorderQueue = reorderQueue
        .catch(() => {})
        .then(async () => {
            try {
                await invoke("reorder_macro_actions", {
                    actionIds: nextActionIds,
                    action_ids: nextActionIds,
                });
            } catch (error) {
                console.error("Failed to reorder macro actions", error);
                if (requestSerial === reorderRequestSerial) {
                    macroState.actions = previousActions;
                    renderActions();
                    await loadActionsFromBackend();
                }
            }
        });

    return reorderQueue;
}

function applyVisibleActionOrder(previousActions: MacroUiAction[]) {
    const visibleOrder = getVisibleActionOrder();
    if (visibleOrder.length !== previousActions.length) {
        renderActions();
        return;
    }

    if (visibleOrder.every((id, index) => id === previousActions[index]?.id)) {
        macroState.actions = previousActions;
        renderActions();
        return;
    }

    const actionsById = new Map(
        previousActions.map((action) => [action.id, action]),
    );
    const nextActions = visibleOrder
        .map((id) => actionsById.get(id))
        .filter((action): action is MacroUiAction => Boolean(action));

    if (nextActions.length !== previousActions.length) {
        renderActions();
        return;
    }

    macroState.actions = nextActions;
    const rawActionsById = new Map(
        macroState.rawActions.map((action) => [Number(action.id), action]),
    );
    macroState.rawActions = visibleOrder
        .map((id) => rawActionsById.get(id))
        .filter((action): action is MacroBackendAction => Boolean(action));

    renderActions();
    void persistActionOrder(visibleOrder, previousActions);
}

function updateSelectionBar() {
    const bar = document.getElementById("selection-bar");
    if (!bar) return;

    const activeMode = document.querySelector<HTMLElement>(
        ".mode-tabs .tab.active",
    )?.dataset.tab;
    if (activeMode !== "macro") {
        bar.classList.remove("visible");
        return;
    }

    const text = document.getElementById("selection-bar-text");
    const play = document.getElementById(
        "selection-bar-play",
    ) as HTMLButtonElement | null;
    const copy = document.getElementById(
        "selection-bar-copy",
    ) as HTMLButtonElement | null;
    const paste = document.getElementById(
        "selection-bar-paste",
    ) as HTMLButtonElement | null;
    const duplicate = document.getElementById(
        "selection-bar-duplicate",
    ) as HTMLButtonElement | null;
    const up = document.getElementById(
        "selection-bar-up",
    ) as HTMLButtonElement | null;
    const down = document.getElementById(
        "selection-bar-down",
    ) as HTMLButtonElement | null;
    const remove = document.getElementById(
        "selection-bar-delete",
    ) as HTMLButtonElement | null;
    const cancel = document.getElementById(
        "selection-bar-cancel",
    ) as HTMLButtonElement | null;
    if (
        !bar ||
        !text ||
        !play ||
        !copy ||
        !paste ||
        !duplicate ||
        !up ||
        !down ||
        !remove ||
        !cancel
    )
        return;

    const setCancelMode = (clipboard: boolean) => {
        const key = clipboard ? "macro.clear" : "macro.cancel";
        const label = clipboard
            ? t("macro.clear", "Clear")
            : t("macro.cancel", "CANCEL");
        cancel.innerHTML = `<span class="icon">${clipboard ? "&#57742;" : "&#57778;"}</span>`;
        cancel.dataset.i18nTitle = key;
        cancel.title = label;
        cancel.setAttribute("aria-label", label);
    };

    const count = selectedActionIds.size;
    if (count > 0) {
        bar.classList.add("visible");
        text.textContent = t(
            "macro.selection_count",
            "Selected actions: {count}",
            {
                count: String(count),
            },
        );
        play.hidden = false;
        copy.hidden = false;
        paste.hidden = copiedActionJsons.length === 0;
        duplicate.hidden = false;
        up.hidden = false;
        down.hidden = false;
        remove.hidden = false;

        const ordered = orderedActionIds();
        const selected = ordered.filter((id) => selectedActionIds.has(id));
        up.disabled = ordered.indexOf(selected[0]) <= 0;
        down.disabled =
            ordered.indexOf(selected[selected.length - 1]) >=
            ordered.length - 1;
        setCancelMode(false);
        return;
    }

    if (copiedActionJsons.length > 0) {
        bar.classList.add("visible");
        text.textContent = t("macro.clipboard_count", "In clipboard: {count}", {
            count: String(copiedActionJsons.length),
        });
        play.hidden = true;
        copy.hidden = true;
        paste.hidden = false;
        duplicate.hidden = true;
        up.hidden = true;
        down.hidden = true;
        remove.hidden = true;
        setCancelMode(true);
        return;
    }

    bar.classList.remove("visible");
}

function initSelectionBar() {
    document
        .getElementById("selection-bar-play")
        ?.addEventListener("click", () => {
            const ids = selectionInListOrder();
            if (ids.length === 0) return;

            void invoke("play_macro_actions", {
                actionIds: ids,
                action_ids: ids,
            }).catch((error) => {
                console.error("Failed to play selected macro actions", error);
                notify(
                    error instanceof Error ? error.message : String(error),
                    "error",
                    3200,
                );
            });
        });

    document
        .getElementById("selection-bar-copy")
        ?.addEventListener("click", () => void copySelectedActions());
    document
        .getElementById("selection-bar-paste")
        ?.addEventListener("click", () => void pasteCopiedActions());
    document
        .getElementById("selection-bar-duplicate")
        ?.addEventListener(
            "click",
            () => void duplicateActions(selectionInListOrder()),
        );
    document
        .getElementById("selection-bar-up")
        ?.addEventListener("click", () => moveSelectedActions(-1));
    document
        .getElementById("selection-bar-down")
        ?.addEventListener("click", () => moveSelectedActions(1));
    document
        .getElementById("selection-bar-delete")
        ?.addEventListener(
            "click",
            () => void removeActions(selectionInListOrder()),
        );

    document
        .getElementById("selection-bar-cancel")
        ?.addEventListener("click", () => {
            if (selectedActionIds.size > 0) {
                clearSelection();
                return;
            }
            copiedActionJsons = [];
            updateSelectionBar();
        });

    window.addEventListener("flu:mode-changed", updateSelectionBar);
    updateSelectionBar();
}

function updateSelectionClasses() {
    getActionItems().forEach((item) => {
        const id = getActionIdFromElement(item);
        const isSelected = id !== null && selectedActionIds.has(id);
        item.classList.toggle("selected", isSelected);
        item.setAttribute("aria-selected", String(isSelected));
    });
}

function setSelection(ids: number[], anchorId: number | null = null) {
    selectedActionIds = new Set(ids);
    selectionAnchorId = anchorId;
    updateSelectionClasses();
    updateSelectionBar();
}

function clearSelection() {
    selectedActionIds.clear();
    selectionAnchorId = null;
    updateSelectionClasses();
    updateSelectionBar();
}

function orderedActionIds(): number[] {
    return macroState.actions.map((action) => action.id);
}

function selectAction(actionId: number, event: MouseEvent) {
    const ordered = orderedActionIds();
    const index = ordered.indexOf(actionId);
    if (index < 0) return;

    if (event.shiftKey && selectionAnchorId !== null) {
        const anchorIndex = ordered.indexOf(selectionAnchorId);
        if (anchorIndex >= 0) {
            const start = Math.min(anchorIndex, index);
            const end = Math.max(anchorIndex, index);
            setSelection(ordered.slice(start, end + 1), selectionAnchorId);
            return;
        }
    }

    if (event.ctrlKey || event.metaKey) {
        if (selectedActionIds.has(actionId)) {
            selectedActionIds.delete(actionId);
        } else {
            selectedActionIds.add(actionId);
        }
        selectionAnchorId = actionId;
        updateSelectionClasses();
        return;
    }

    setSelection([actionId], actionId);
}

function selectionInListOrder(): number[] {
    return orderedActionIds().filter((id) => selectedActionIds.has(id));
}

export function getSelectedMacroActionIds(): number[] {
    return selectionInListOrder();
}

async function removeActions(actionIds: number[]) {
    if (actionIds.length === 0) return;

    try {
        await invoke("remove_macro_actions", {
            actionIds,
            action_ids: actionIds,
        });
        const removed = new Set(actionIds);
        macroState.actions = macroState.actions.filter(
            (entry) => !removed.has(entry.id),
        );
        macroState.rawActions = macroState.rawActions.filter(
            (entry) => !removed.has(Number(entry.id)),
        );
        actionIds.forEach((id) => selectedActionIds.delete(id));
        if (selectionAnchorId !== null && removed.has(selectionAnchorId)) {
            selectionAnchorId = null;
        }
        updateSelectionBar();
        renderActions({ animateReorder: true });
    } catch (error) {
        console.error("Failed to remove macro actions", error);
        await loadActionsFromBackend();
    }
}

async function duplicateActions(actionIds: number[]) {
    if (actionIds.length === 0) return;

    try {
        const newIds = await invoke<number[]>("duplicate_macro_actions", {
            actionIds,
            action_ids: actionIds,
        });
        await loadActionsFromBackend({ animateNew: true });
        if (newIds.length > 0) {
            setSelection(newIds, newIds[0] ?? null);
        }
    } catch (error) {
        console.error("Failed to duplicate macro actions", error);
        await loadActionsFromBackend();
    }
}

async function copySelectedActions() {
    const ids = selectionInListOrder();
    if (ids.length === 0) return;

    try {
        const exported = await invoke<string[]>("export_macro_actions", {
            actionIds: ids,
            action_ids: ids,
        });
        if (exported.length > 0) {
            copiedActionJsons = exported;
            updateSelectionBar();
        }
    } catch (error) {
        console.error("Failed to copy macro actions", error);
    }
}

async function pasteCopiedActions() {
    if (copiedActionJsons.length === 0) return;

    const selected = selectionInListOrder();
    const afterId = selected.length > 0 ? selected[selected.length - 1] : null;
    try {
        const newIds = await invoke<number[]>("add_macro_actions", {
            actionJsons: copiedActionJsons,
            action_jsons: copiedActionJsons,
            afterId,
            after_id: afterId,
        });
        await loadActionsFromBackend({ animateNew: true });
        if (newIds.length > 0) {
            setSelection(newIds, newIds[0] ?? null);
        }
    } catch (error) {
        console.error("Failed to paste macro actions", error);
        await loadActionsFromBackend();
    }
}

function moveSelectedActions(delta: number) {
    const selected = new Set(selectionInListOrder());
    if (selected.size === 0) return;

    const previousActions = [...macroState.actions];
    const nextActions = [...previousActions];

    if (delta < 0) {
        for (let index = 0; index < nextActions.length; index += 1) {
            if (!selected.has(nextActions[index].id)) continue;
            if (index === 0 || selected.has(nextActions[index - 1].id))
                continue;
            [nextActions[index - 1], nextActions[index]] = [
                nextActions[index],
                nextActions[index - 1],
            ];
        }
    } else {
        for (let index = nextActions.length - 1; index >= 0; index -= 1) {
            if (!selected.has(nextActions[index].id)) continue;
            if (
                index === nextActions.length - 1 ||
                selected.has(nextActions[index + 1].id)
            ) {
                continue;
            }
            [nextActions[index], nextActions[index + 1]] = [
                nextActions[index + 1],
                nextActions[index],
            ];
        }
    }

    const rawById = new Map(
        macroState.rawActions.map((action) => [Number(action.id), action]),
    );
    macroState.actions = nextActions;
    macroState.rawActions = nextActions
        .map((action) => rawById.get(action.id))
        .filter((action): action is MacroBackendAction => Boolean(action));

    renderActions({ animateReorder: true });
    void persistActionOrder(
        nextActions.map((action) => action.id),
        previousActions,
    );
}

export function initMacroEditorShortcuts() {
    initSelectionBar();

    window.addEventListener(
        "keydown",
        (event) => {
            const target = event.target as HTMLElement | null;
            if (
                target &&
                (target.matches("input, textarea, select") ||
                    target.isContentEditable)
            ) {
                return;
            }

            if (
                document.querySelector(".drawer-overlay.active, .modal.active")
            ) {
                return;
            }

            const key = event.key;
            const code = event.code;
            const modPressed = event.ctrlKey || event.metaKey;
            const isUndo =
                modPressed &&
                !event.shiftKey &&
                (key.toLowerCase() === "z" || code === "KeyZ");
            const isRedo =
                modPressed &&
                ((event.shiftKey &&
                    (key.toLowerCase() === "z" || code === "KeyZ")) ||
                    (!event.shiftKey &&
                        (key.toLowerCase() === "y" || code === "KeyY")));

            if (isUndo || isRedo) {
                const macroSection = document.getElementById("macro-section");
                if (!macroSection?.classList.contains("active")) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                const cmd = isUndo
                    ? "undo_macro_actions"
                    : "redo_macro_actions";
                void invoke<boolean>(cmd)
                    .then((applied) => {
                        if (applied) {
                            notify(
                                isUndo
                                    ? t("macro.undone", "Undid macro change")
                                    : t("macro.redone", "Redid macro change"),
                                "info",
                                1600,
                            );
                        }
                    })
                    .catch((error) => {
                        notify(
                            error instanceof Error
                                ? error.message
                                : String(error),
                            "error",
                            2800,
                        );
                    });
                return;
            }

            const isPaste =
                (event.ctrlKey || event.metaKey) &&
                (key.toLowerCase() === "v" || code === "KeyV");
            const isSelectAll =
                (event.ctrlKey || event.metaKey) &&
                (key.toLowerCase() === "a" || code === "KeyA");
            if (selectedActionIds.size === 0 && !isPaste && !isSelectAll) {
                return;
            }

            const ids = selectionInListOrder();

            if (isSelectAll) {
                event.preventDefault();
                event.stopPropagation();
                const all = orderedActionIds();
                setSelection(all, all[0] ?? null);
                return;
            }

            if (key === "Delete" || code === "Delete") {
                event.preventDefault();
                event.stopPropagation();
                void removeActions(ids);
                return;
            }

            if (key === "Escape") {
                clearSelection();
                return;
            }

            if (
                (event.ctrlKey || event.metaKey) &&
                (key.toLowerCase() === "d" || code === "KeyD")
            ) {
                event.preventDefault();
                event.stopPropagation();
                void duplicateActions(ids);
                return;
            }

            if (
                (event.ctrlKey || event.metaKey) &&
                (key.toLowerCase() === "c" || code === "KeyC")
            ) {
                event.preventDefault();
                event.stopPropagation();
                void copySelectedActions();
                return;
            }

            if (
                (event.ctrlKey || event.metaKey) &&
                (key.toLowerCase() === "v" || code === "KeyV")
            ) {
                event.preventDefault();
                event.stopPropagation();
                void pasteCopiedActions();
                return;
            }

            const isArrowUp = key === "ArrowUp" || code === "ArrowUp";
            const isArrowDown = key === "ArrowDown" || code === "ArrowDown";

            if (
                (event.ctrlKey || event.metaKey) &&
                event.shiftKey &&
                (isArrowUp || isArrowDown)
            ) {
                event.preventDefault();
                event.stopPropagation();
                moveSelectedActions(isArrowUp ? -1 : 1);
            }
        },
        true,
    );
}

function appendHighlightedDetails(container: Element, text: string) {
    const parts = text.split(/(\d+(?:\.\d+)?(?:\s*ms)?)/gi).filter(Boolean);

    parts.forEach((part) => {
        const isNumber = /^\d+(?:\.\d+)?(?:\s*ms)?$/i.test(part.trim());
        const element = document.createElement("span");
        element.className = isNumber
            ? "action-detail-number"
            : "action-detail-text";
        element.textContent = part;
        container.appendChild(element);
    });
}

function getActionSummary(action: (typeof macroState.actions)[number]) {
    if (action.type === "sleep") {
        return action.details;
    }

    if (action.type === "scroll") {
        return action.details;
    }

    if (action.type === "move") {
        return t("macro.move_summary", "Move {details}", {
            details: `${action.details.charAt(0).toLowerCase()}${action.details.slice(1).replace(t("macro.instant_suffix", " (instant)"), "")}`,
        });
    }

    if (action.type === "mouse") {
        const actionLabel = action.name.includes("Hold")
            ? action.name.replace("Hold", "hold")
            : action.name.replace("Click", "click");
        return `${actionLabel} ${action.details.charAt(0).toLowerCase()}${action.details.slice(1)}`;
    }

    if (action.type === "keyboard") {
        return action.detailSuffix
            ? `${action.name.replace(t("macro.key_prefix", "Key "), "")} ${action.details}`
            : `${action.name.replace(t("macro.key_prefix", "Key "), "")} ${action.details}`;
    }

    return `${action.name} ${action.details}`.trim();
}

async function commitInlineActionConfig(
    actionId: number,
    rawConfig: Record<string, unknown>,
    patch: Record<string, unknown>,
) {
    const basePayload = rawConfigToBackendPayload(rawConfig);
    if (!basePayload) {
        return;
    }

    const nextConfig = {
        ...basePayload,
        ...patch,
    };

    try {
        const actionJson = JSON.stringify(nextConfig);
        await invoke("update_macro_action", {
            actionId,
            action_id: actionId,
            actionJson,
            action_json: actionJson,
        });
        await loadActionsFromBackend({ animateNew: false });
    } catch (error) {
        console.error("Failed to update macro action inline", error);
        notify(
            t(
                "macro.action_save_error",
                "Could not save this macro action. Check the values and try again.",
            ),
            "error",
            2200,
        );
    }
}

function attachInlineNumberEditor(
    target: HTMLElement | null | undefined,
    initialValue: number,
    min: number,
    max: number,
    onCommit: (nextValue: number) => Promise<void>,
) {
    if (!target) {
        return;
    }

    target.classList.add("macro-inline-editable");
    target.title = t("macro.inline_edit_hint", "Click to edit");

    target.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
    });

    target.addEventListener("click", (event) => {
        event.stopPropagation();
        if (target.dataset.editing === "true") {
            return;
        }
        target.dataset.editing = "true";

        const input = document.createElement("input");
        input.type = "number";
        input.className = "macro-inline-number-input";
        input.min = String(min);
        input.max = String(max);
        input.value = String(initialValue);

        let finished = false;
        const finish = async (saveChange: boolean) => {
            if (finished) {
                return;
            }
            finished = true;
            const parsed = Number.parseInt(input.value, 10);
            input.replaceWith(target);
            delete target.dataset.editing;

            if (!saveChange || !Number.isFinite(parsed)) {
                return;
            }
            const clamped = Math.min(max, Math.max(min, parsed));
            if (clamped !== initialValue) {
                await onCommit(clamped);
            }
        };

        input.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("keydown", (ev) => {
            ev.stopPropagation();
            if (ev.key === "Enter") {
                ev.preventDefault();
                void finish(true);
            } else if (ev.key === "Escape") {
                ev.preventDefault();
                void finish(false);
            }
        });
        input.addEventListener("blur", () => {
            void finish(true);
        });

        target.replaceWith(input);
        input.focus();
        input.select();
    });
}

function mapInlineKeyboardEvent(event: KeyboardEvent): { key: string; modifiers: string[] } | null {
    const modifiers: string[] = [];
    if (event.ctrlKey) modifiers.push("ctrl");
    if (event.shiftKey) modifiers.push("shift");
    if (event.altKey) modifiers.push("alt");
    if (event.metaKey) modifiers.push("win");

    const codeMap: Record<string, string> = {
        Numpad0: "kp0",
        Numpad1: "kp1",
        Numpad2: "kp2",
        Numpad3: "kp3",
        Numpad4: "kp4",
        Numpad5: "kp5",
        Numpad6: "kp6",
        Numpad7: "kp7",
        Numpad8: "kp8",
        Numpad9: "kp9",
        NumpadDecimal: "kpdot",
        NumpadDivide: "kpslash",
        NumpadMultiply: "kpasterisk",
        NumpadSubtract: "kpminus",
        NumpadAdd: "kpplus",
        NumpadEnter: "kpenter",
        NumLock: "numlock",
    };
    const keyMap: Record<string, string> = {
        " ": "space",
        enter: "enter",
        tab: "tab",
        backspace: "backspace",
        escape: "escape",
        capslock: "capslock",
        arrowup: "up",
        arrowdown: "down",
        arrowleft: "left",
        arrowright: "right",
        pageup: "pgup",
        pagedown: "pgdn",
        delete: "del",
        insert: "ins",
        home: "home",
        end: "end",
        numlock: "numlock",
    };

    const rawKey = codeMap[event.code] || keyMap[event.key.toLowerCase()] || normalizeKey(event.key.trim().toLowerCase());
    if (!rawKey || ["control", "shift", "alt", "meta"].includes(rawKey)) {
        return null;
    }

    return { key: rawKey, modifiers };
}

function attachInlineEditors(
    item: HTMLElement,
    action: (typeof macroState.actions)[number],
    details: Element,
) {
    const rawAction = macroState.rawActions.find(
        (entry) => Number(entry.id) === action.id,
    );
    const config = rawAction?.config;
    if (!config || !config.type) {
        return;
    }

    if (config.type === "sleep") {
        const numberEl = details.querySelector<HTMLElement>(".action-detail-number");
        const currentMs = Math.max(1, Number(config.duration_ms) || 100);
        attachInlineNumberEditor(numberEl, currentMs, 1, 3600000, async (nextMs) => {
            await commitInlineActionConfig(action.id, config, {
                duration_ms: nextMs,
            });
        });
        return;
    }

    if (config.type === "scroll") {
        const dirPill = details.querySelector<HTMLElement>(
            '[data-inline-role="scroll-dir"]',
        );
        if (dirPill) {
            dirPill.title = t("macro.inline_toggle_dir", "Click to flip direction");
            dirPill.addEventListener("pointerdown", (event) => event.stopPropagation());
            dirPill.addEventListener("click", (event) => {
                event.stopPropagation();
                const rawClicks = Number(config.clicks) || -1;
                const nextClicks = rawClicks === 0 ? -1 : -rawClicks;
                void commitInlineActionConfig(action.id, config, {
                    clicks: nextClicks,
                });
            });
        }

        const numberEl = details.querySelector<HTMLElement>(".action-detail-number");
        const rawClicks = Number(config.clicks) || -1;
        const absClicks = Math.max(1, Math.abs(rawClicks));
        const sign = rawClicks < 0 ? -1 : 1;
        attachInlineNumberEditor(numberEl, absClicks, 1, 100, async (nextSteps) => {
            await commitInlineActionConfig(action.id, config, {
                clicks: sign * nextSteps,
            });
        });
        return;
    }

    if (config.type === "move") {
        const numberEls = details.querySelectorAll<HTMLElement>(".action-detail-number");
        const currentX = Number(config.x) || 0;
        const currentY = Number(config.y) || 0;
        attachInlineNumberEditor(numberEls[0], currentX, -32768, 32768, async (nextX) => {
            await commitInlineActionConfig(action.id, config, {
                x: nextX,
            });
        });
        attachInlineNumberEditor(numberEls[1], currentY, -32768, 32768, async (nextY) => {
            await commitInlineActionConfig(action.id, config, {
                y: nextY,
            });
        });

        const base = rawConfigToBackendPayload(config);
        const currentStyle = base?.style;
        if (currentStyle && typeof currentStyle === "object" && numberEls[2]) {
            if ("linear" in currentStyle) {
                const dur = Math.max(
                    1,
                    Number((currentStyle as { linear?: { duration_ms?: unknown } }).linear?.duration_ms) || 300,
                );
                attachInlineNumberEditor(numberEls[2], dur, 1, 60000, async (nextMs) => {
                    await commitInlineActionConfig(action.id, config, {
                        style: { linear: { duration_ms: nextMs } },
                    });
                });
            } else if ("smooth" in currentStyle) {
                const dur = Math.max(
                    1,
                    Number((currentStyle as { smooth?: { duration_ms?: unknown } }).smooth?.duration_ms) || 300,
                );
                attachInlineNumberEditor(numberEls[2], dur, 1, 60000, async (nextMs) => {
                    await commitInlineActionConfig(action.id, config, {
                        style: { smooth: { path: [], duration_ms: nextMs } },
                    });
                });
            }
        }

        const stylePill = details.querySelector<HTMLElement>(
            '[data-inline-role="move-style"]',
        );
        if (stylePill) {
            stylePill.title = t("macro.inline_cycle_mode", "Click to switch mode");
            stylePill.addEventListener("pointerdown", (event) => event.stopPropagation());
            stylePill.addEventListener("click", (event) => {
                event.stopPropagation();
                let nextStyle: unknown = { linear: { duration_ms: 300 } };
                if (currentStyle && typeof currentStyle === "object") {
                    if ("linear" in currentStyle) {
                        const dur =
                            Number(
                                (currentStyle as { linear?: { duration_ms?: unknown } })
                                    .linear?.duration_ms,
                            ) || 300;
                        nextStyle = { smooth: { path: [], duration_ms: dur } };
                    } else if ("smooth" in currentStyle) {
                        nextStyle = "instant";
                    }
                }
                void commitInlineActionConfig(action.id, config, {
                    style: nextStyle,
                });
            });
        }
        return;
    }

    if (config.type === "mouse") {
        const buttonPill = details.querySelector<HTMLElement>(
            '[data-inline-role="mouse-button"]',
        );
        if (buttonPill) {
            buttonPill.title = t("macro.inline_cycle_button", "Click to switch button");
            buttonPill.addEventListener("pointerdown", (event) => event.stopPropagation());
            buttonPill.addEventListener("click", (event) => {
                event.stopPropagation();
                const supported = macroState.capabilities.supported_mouse_buttons.length > 0
                    ? macroState.capabilities.supported_mouse_buttons
                    : ["left", "middle", "right"];
                const currentButton = String(config.button || "left").toLowerCase();
                const idx = supported.indexOf(currentButton);
                const nextButton = supported[(idx + 1) % supported.length];
                void commitInlineActionConfig(action.id, config, {
                    button: nextButton,
                });
            });
        }

        const modePill = details.querySelector<HTMLElement>(
            '[data-inline-role="mouse-mode"]',
        );
        if (modePill) {
            modePill.title = t("macro.inline_cycle_mode", "Click to switch mode");
            modePill.addEventListener("pointerdown", (event) => event.stopPropagation());
            modePill.addEventListener("click", (event) => {
                event.stopPropagation();
                const holdMs = getHoldMs(config.action);
                let nextAction: unknown = { hold: { duration_ms: 100 } };
                if (holdMs !== null) {
                    nextAction = "down";
                } else if (config.action === "down") {
                    nextAction = "up";
                } else if (config.action === "up") {
                    nextAction = "press";
                }
                void commitInlineActionConfig(action.id, config, {
                    action: nextAction,
                });
            });
        }

        const holdMs = getHoldMs(config.action);
        if (holdMs !== null) {
            const currentHoldMs = Math.max(1, holdMs);
            const numberEls = details.querySelectorAll<HTMLElement>(".action-detail-number");
            const holdNumberEl = numberEls[numberEls.length - 1];
            attachInlineNumberEditor(holdNumberEl, currentHoldMs, 1, 60000, async (nextMs) => {
                await commitInlineActionConfig(action.id, config, {
                    action: { hold: { duration_ms: nextMs } },
                });
            });
        }
        return;
    }

    if (config.type === "keyboard") {
        const modePill = details.querySelector<HTMLElement>(
            '[data-inline-role="key-mode"]',
        );
        if (modePill) {
            modePill.title = t("macro.inline_cycle_mode", "Click to switch mode");
            modePill.addEventListener("pointerdown", (event) => event.stopPropagation());
            modePill.addEventListener("click", (event) => {
                event.stopPropagation();
                const holdMs = getHoldMs(config.action);
                let nextAction: unknown = { hold: { duration_ms: 50 } };
                if (holdMs !== null) {
                    nextAction = "down";
                } else if (config.action === "down") {
                    nextAction = "up";
                } else if (config.action === "up") {
                    nextAction = "press";
                }
                void commitInlineActionConfig(action.id, config, {
                    action: nextAction,
                });
            });
        }

        const combo = details.querySelector<HTMLElement>(".key-badge-combo");
        if (combo) {
            combo.classList.add("macro-inline-editable");
            combo.title = t("macro.inline_edit_key", "Click to rebind key");
            combo.addEventListener("pointerdown", (event) => event.stopPropagation());
            combo.addEventListener("click", (event) => {
                event.stopPropagation();
                if (combo.dataset.capturing === "true") {
                    return;
                }
                combo.dataset.capturing = "true";
                const previousNodes = Array.from(combo.childNodes);
                const badge = document.createElement("span");
                badge.className = "macro-inline-capturing";
                badge.textContent = t("macro.press_key_inline", "Press key...");
                combo.replaceChildren(badge);

                const cleanup = () => {
                    window.removeEventListener("keydown", onKeyDown, true);
                    window.removeEventListener("pointerdown", onOutsidePointer, true);
                    delete combo.dataset.capturing;
                };

                const restore = () => {
                    cleanup();
                    if (combo.isConnected) {
                        combo.replaceChildren(...previousNodes);
                    }
                };

                const onOutsidePointer = (ev: PointerEvent) => {
                    if (!item.contains(ev.target as Node)) {
                        restore();
                    }
                };

                const onKeyDown = (ev: KeyboardEvent) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    if (ev.key === "Escape") {
                        restore();
                        return;
                    }
                    const mapped = mapInlineKeyboardEvent(ev);
                    if (!mapped) {
                        return;
                    }
                    cleanup();
                    void commitInlineActionConfig(action.id, config, {
                        key: mapped.key,
                        text: null,
                        modifiers: mapped.modifiers,
                    });
                };

                window.addEventListener("keydown", onKeyDown, true);
                window.addEventListener("pointerdown", onOutsidePointer, true);
            });
        }

        const holdMs = getHoldMs(config.action);
        if (holdMs !== null) {
            const currentHoldMs = Math.max(1, holdMs);
            const suffixNumberEl = details.querySelector<HTMLElement>(
                ".action-detail-suffix .action-detail-number",
            );
            attachInlineNumberEditor(suffixNumberEl, currentHoldMs, 1, 60000, async (nextMs) => {
                await commitInlineActionConfig(action.id, config, {
                    action: { hold: { duration_ms: nextMs } },
                });
            });
        }
    }
}

function createActionElement(
    action: (typeof macroState.actions)[number],
    animate = false,
) {
    const item = document.createElement("div");
    item.className = "macro-action-item";
    item.setAttribute("data-action-id", String(action.id));
    if (animate) {
        item.classList.add("adding");
    }
    if (macroState.currentPlayingActionId === action.id) {
        item.classList.add("playing");
    }
    if (selectedActionIds.has(action.id)) {
        item.classList.add("selected");
        item.setAttribute("aria-selected", "true");
    }

    item.innerHTML = `
        <button class="action-drag-handle" type="button" aria-label="${t("macro.drag_to_reorder", "Drag to reorder")}" title="${t("macro.drag_to_reorder", "Drag to reorder")}">
            <span class="icon">&#57579;</span>
        </button>
        <div class="action-icon"><span class="icon">${action.icon}</span></div>
        <div class="action-info">
            <span class="action-details"></span>
        </div>
        <button class="action-edit" type="button" data-id="${action.id}" aria-label="${t("macro.edit_action_btn", "Edit action")}" title="${t("macro.edit_action_btn", "Edit action")}">
            <span class="icon">&#57714;</span>
        </button>
        <button class="action-duplicate" type="button" data-id="${action.id}" aria-label="${t("macro.duplicate_action", "Duplicate action")}" title="${t("macro.duplicate_action", "Duplicate action")}">
            <span class="icon">&#57502;</span>
        </button>
        <button class="action-remove" type="button" data-id="${action.id}" aria-label="${t("macro.remove_action", "Remove action")}" title="${t("macro.remove_action", "Remove action")}">
            <span class="icon">&#57742;</span>
        </button>
    `;

    const details = item.querySelector(".action-details");
    const rawConfig = macroState.rawActions.find(
        (entry) => Number(entry.id) === action.id,
    )?.config;

    if (details && action.detailKeys?.length) {
        details.classList.add("action-details-keys");
        const prefix = document.createElement("span");
        prefix.className = "macro-inline-pill";
        prefix.dataset.inlineRole = "key-mode";
        prefix.textContent = action.name.replace(t("macro.key_prefix", "Key "), "").trim();
        details.appendChild(prefix);

        const combo = document.createElement("span");
        combo.className = "key-badge-combo";
        setKeyBadgeContent(combo, action.detailKeys);
        details.appendChild(combo);

        if (action.detailSuffix) {
            const suffix = document.createElement("span");
            suffix.className = "action-detail-suffix";
            appendHighlightedDetails(suffix, action.detailSuffix);
            details.appendChild(suffix);
        }
    } else if (details && action.type === "mouse") {
        const btnRaw = String(rawConfig?.button || "left").toLowerCase();
        const btnLabels: Record<string, string> = {
            left: "LMB",
            right: "RMB",
            middle: "MMB",
            x1: "X1",
            x2: "X2",
        };
        const holdMs = getHoldMs(rawConfig?.action);
        const modeLabel =
            holdMs !== null
                ? t("hold", "Hold")
                : rawConfig?.action === "down"
                  ? t("config.down", "Down")
                  : rawConfig?.action === "up"
                    ? t("config.up", "Up")
                    : t("macro.quick_click", "Click");

        const btnPill = document.createElement("span");
        btnPill.className = "macro-inline-pill";
        btnPill.dataset.inlineRole = "mouse-button";
        btnPill.textContent = btnLabels[btnRaw] || btnRaw.toUpperCase();
        details.appendChild(btnPill);

        const modePill = document.createElement("span");
        modePill.className = "macro-inline-pill";
        modePill.dataset.inlineRole = "mouse-mode";
        modePill.textContent = modeLabel.toLowerCase();
        details.appendChild(modePill);

        appendHighlightedDetails(
            details,
            ` ${action.details.charAt(0).toLowerCase()}${action.details.slice(1)}`,
        );
    } else if (details && action.type === "scroll") {
        const dirText =
            Number(rawConfig?.clicks || 0) < 0
                ? t("config.down", "Down")
                : t("config.up", "Up");
        const dirIdx = action.details.indexOf(dirText);
        if (dirIdx >= 0) {
            const before = action.details.slice(0, dirIdx);
            const after = action.details.slice(dirIdx + dirText.length);
            if (before) {
                appendHighlightedDetails(details, before);
            }
            const dirPill = document.createElement("span");
            dirPill.className = "macro-inline-pill";
            dirPill.dataset.inlineRole = "scroll-dir";
            dirPill.textContent = dirText;
            details.appendChild(dirPill);
            if (after) {
                appendHighlightedDetails(details, after);
            }
        } else {
            appendHighlightedDetails(details, getActionSummary(action));
        }
    } else if (details && action.type === "move") {
        const summary = getActionSummary(action);
        const styleMatch = summary.match(/\s*\(([^)]+)\)\s*$/);
        const before = styleMatch
            ? summary.slice(0, styleMatch.index).trimEnd()
            : summary;
        appendHighlightedDetails(details, before);

        const rawStyle = String(rawConfig?.style || "instant");
        let styleLabel = "instant";
        let styleDurationMs: number | null = null;
        if (rawStyle.startsWith("linear_")) {
            styleLabel = "linear";
            styleDurationMs = Math.max(1, Number.parseInt(rawStyle.slice(7), 10) || 300);
        } else if (rawStyle.startsWith("smooth_")) {
            styleLabel = "smooth";
            const parts = rawStyle.split("_");
            styleDurationMs = Math.max(1, Number.parseInt(parts[1] || "300", 10) || 300);
        }

        const stylePill = document.createElement("span");
        stylePill.className = "macro-inline-pill";
        stylePill.dataset.inlineRole = "move-style";
        stylePill.textContent = styleLabel;
        details.appendChild(stylePill);

        if (styleDurationMs !== null) {
            appendHighlightedDetails(details, `${styleDurationMs}ms`);
        }
    } else if (details) {
        appendHighlightedDetails(details, getActionSummary(action));
    }

    if (details) {
        attachInlineEditors(item, action, details);
    }

    const dragHandle = item.querySelector<HTMLElement>(".action-drag-handle");
    dragHandle?.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
            return;
        }

        event.preventDefault();
        finishPointerDrag(false);
        pointerDragState = {
            actionId: action.id,
            pointerId: event.pointerId,
            item,
            startY: event.clientY,
            hasMoved: false,
            previousActions: [...macroState.actions],
        };

        bindPointerDragListeners();
        item.classList.add("drag-pressed");
    });

    item.querySelector(".action-remove")?.addEventListener("click", () => {
        item.classList.add("removing");
        window.setTimeout(() => {
            void removeActions([action.id]);
        }, 300);
    });

    item.addEventListener("click", (event) => {
        if ((event.target as HTMLElement).closest("button")) {
            return;
        }
        selectAction(action.id, event);
    });

    item.querySelector(".action-edit")?.addEventListener("click", () => {
        window.dispatchEvent(
            new CustomEvent("flu:edit-macro-action", {
                detail: { actionId: action.id },
            }),
        );
    });

    item.querySelector(".action-duplicate")?.addEventListener("click", () => {
        void duplicateActions([action.id]);
    });

    if (animate) {
        item.addEventListener(
            "animationend",
            () => item.classList.remove("adding"),
            { once: true },
        );
    }

    return item;
}

export function renderActions(
    options: { animateNew?: boolean; animateReorder?: boolean } = {},
) {
    const rawTotalMs = getMacroDurationMs(macroState.rawActions);
    const speedMultiplier = (window as any).flu_macro_speed_multiplier || 1.0;
    const totalMs = Math.round(rawTotalMs / speedMultiplier);
    (window as any).flu_macro_duration = totalMs;
    const durationValEl = document.getElementById("macro-duration-val");
    if (durationValEl) {
        durationValEl.textContent = formatDuration(totalMs);
    }
    const updateCPSFn = (window as any).flu_update_cps;
    if (typeof updateCPSFn === "function") {
        updateCPSFn();
    }

    const listContainer = getListContainer();
    if (!listContainer) {
        return;
    }

    const previousPositions = options.animateReorder
        ? new Map(
              getActionItems()
                  .map((item) => {
                      const id = getActionIdFromElement(item);
                      return id === null
                          ? null
                          : ([id, item.getBoundingClientRect()] as const);
                  })
                  .filter(
                      (entry): entry is readonly [number, DOMRect] =>
                          entry !== null,
                  ),
          )
        : null;

    for (const id of [...selectedActionIds]) {
        if (!macroState.actions.some((action) => action.id === id)) {
            selectedActionIds.delete(id);
        }
    }
    if (
        selectionAnchorId !== null &&
        !macroState.actions.some((action) => action.id === selectionAnchorId)
    ) {
        selectionAnchorId = null;
    }

    updateSelectionBar();

    if (macroState.actions.length === 0) {
        listContainer.innerHTML = `
            <div class="macro-list-empty">
                <span>${t("macro.no_actions", "No actions recorded yet")}</span>
            </div>
        `;
        return;
    }

    listContainer.querySelector(".macro-list-empty")?.remove();
    const existingIds = new Set(
        Array.from(
            listContainer.querySelectorAll<HTMLElement>(".macro-action-item"),
        ).map((element) => element.getAttribute("data-action-id") || ""),
    );
    const liveIds = new Set(
        macroState.actions.map((action) => String(action.id)),
    );
    listContainer
        .querySelectorAll<HTMLElement>(".macro-action-item")
        .forEach((element) => {
            const id = element.getAttribute("data-action-id") || "";
            if (!liveIds.has(id)) {
                element.remove();
            }
        });

    let addedNewItemAtEnd = false;
    const lastActionId =
        macroState.actions[macroState.actions.length - 1]?.id ?? null;
    macroState.actions.forEach((action) => {
        const existing = listContainer.querySelector<HTMLElement>(
            `.macro-action-item[data-action-id="${action.id}"]`,
        );
        const isNewItem = !existingIds.has(String(action.id));
        const shouldAnimate = Boolean(options.animateNew && isNewItem);
        const item = createActionElement(action, shouldAnimate);
        addedNewItemAtEnd ||= isNewItem && action.id === lastActionId;
        if (existing) {
            existing.replaceWith(item);
        } else {
            listContainer.appendChild(item);
        }
    });

    macroState.actions.forEach((action) => {
        const item = listContainer.querySelector<HTMLElement>(
            `.macro-action-item[data-action-id="${action.id}"]`,
        );
        if (item) {
            listContainer.appendChild(item);
        }
    });

    if (previousPositions) {
        macroState.actions.forEach((action) => {
            const item = listContainer.querySelector<HTMLElement>(
                `.macro-action-item[data-action-id="${action.id}"]`,
            );
            const previous = previousPositions.get(action.id);
            if (!item || !previous) return;

            const next = item.getBoundingClientRect();
            const deltaY = previous.top - next.top;
            if (Math.abs(deltaY) < 1) return;

            item.animate(
                [
                    { transform: `translateY(${deltaY}px)` },
                    { transform: "translateY(0)" },
                ],
                {
                    duration: 180,
                    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
                },
            );
        });
    }

    if (options.animateNew && addedNewItemAtEnd) {
        const isMinimized =
            document.body.classList.contains("window-minimized") ||
            document.hidden;
        window.requestAnimationFrame(() => {
            listContainer.scrollTo({
                top: listContainer.scrollHeight,
                behavior: isMinimized ? "auto" : "smooth",
            });
        });
    }
}

export function updateCurrentActionHighlight() {
    const listContainer = getListContainer();
    if (!listContainer) {
        return;
    }

    const isMinimized =
        document.body.classList.contains("window-minimized") ||
        document.hidden ||
        (window as any).flu_window_hidden;
    if (isMinimized) {
        return;
    }

    const activeId = macroState.currentPlayingActionId;
    listContainer
        .querySelectorAll(".macro-action-item.playing")
        .forEach((element) => {
            const id = Number(element.getAttribute("data-action-id"));
            if (activeId === null || id !== activeId) {
                element.classList.remove("playing");
            }
        });

    if (activeId === null) {
        return;
    }

    const target = listContainer.querySelector<HTMLElement>(
        `.macro-action-item[data-action-id="${activeId}"]`,
    );
    if (target) {
        target.classList.add("playing");
        target.scrollIntoView({ block: "nearest", behavior: "auto" });
    }
}

export async function loadActionsFromBackend(
    options: { animateNew?: boolean } = {},
) {
    const rawActions = await invoke<MacroBackendAction[]>("get_macro_actions");
    macroState.rawActions = rawActions;
    macroState.actions = rawActions
        .map((item) => fromBackendAction(item))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
    renderActions(options);
}
