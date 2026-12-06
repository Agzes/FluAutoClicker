import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "./i18n";

export type ToastKind = "info" | "success" | "warning" | "error";
export type NotificationSource = "app" | "announcement";

export type ToastAction = {
    label: string;
    onClick: () => void | Promise<void>;
    icon?: string;
};

export type ToastOptions = ToastAction & {
    channel?: "updates";
    title?: string;
    icon?: string;
};

export type NotificationEntry = {
    id: string;
    kind: ToastKind;
    title?: string;
    message: string;
    timestamp: number;
    read: boolean;
    source: NotificationSource;
    dedupeKey?: string;
    actionLabel?: string;
    actionUrl?: string;
};

const HISTORY_STORAGE_KEY = "flu-notification-history-v1";
const MAX_HISTORY_ITEMS = 50;

function toastIcon(kind: ToastKind): string {
    if (kind === "success") return "&#57894;";
    if (kind === "warning") return "&#57747;";
    if (kind === "error") return "&#57463;";
    return "&#57593;";
}

function toastColor(kind: ToastKind): string {
    if (kind === "success") return "#57d18d";
    if (kind === "warning") return "#ffc107";
    if (kind === "error") return "#ff6666";
    return "var(--accent)";
}

function loadHistory(): NotificationEntry[] {
    try {
        const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(
                (item): item is NotificationEntry =>
                    item &&
                    typeof item === "object" &&
                    typeof item.id === "string" &&
                    typeof item.message === "string" &&
                    typeof item.timestamp === "number",
            )
            .slice(0, MAX_HISTORY_ITEMS);
    } catch {
        return [];
    }
}

let history: NotificationEntry[] = loadHistory();

function saveHistory() {
    try {
        localStorage.setItem(
            HISTORY_STORAGE_KEY,
            JSON.stringify(history.slice(0, MAX_HISTORY_ITEMS)),
        );
    } catch {}
}

function updateUnreadIndicator() {
    const dot = document.getElementById("notifications-unread-dot");
    if (!dot) return;
    const unreadCount = history.filter((item) => !item.read).length;
    dot.classList.toggle("visible", unreadCount > 0);
    dot.dataset.count = unreadCount > 9 ? "9+" : String(unreadCount);
}

function formatRelativeTime(ts: number): string {
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });
}

export function renderNotificationHistory() {
    const list = document.getElementById("notifications-history-list");
    const empty = document.getElementById("notifications-empty-state");
    const clearBtn = document.getElementById(
        "notifications-clear-btn",
    ) as HTMLButtonElement | null;

    updateUnreadIndicator();

    if (!list || !empty) return;
    list.replaceChildren();

    if (clearBtn) {
        clearBtn.disabled = history.length === 0;
        clearBtn.style.display = history.length === 0 ? "none" : "";
    }

    if (history.length === 0) {
        empty.style.display = "flex";
        list.style.display = "none";
        return;
    }

    empty.style.display = "none";
    list.style.display = "flex";

    const fragment = document.createDocumentFragment();
    for (const entry of history) {
        const card = document.createElement("div");
        card.className = "settings-list-item notification-history-item";
        card.dataset.kind = entry.kind;
        card.style.setProperty("--notif-color", toastColor(entry.kind));

        const iconWrap = document.createElement("div");
        iconWrap.className = "settings-item-icon notification-history-icon";
        const iconSpan = document.createElement("span");
        iconSpan.className = "icon";
        iconSpan.innerHTML = toastIcon(entry.kind);
        iconWrap.appendChild(iconSpan);

        const content = document.createElement("div");
        content.className = "settings-item-content";

        const titleEl = document.createElement("span");
        titleEl.className = "settings-item-title";
        titleEl.textContent =
            entry.title ||
            (entry.source === "announcement"
                ? t("announcement.badge", "Announcement")
                : t(`notifications.kind.${entry.kind}`, entry.kind.toUpperCase()));

        const msgEl = document.createElement("span");
        msgEl.className = "settings-item-desc notification-history-msg";
        msgEl.textContent = entry.message;

        content.append(titleEl, msgEl);

        const meta = document.createElement("div");
        meta.className = "notification-history-meta";

        if (entry.actionUrl && entry.actionLabel) {
            const actionBtn = document.createElement("button");
            actionBtn.type = "button";
            actionBtn.className = "updates-check-btn notification-history-link";
            actionBtn.textContent = entry.actionLabel;
            actionBtn.addEventListener("click", () => {
                if (entry.actionUrl?.startsWith("https://")) {
                    void openUrl(entry.actionUrl);
                }
            });
            meta.appendChild(actionBtn);
        }

        const timeEl = document.createElement("span");
        timeEl.className = "notification-history-time";
        timeEl.textContent = formatRelativeTime(entry.timestamp);
        meta.appendChild(timeEl);

        card.append(iconWrap, content, meta);
        fragment.appendChild(card);
    }

    list.appendChild(fragment);
}

