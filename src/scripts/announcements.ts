import { openUrl } from "@tauri-apps/plugin-opener";
import { openDrawer } from "./drawer";
import { getLanguage, t } from "./i18n";
import {
    recordNotification,
    removeNotificationByDedupeKey,
    ToastKind,
} from "./notifications";

const ANNOUNCEMENT_URL =
    "https://raw.githubusercontent.com/Agzes/FluAutoClicker/next/docs/updates/announcement.json";
const CACHE_STORAGE_KEY = "flu-announcement-cache-v1";
const DISMISSED_STORAGE_KEY = "flu-dismissed-announcements-v1";
const CHECK_TTL_MS = 60 * 60 * 1000;
const sessionDismissedIds = new Set<string>();

type LocalizedText = string | Record<string, string>;

type AnnouncementAction = {
    label: LocalizedText;
    url?: string;
    drawer?: "updates" | "settings" | "help" | "hotkeys" | "notifications";
};

export type AnnouncementItem = {
    id: string;
    enabled?: boolean;
    severity?: ToastKind;
    title?: LocalizedText;
    message: LocalizedText;
    action?: AnnouncementAction;
    min_version?: string;
    max_version?: string;
    channels?: Array<"latest" | "nightly">;
    platforms?: Array<"windows" | "linux" | "macos">;
    starts_at?: string;
    expires_at?: string;
    dismissible?: boolean;
    show_once?: boolean;
    sticky?: boolean;
};

type CachedAnnouncementFeed = {
    etag?: string;
    checkedAt?: number;
    items?: AnnouncementItem[];
};

function severityIcon(kind: ToastKind): string {
    if (kind === "success") return "&#57894;";
    if (kind === "warning") return "&#57747;";
    if (kind === "error") return "&#57463;";
    return "&#57593;";
}

function severityColor(kind: ToastKind): string {
    if (kind === "success") return "#57d18d";
    if (kind === "warning") return "#ffc107";
    if (kind === "error") return "#ff6666";
    return "var(--accent)";
}

function resolveLocalized(value: LocalizedText | undefined): string {
    if (!value) return "";
    if (typeof value === "string") return value;
    const lang = getLanguage();
    return (
        value[lang] ||
        value.en ||
        Object.values(value).find((v) => typeof v === "string" && v.trim()) ||
        ""
    );
}

function detectPlatform(): "windows" | "linux" | "macos" {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("win")) return "windows";
    if (ua.includes("mac")) return "macos";
    return "linux";
}

function getActiveChannel(): "latest" | "nightly" {
    try {
        const stored = localStorage.getItem("flu-update-channel");
        return stored === "nightly" ? "nightly" : "latest";
    } catch {
        return "latest";
    }
}

function parseSemver(raw: string): [number, number, number, string] | null {
    const clean = raw.trim().replace(/^v/i, "");
    const [core, pre = ""] = clean.split("-", 2);
    const parts = core.split(".").map((n) => Number.parseInt(n, 10));
    if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0, pre];
}

function comparePrerelease(a: string, b: string): number {
    if (a === b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    const pa = a.split(".");
    const pb = b.split(".");
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i += 1) {
        const sa = pa[i];
        const sb = pb[i];
        if (sa === undefined) return -1;
        if (sb === undefined) return 1;
        const na = /^\d+$/.test(sa) ? Number.parseInt(sa, 10) : null;
        const nb = /^\d+$/.test(sb) ? Number.parseInt(sb, 10) : null;
        if (na !== null && nb !== null) {
            if (na !== nb) return na > nb ? 1 : -1;
        } else if (na !== null) {
            return -1;
        } else if (nb !== null) {
            return 1;
        } else if (sa !== sb) {
            return sa > sb ? 1 : -1;
        }
    }
    return 0;
}

function compareVersions(a: string, b: string): number {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa || !pb) return 0;
    for (let i = 0; i < 3; i += 1) {
        if (pa[i] !== pb[i]) return (pa[i] as number) > (pb[i] as number) ? 1 : -1;
    }
    return comparePrerelease(pa[3], pb[3]);
}

function getDismissedIds(): Set<string> {
    try {
        const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed)
            ? new Set(parsed.filter((v): v is string => typeof v === "string"))
            : new Set();
    } catch {
        return new Set();
    }
}

function addDismissedId(id: string, persist: boolean) {
    sessionDismissedIds.add(id);
    if (!persist) return;
    const ids = getDismissedIds();
    ids.add(id);
    try {
        localStorage.setItem(
            DISMISSED_STORAGE_KEY,
            JSON.stringify(Array.from(ids).slice(-50)),
        );
    } catch {}
}

function loadCache(): CachedAnnouncementFeed {
    try {
        const raw = localStorage.getItem(CACHE_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

function saveCache(cache: CachedAnnouncementFeed) {
    try {
        localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache));
    } catch {}
}

function normalizeFeedPayload(payload: unknown): AnnouncementItem[] {
    if (!payload || typeof payload !== "object") return [];
    if (Array.isArray(payload)) {
        return payload.filter(
            (item): item is AnnouncementItem =>
                Boolean(item && typeof item === "object" && "id" in item),
        );
    }
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.announcements)) {
        return obj.announcements.filter(
            (item): item is AnnouncementItem =>
                Boolean(item && typeof item === "object" && "id" in item),
        );
    }
    if (typeof obj.id === "string" && obj.message) {
        return [obj as unknown as AnnouncementItem];
    }
    return [];
}

function isAnnouncementEligible(
    item: AnnouncementItem,
    dismissed: Set<string>,
): boolean {
    if (!item.id || item.enabled === false) return false;
    if (sessionDismissedIds.has(item.id)) return false;
    if (item.show_once && dismissed.has(item.id)) return false;

    const now = Date.now();
    if (item.starts_at) {
        const startMs = Date.parse(item.starts_at);
        if (!Number.isNaN(startMs) && now < startMs) return false;
    }
    if (item.expires_at) {
        const expMs = Date.parse(item.expires_at);
        if (!Number.isNaN(expMs) && now > expMs) return false;
    }

    if (Array.isArray(item.platforms) && item.platforms.length > 0) {
        if (!item.platforms.includes(detectPlatform())) return false;
    }

    if (Array.isArray(item.channels) && item.channels.length > 0) {
        if (!item.channels.includes(getActiveChannel())) return false;
    }

    const currentVersion = __APP_VERSION__;
    if (item.min_version && compareVersions(currentVersion, item.min_version) < 0) {
        return false;
    }
    if (item.max_version && compareVersions(currentVersion, item.max_version) > 0) {
        return false;
    }

    return resolveLocalized(item.message).trim().length > 0;
}

function handleAnnouncementAction(action: AnnouncementAction) {
    if (action.url && action.url.startsWith("https://")) {
        void openUrl(action.url);
        return;
    }
    if (action.drawer === "updates") {
        openDrawer("section-updates", "Help & Resources > Updates", "&#xe47b;");
    } else if (action.drawer === "settings") {
        openDrawer("section-settings", "Settings > General", "&#xe154;");
    } else if (action.drawer === "help") {
        openDrawer("section-help", "Help & Resources", "&#xe47b;");
    } else if (action.drawer === "hotkeys") {
        openDrawer("section-hotkeys", "Hotkeys", "&#xe284;");
    } else if (action.drawer === "notifications") {
        openDrawer("section-notifications", "Notifications", "&#57593;");
    }
}

function renderAnnouncementBanner(item: AnnouncementItem | null) {
    const banner = document.getElementById("announcement-banner");
    if (!banner) return;

    if (!item || item.sticky === false) {
        banner.classList.remove("visible");
        return;
    }

    const severity: ToastKind =
        item.severity === "success" ||
        item.severity === "warning" ||
        item.severity === "error"
            ? item.severity
            : "info";

    banner.dataset.severity = severity;
    banner.style.setProperty("--announce-color", severityColor(severity));

    const iconEl = document.getElementById("announcement-banner-icon");
    const titleEl = document.getElementById("announcement-banner-title");
    const msgEl = document.getElementById("announcement-banner-message");
    const actionBtn = document.getElementById(
        "announcement-banner-action",
    ) as HTMLButtonElement | null;
    const dismissBtn = document.getElementById(
        "announcement-banner-dismiss",
    ) as HTMLButtonElement | null;

    if (iconEl) iconEl.innerHTML = severityIcon(severity);

    const titleText =
        resolveLocalized(item.title) || t("announcement.badge", "Announcement");
    const messageText = resolveLocalized(item.message);

    if (titleEl) {
        titleEl.textContent = titleText;
        titleEl.title = titleText;
    }
    if (msgEl) {
        msgEl.textContent = messageText;
        msgEl.title = messageText;
    }

    if (actionBtn) {
        const label = resolveLocalized(item.action?.label);
        if (item.action && label) {
            actionBtn.style.display = "inline-flex";
            actionBtn.textContent = label;
            actionBtn.onclick = () => handleAnnouncementAction(item.action!);
        } else {
            actionBtn.style.display = "none";
            actionBtn.onclick = null;
        }
    }

    if (dismissBtn) {
        const canDismiss = item.dismissible !== false;
        dismissBtn.hidden = !canDismiss;
        dismissBtn.style.display = canDismiss ? "inline-flex" : "none";
        dismissBtn.onclick = canDismiss
            ? () => {
                  addDismissedId(item.id, Boolean(item.show_once));
                  removeNotificationByDedupeKey(`announcement:${item.id}`);
                  banner.classList.remove("visible");
              }
            : null;
    }

    banner.classList.add("visible");
}

function applyAnnouncements(items: AnnouncementItem[]) {
    const dismissed = getDismissedIds();
    const active = items.filter((item) =>
        isAnnouncementEligible(item, dismissed),
    );
    const primary = active[0] || null;

    for (const item of active) {
        recordNotification({
            kind: item.severity || "info",
            title:
                resolveLocalized(item.title) ||
                t("announcement.badge", "Announcement"),
            message: resolveLocalized(item.message),
            source: "announcement",
            dedupeKey: `announcement:${item.id}`,
            actionLabel: resolveLocalized(item.action?.label) || undefined,
            actionUrl: item.action?.url,
        });
    }

    renderAnnouncementBanner(primary);
}

export async function initAnnouncements(force = false) {
    const cache = loadCache();
    const now = Date.now();

    if (
        !force &&
        cache.items &&
        typeof cache.checkedAt === "number" &&
        now - cache.checkedAt < CHECK_TTL_MS
    ) {
        applyAnnouncements(cache.items);
        return;
    }

    if (cache.items) {
        applyAnnouncements(cache.items);
    }

    try {
        const headers: Record<string, string> = {};
        if (cache.etag) {
            headers["If-None-Match"] = cache.etag;
        }
        const response = await fetch(ANNOUNCEMENT_URL, { headers });
        if (response.status === 304) {
            saveCache({
                ...cache,
                checkedAt: now,
            });
            return;
        }
        if (!response.ok) {
            if (import.meta.env.DEV && !cache.items) {
                applyAnnouncements([]);
            }
            return;
        }

        const payload = await response.json();
        const items = normalizeFeedPayload(payload);
        const etag = response.headers.get("etag") || undefined;
        saveCache({
            etag,
            checkedAt: now,
            items,
        });
        applyAnnouncements(items);
    } catch {}
}