export function recordNotification(input: {
    kind: ToastKind;
    title?: string;
    message: string;
    source?: NotificationSource;
    dedupeKey?: string;
    read?: boolean;
    actionLabel?: string;
    actionUrl?: string;
}) {
    const trimmed = input.message.trim();
    if (!trimmed) return;

    if (
        input.dedupeKey &&
        history.some((item) => item.dedupeKey === input.dedupeKey)
    ) {
        return;
    }

    const latest = history[0];
    if (
        latest &&
        latest.message === trimmed &&
        latest.kind === input.kind &&
        Date.now() - latest.timestamp < 1500
    ) {
        return;
    }

    const section = document.getElementById("section-notifications");
    const isHistoryVisible = Boolean(section?.classList.contains("active"));

    const entry: NotificationEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: input.kind,
        title: input.title,
        message: trimmed,
        timestamp: Date.now(),
        read: input.read ?? isHistoryVisible,
        source: input.source ?? "app",
        dedupeKey: input.dedupeKey,
        actionLabel: input.actionLabel,
        actionUrl: input.actionUrl,
    };

    history.unshift(entry);
    if (history.length > MAX_HISTORY_ITEMS) {
        history.length = MAX_HISTORY_ITEMS;
    }
    saveHistory();
    renderNotificationHistory();
}

export function markAllNotificationsRead() {
    let changed = false;
    for (const item of history) {
        if (!item.read) {
            item.read = true;
            changed = true;
        }
    }
    if (changed) {
        saveHistory();
    }
    updateUnreadIndicator();
}

export function clearNotificationHistory() {
    history = [];
    saveHistory();
    renderNotificationHistory();
}

export function removeNotificationByDedupeKey(dedupeKey: string) {
    const next = history.filter((item) => item.dedupeKey !== dedupeKey);
    if (next.length === history.length) return;
    history = next;
    saveHistory();
    renderNotificationHistory();
}

export function initNotifications() {
    document
        .getElementById("notifications-clear-btn")
        ?.addEventListener("click", () => {
            clearNotificationHistory();
        });
    renderNotificationHistory();
}

function ensureToastContainer(): HTMLElement {
    const existing = document.getElementById("toast-container");
    if (existing) return existing;

    const container = document.createElement("div");
    container.id = "toast-container";
    container.setAttribute("aria-live", "polite");
    container.setAttribute("aria-atomic", "false");
    document.body.appendChild(container);
    return container;
}

export function notify(
    message: string,
    kind: ToastKind = "info",
    timeoutMs = 3200,
    action?: ToastOptions,
) {
    recordNotification({
        kind,
        title: action?.title,
        message,
        source: "app",
    });
    toastQueue.push({ message, kind, timeoutMs, action });
    showNextToast();
}

type ToastEntry = {
    message: string;
    kind: ToastKind;
    timeoutMs: number;
    action?: ToastOptions;
};

const toastQueue: ToastEntry[] = [];
let toastActive = false;

function showNextToast() {
    if (toastActive) return;

    const entry = toastQueue.shift();
    if (!entry) {
        toastActive = false;
        return;
    }

    toastActive = true;
    const container = ensureToastContainer();

    const item = document.createElement("div");
    item.className = "toast-item";
    item.dataset.toastKind = entry.kind;
    item.style.setProperty("--toast-color", toastColor(entry.kind));

    const icon = document.createElement("span");
    icon.className = "icon toast-icon";
    icon.innerHTML = entry.action?.icon || toastIcon(entry.kind);
    item.appendChild(icon);

    const body = document.createElement("div");
    body.className = "toast-body";

    const copy = document.createElement("div");
    copy.className = "toast-copy";

    if (entry.action?.title) {
        const title = document.createElement("span");
        title.className = "toast-title";
        title.textContent = entry.action.title;
        title.title = entry.action.title;
        copy.appendChild(title);
    }

    const text = document.createElement("p");
    text.className = "toast-message";
    text.textContent = entry.message;
    text.title = entry.message;
    copy.appendChild(text);
    body.appendChild(copy);

    let finished = false;
    let timer = 0;
    let remainingMs = Math.max(800, entry.timeoutMs);
    let startedAt = Date.now();

    const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        item.dataset.visible = "false";
        window.setTimeout(() => {
            item.remove();
            toastActive = false;
            showNextToast();
        }, 220);
    };

    const startTimer = () => {
        if (finished) return;
        startedAt = Date.now();
        window.clearTimeout(timer);
        timer = window.setTimeout(finish, remainingMs);
    };

    item.addEventListener("mouseenter", () => {
        if (finished) return;
        window.clearTimeout(timer);
        const elapsed = Date.now() - startedAt;
        remainingMs = Math.max(500, remainingMs - elapsed);
    });

    item.addEventListener("mouseleave", () => {
        startTimer();
    });

    if (entry.action) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "toast-action";
        button.textContent = entry.action.label;
        button.addEventListener("click", () => {
            void Promise.resolve(entry.action!.onClick()).finally(finish);
        });
        body.appendChild(button);
    }

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "toast-dismiss";
    dismissBtn.title = t("close", "Close");
    dismissBtn.setAttribute("aria-label", t("close", "Close"));
    dismissBtn.innerHTML = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
    dismissBtn.addEventListener("click", finish);
    body.appendChild(dismissBtn);

    item.appendChild(body);
    container.appendChild(item);
    requestAnimationFrame(() => {
        item.dataset.visible = "true";
    });

    startTimer();
}
