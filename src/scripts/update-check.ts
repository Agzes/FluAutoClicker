import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openDrawer } from "./drawer";
import { emitSettingsChanged, persistCurrentSettings } from "./settings-persistence";
import { t, getLanguage } from "./i18n";

type UpdateChannel = "latest" | "nightly";

const LATEST_FEED_URL =
    normalizeVersion(__APP_VERSION__).includes("-")
        ? "https://raw.githubusercontent.com/Agzes/FluAutoClicker/next/docs/updates/latest-beta.json"
        : "https://raw.githubusercontent.com/Agzes/FluAutoClicker/next/docs/updates/latest.json";

const UPDATE_FEED_URLS: Record<UpdateChannel, string> = {
    latest: LATEST_FEED_URL,
    nightly: "https://api.github.com/repos/Agzes/FluAutoClicker/releases/tags/nightly",
};
const GITHUB_PROJECT_URL = "https://github.com/Agzes/FluAutoClicker";
const GITHUB_RELEASES_URL = `${GITHUB_PROJECT_URL}/releases`;
const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const UPDATE_SNOOZE_MS = 12 * 60 * 60 * 1000;
const MIN_AUTO_RETRY_DELAY_MS = 30 * 1000;
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 15 * 60 * 1000;
const LAST_CHECK_STORAGE_KEY = "flu-update-last-checked-at";
const UPDATE_CHANNEL_STORAGE_KEY = "flu-update-channel";
const UPDATE_AUTO_CHECK_STORAGE_KEY = "flu-update-auto-check";
const FEED_CACHE_STORAGE_KEY = "flu-update-feed-cache-v2";
const FRONTEND_STATE_STORAGE_KEY = "flu-frontend-state";
const UPDATE_SNOOZE_STORAGE_KEY = "update_snoozed_until_by_version";
const BUILD_VERSION = __APP_VERSION__;
const BUILD_SHA = __BUILD_SHA__;
const BUILD_TIME = __BUILD_TIME__;

type UpdateManifest = {
    version: string;
    sha?: string;
    notes?: string;
    pub_date?: string;
    github_url?: string;
};

type CachedFeedEntry = {
    etag?: string;
    manifest?: UpdateManifest;
    rateLimitedUntil?: number;
};

class RateLimitError extends Error {
    retryAfterMs: number;

    constructor(retryAfterMs: number) {
        super(`Rate limited until ${new Date(Date.now() + retryAfterMs).toISOString()}`);
        this.name = "RateLimitError";
        this.retryAfterMs = retryAfterMs;
    }
}

type UpdateStatus = "idle" | "checking" | "available" | "up-to-date" | "error";

let currentVersion = "0.0.0";
let lastManifest: UpdateManifest | null = null;
let currentStatus: UpdateStatus = "idle";
let isChecking = false;
let activeCheckSerial = 0;
let autoCheckTimer: number | null = null;

type FrontendState = Record<string, unknown>;

function normalizeVersion(version: string): string {
    return version.trim().replace(/^v/i, "");
}

function parseVersion(version: string) {
    const [coreAndPre] = normalizeVersion(version).split("+");
    const [core, prerelease = ""] = coreAndPre.split("-", 2);

    return {
        core: core.split(".").map((part) => {
            const parsed = Number.parseInt(part, 10);
            return Number.isFinite(parsed) ? parsed : 0;
        }),
        prerelease,
    };
}

function comparePrerelease(left: string, right: string): number {
    if (!left && !right) return 0;
    if (!left) return 1;
    if (!right) return -1;

    const leftParts = left.split(".");
    const rightParts = right.split(".");
    const maxLength = Math.max(leftParts.length, rightParts.length);

    for (let index = 0; index < maxLength; index += 1) {
        const leftPart = leftParts[index];
        const rightPart = rightParts[index];

        if (leftPart === rightPart) continue;
        if (leftPart === undefined) return -1;
        if (rightPart === undefined) return 1;

        const leftNumber = Number.parseInt(leftPart, 10);
        const rightNumber = Number.parseInt(rightPart, 10);
        const leftIsNumber = String(leftNumber) === leftPart;
        const rightIsNumber = String(rightNumber) === rightPart;

        if (leftIsNumber && rightIsNumber) {
            return leftNumber === rightNumber
                ? 0
                : leftNumber > rightNumber
                  ? 1
                  : -1;
        }

        if (leftIsNumber) return -1;
        if (rightIsNumber) return 1;

        return leftPart.localeCompare(rightPart);
    }

    return 0;
}

function compareVersions(left: string, right: string): number {
    const parsedLeft = parseVersion(left);
    const parsedRight = parseVersion(right);
    const maxLength = Math.max(parsedLeft.core.length, parsedRight.core.length);

    for (let index = 0; index < maxLength; index += 1) {
        const leftPart = parsedLeft.core[index] ?? 0;
        const rightPart = parsedRight.core[index] ?? 0;

        if (leftPart === rightPart) continue;
        return leftPart > rightPart ? 1 : -1;
    }

    return comparePrerelease(parsedLeft.prerelease, parsedRight.prerelease);
}

function releaseUrl(manifest?: UpdateManifest | null): string {
    const remoteUrl = manifest?.github_url?.trim();
    return remoteUrl && remoteUrl.length > 0 ? remoteUrl : GITHUB_RELEASES_URL;
}

function setVersionTag() {
    const versionTag = document.getElementById("app-version-tag");
    if (versionTag) {
        versionTag.textContent = `v${currentVersion}`;
    }

    const currentVersionLabel = document.getElementById(
        "updates-current-version",
    );
    if (currentVersionLabel) {
        const channel = getSelectedChannel();
        currentVersionLabel.textContent =
            channel === "nightly" && BUILD_SHA
                ? `v${currentVersion} (${BUILD_SHA})`
                : `v${currentVersion}`;
    }
}

async function resolveCurrentVersion(): Promise<string> {
    try {
        return normalizeVersion(await getVersion());
    } catch (error) {
        console.warn(
            "Failed to read Tauri app version, using build version",
            error,
        );
        return normalizeVersion(BUILD_VERSION);
    }
}

function getSelectedChannel(): UpdateChannel {
    const activeBtn = document.querySelector<HTMLElement>(
        "#updates-channel-toggle .multi-btn.active",
    );
    const fromDom = activeBtn?.dataset.value?.trim().toLowerCase();
    if (fromDom === "nightly") {
        return "nightly";
    }
    if (fromDom === "latest") {
        return "latest";
    }

    const stored = localStorage
        .getItem(UPDATE_CHANNEL_STORAGE_KEY)
        ?.trim()
        .toLowerCase();
    return stored === "nightly" ? "nightly" : "latest";
}

function setChannelPill() {
    const channel = getSelectedChannel();
    setVersionTag();
    const channelLabel = document.getElementById("updates-current-channel");
    if (channelLabel) {
        channelLabel.textContent =
            channel === "nightly"
                ? t("updates.channel_desc_nightly", "Channel: Nightly. Feed: GitHub nightly release.")
                : t("updates.channel_desc", "Channel: Latest. Feed: GitHub raw manifest.");
    }

    const feedBadge = document.getElementById("updates-feed-badge");
    if (feedBadge) {
        feedBadge.textContent =
            channel === "nightly"
                ? "nightly"
                : t("updates.feed_badge", "latest-beta.json");
    }
}

function formatPublishedDate(value?: string): string {
    if (!value) return t("updates.no_pub_date", "Published date is not provided by the manifest.");

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return t("updates.published_prefix", "Published: {date}", { date: value });
    }

    let formatted: string;
    try {
        formatted = new Intl.DateTimeFormat(getLanguage(), {
            dateStyle: "medium",
            timeStyle: "short",
        }).format(parsed);
    } catch {
        formatted = parsed.toLocaleString();
    }

    return t("updates.published_prefix", "Published: {date}", { date: formatted });
}

function appendInlineMarkdown(parent: HTMLElement, text: string) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)]+)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }

        const token = match[0];
        if (token.startsWith("**") && token.endsWith("**")) {
            const strong = document.createElement("strong");
            strong.textContent = token.slice(2, -2);
            parent.appendChild(strong);
        } else if (token.startsWith("`") && token.endsWith("`")) {
            const code = document.createElement("code");
            code.textContent = token.slice(1, -1);
            parent.appendChild(code);
        } else if (token.startsWith("[")) {
            const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
            if (linkMatch) {
                const anchor = document.createElement("a");
                anchor.textContent = linkMatch[1];
                anchor.href = linkMatch[2];
                anchor.rel = "noopener noreferrer";
                anchor.addEventListener("click", (event) => {
                    event.preventDefault();
                    void openUrl(linkMatch[2]);
                });
                parent.appendChild(anchor);
            } else {
                parent.appendChild(document.createTextNode(token));
            }
        } else if (/^https?:\/\//.test(token)) {
            const anchor = document.createElement("a");
            anchor.textContent = token;
            anchor.href = token;
            anchor.rel = "noopener noreferrer";
            anchor.addEventListener("click", (event) => {
                event.preventDefault();
                void openUrl(token);
            });
            parent.appendChild(anchor);
        }

        lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
}

function renderReleaseNotes(container: HTMLElement, markdown: string, footerText?: string) {
    container.textContent = "";
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    let list: HTMLUListElement | null = null;

    const flushList = () => {
        if (list) {
            container.appendChild(list);
            list = null;
        }
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            flushList();
            continue;
        }

        const bulletMatch = /^[-*]\s+(.+)$/.exec(line);
        if (bulletMatch) {
            if (!list) {
                list = document.createElement("ul");
                list.style.margin = "4px 0 4px 16px";
                list.style.padding = "0";
            }
            const li = document.createElement("li");
            appendInlineMarkdown(li, bulletMatch[1]);
            list.appendChild(li);
            continue;
        }

        flushList();
        const headingMatch = /^#{1,3}\s+(.+)$/.exec(line);
        if (headingMatch) {
            const heading = document.createElement("div");
            heading.style.fontWeight = "600";
            heading.style.marginTop = "4px";
            appendInlineMarkdown(heading, headingMatch[1]);
            container.appendChild(heading);
            continue;
        }

        const paragraph = document.createElement("div");
        appendInlineMarkdown(paragraph, line);
        container.appendChild(paragraph);
    }

    flushList();

    if (footerText) {
        const footer = document.createElement("div");
        footer.style.opacity = "0.8";
        footer.style.marginTop = "4px";
        footer.textContent = footerText;
        container.appendChild(footer);
    }
}

function updateLatestBuildDetails(manifest?: UpdateManifest | null) {
    const latestVersion = document.getElementById("updates-latest-version");
    const releaseNotes = document.getElementById("updates-release-notes");

    if (!latestVersion || !releaseNotes) return;

    if (!manifest) {
        latestVersion.textContent = t("updates.latest_not_loaded", "Latest published build is not loaded yet");
        releaseNotes.textContent = t("updates.run_check_hint", "Run a check to fetch version, date, and release notes from the manifest.");
        return;
    }

    const isNightly = /^nightly\b/i.test(manifest.version.trim());
    latestVersion.textContent = isNightly
        ? t("updates.latest_build_raw", "Latest published build: {version}", {
              version: manifest.version.trim(),
          })
        : t("updates.latest_build", "Latest published build: v{version}", {
              version: normalizeVersion(manifest.version),
          });
    const publishedText = formatPublishedDate(manifest.pub_date);
    if (manifest.notes?.trim()) {
        renderReleaseNotes(releaseNotes, manifest.notes.trim(), publishedText);
    } else {
        releaseNotes.textContent = publishedText;
    }
}

function renderHelpButtonStatus(status: UpdateStatus) {
    const dot = document.getElementById("help-updates-dot");
    const desc = document.getElementById("help-updates-desc");
    const versionTag = document.getElementById("app-version-tag");
    if (!dot) return;

    dot.className = "updates-status-dot";

    if (versionTag) {
        versionTag.classList.remove("status-available");
    }

    switch (status) {
        case "checking":
            dot.classList.add("checking");
            if (desc) desc.textContent = t("updates.status.checking", "Checking for updates...");
            break;
        case "available":
            dot.classList.add("available");
            if (desc)
                desc.textContent = t("updates.status.available", "New version available - click to view");
            if (versionTag) {
                versionTag.classList.add("has-update", "status-available");
            }
            break;
        case "up-to-date":
            dot.classList.add("up-to-date");
            if (desc) desc.textContent = t("updates.status.up_to_date", "You are on the latest version");
            if (versionTag) versionTag.classList.remove("has-update");
            break;
        case "error":
            dot.classList.add("error");
            if (desc) desc.textContent = t("updates.status.error", "Check failed - click to retry");
            if (versionTag) versionTag.classList.remove("has-update");
            break;
        default:
            if (desc)
                desc.textContent = t("updates.status.idle", "Check for new releases and update status");
            if (versionTag) versionTag.classList.remove("has-update");
            return;
    }
}

function renderStatus(
    status: UpdateStatus,
    title: string,
    description: string,
) {
    currentStatus = status;
    const panel = document.getElementById("update-status-panel");
    const titleElement = document.getElementById("updates-status-title");
    const descElement = document.getElementById("updates-status-desc");
    const iconElement = document.getElementById("updates-status-icon");
    const checkButton = document.getElementById(
        "update-check-btn",
    ) as HTMLButtonElement | null;
    const checkButtonLabel = document.getElementById("update-check-btn-label");

    panel?.setAttribute("data-update-status", status);

    if (titleElement) {
        titleElement.textContent = title;
    }

    if (descElement) {
        descElement.textContent = description;
    }

    if (iconElement) {
        iconElement.innerHTML =
            status === "available"
                ? "&#58437;"
                : status === "up-to-date"
                  ? "&#57894;"
                  : status === "error"
                    ? "&#58485;"
                    : status === "checking"
                      ? "&#58546;"
                      : "&#58437;";
    }

    if (checkButton) {
        checkButton.disabled = status === "checking";
    }

    if (checkButtonLabel) {
        checkButtonLabel.textContent =
            status === "checking" ? t("updates.checking_btn", "CHECKING") : t("updates.check_btn", "CHECK");
    }

    renderHelpButtonStatus(status);
}

function readLastCheckAt(): number {
    const raw = localStorage.getItem(LAST_CHECK_STORAGE_KEY);
    const parsed = Number.parseInt(raw || "", 10);
    return Number.isFinite(parsed) ? parsed : 0;
}

function writeLastCheckAt(timestamp: number) {
    localStorage.setItem(LAST_CHECK_STORAGE_KEY, String(timestamp));
    emitSettingsChanged();
}

function asRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {};
    }
    return value as Record<string, unknown>;
}

function readFrontendState(): FrontendState {
    try {
        return asRecord(
            JSON.parse(
                localStorage.getItem(FRONTEND_STATE_STORAGE_KEY) || "{}",
            ),
        );
    } catch {
        return {};
    }
}

function writeFrontendState(state: FrontendState) {
    localStorage.setItem(FRONTEND_STATE_STORAGE_KEY, JSON.stringify(state));
    emitSettingsChanged();
}

function readUpdateSnoozes(): Record<string, number> {
    const rawSnoozes = asRecord(readFrontendState()[UPDATE_SNOOZE_STORAGE_KEY]);
    const snoozes: Record<string, number> = {};

    Object.entries(rawSnoozes).forEach(([version, value]) => {
        const timestamp =
            typeof value === "number"
                ? value
                : Number.parseInt(String(value), 10);
        if (Number.isFinite(timestamp)) {
            snoozes[version] = timestamp;
        }
    });

    return snoozes;
}

function isUpdateSnoozed(version: string) {
    const snoozedUntil = readUpdateSnoozes()[version] || 0;
    return snoozedUntil > Date.now();
}

function snoozeUpdateNotification(version: string) {
    const state = readFrontendState();
    const snoozes = readUpdateSnoozes();
    snoozes[version] = Date.now() + UPDATE_SNOOZE_MS;
    state[UPDATE_SNOOZE_STORAGE_KEY] = snoozes;
    writeFrontendState(state);
}

function shouldAutoCheck(): boolean {
    const lastCheckAt = readLastCheckAt();
    if (lastCheckAt <= 0) return true;
    return Date.now() - lastCheckAt >= AUTO_CHECK_INTERVAL_MS;
}

function nextAutoCheckDelay(): number {
    const lastCheckAt = readLastCheckAt();
    if (lastCheckAt <= 0) return AUTO_CHECK_INTERVAL_MS;
    return Math.max(
        MIN_AUTO_RETRY_DELAY_MS,
        AUTO_CHECK_INTERVAL_MS - (Date.now() - lastCheckAt),
    );
}

async function openGitHubReleases() {
    await openUrl(releaseUrl(lastManifest));
}

function showModal(modal: HTMLElement | null) {
    if (!modal) return;

    modal.style.display = "flex";
    document.getElementById("content")?.classList.add("blurred");
    requestAnimationFrame(() => {
        modal.classList.add("active");
    });
}

function hideModal(modal: HTMLElement | null) {
    if (!modal) return;

    modal.classList.remove("active");
    window.setTimeout(() => {
        modal.style.display = "none";
        document.getElementById("content")?.classList.remove("blurred");
    }, 220);
}

function updateModalText(manifest: UpdateManifest) {
    const version = normalizeVersion(manifest.version);
    const versionLabel = document.getElementById("update-modal-version");
    const notesLabel = document.getElementById("update-modal-notes");
    const currentLabel = document.getElementById("update-modal-current");
    const publishedLabel = document.getElementById("update-modal-published");

    if (versionLabel) {
        versionLabel.textContent = `v${version}`;
    }

    if (notesLabel) {
        const notes = manifest.notes?.trim();
        if (notes) {
            renderReleaseNotes(notesLabel, notes);
        } else {
            notesLabel.textContent = t("updates.modal.default_notes", "A newer FluAutoClicker build is available.");
        }
    }

    if (currentLabel) {
        currentLabel.textContent = t("updates.modal.version_comparison", "v{current} -> v{next}", { current: currentVersion, next: version });
    }

    if (publishedLabel) {
        publishedLabel.textContent = formatPublishedDate(manifest.pub_date);
    }
}

function showUpdateAvailableNotification(
    manifest: UpdateManifest,
    force = false,
) {
    const version = normalizeVersion(manifest.version);
    if (!force && isUpdateSnoozed(version)) return;

    updateModalText(manifest);
    showModal(document.getElementById("update-available-modal"));
}

function readFeedCache(): Partial<Record<UpdateChannel, CachedFeedEntry>> {
    try {
        const raw = localStorage.getItem(FEED_CACHE_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return typeof parsed === "object" && parsed ? parsed : {};
    } catch {
        return {};
    }
}

function writeFeedCache(channel: UpdateChannel, entry: CachedFeedEntry) {
    try {
        const cache = readFeedCache();
        cache[channel] = entry;
        localStorage.setItem(FEED_CACHE_STORAGE_KEY, JSON.stringify(cache));
    } catch {}
}

function parseRateLimitDelayMs(response: Response): number {
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter) {
        const seconds = Number.parseInt(retryAfter, 10);
        if (Number.isFinite(seconds) && seconds > 0) {
            return seconds * 1000;
        }
    }

    const resetEpoch = response.headers.get("x-ratelimit-reset");
    if (resetEpoch) {
        const resetSec = Number.parseInt(resetEpoch, 10);
        if (Number.isFinite(resetSec)) {
            const diff = resetSec * 1000 - Date.now();
            if (diff > 0) return diff;
        }
    }

    return DEFAULT_RATE_LIMIT_BACKOFF_MS;
}

function parseNightlyReleaseManifest(payload: Record<string, unknown>): UpdateManifest {
    const publishedAt = typeof payload.published_at === "string" ? payload.published_at : undefined;
    const tagName = typeof payload.tag_name === "string" ? payload.tag_name : "nightly";
    const name = typeof payload.name === "string" ? payload.name : tagName;
    const body = typeof payload.body === "string" ? payload.body : "";
    const shaFromBody = /@\s*([0-9a-f]{7,40})/i.exec(body)?.[1];
    const targetCommitish =
        typeof payload.target_commitish === "string" &&
        /^[0-9a-f]{7,40}$/i.test(payload.target_commitish.trim())
            ? payload.target_commitish.trim()
            : undefined;
    const remoteSha = (shaFromBody || targetCommitish || "").slice(0, 7) || undefined;
    const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(name) || /(\d{4}-\d{2}-\d{2})/.exec(publishedAt || "");
    const version = remoteSha
        ? `nightly (${remoteSha}${dateMatch ? ` • ${dateMatch[1]}` : ""})`
        : dateMatch
          ? `nightly (${dateMatch[1]})`
          : "nightly";

    return {
        version,
        sha: remoteSha,
        notes: body || undefined,
        pub_date: publishedAt,
        github_url: typeof payload.html_url === "string" ? payload.html_url : GITHUB_RELEASES_URL,
    };
}

function isNightlyUpdateAvailable(manifest: UpdateManifest): boolean {
    const remoteSha = manifest.sha?.trim().toLowerCase();
    const localSha = BUILD_SHA.trim().toLowerCase();
    if (
        remoteSha &&
        localSha &&
        (remoteSha.startsWith(localSha) || localSha.startsWith(remoteSha))
    ) {
        return false;
    }

    const remoteMs = manifest.pub_date ? Date.parse(manifest.pub_date) : Number.NaN;
    const localMs = BUILD_TIME ? Date.parse(BUILD_TIME) : Number.NaN;
    if (Number.isFinite(remoteMs) && Number.isFinite(localMs)) {
        return remoteMs > localMs + 5 * 60 * 1000;
    }

    return Boolean(remoteSha && localSha && remoteSha !== localSha);
}

async function fetchManifest(channel: UpdateChannel): Promise<UpdateManifest> {
    const cache = readFeedCache();
    const cached = cache[channel];
    if (cached?.rateLimitedUntil && Date.now() < cached.rateLimitedUntil) {
        throw new RateLimitError(cached.rateLimitedUntil - Date.now());
    }

    const headers: Record<string, string> = {};
    if (cached?.etag && cached.manifest) {
        headers["If-None-Match"] = cached.etag;
    }

    const response = await fetch(UPDATE_FEED_URLS[channel], {
        cache: "no-store",
        headers,
    });

    if (response.status === 304 && cached?.manifest) {
        return cached.manifest;
    }

    if (response.status === 403 || response.status === 429) {
        const delayMs = parseRateLimitDelayMs(response);
        writeFeedCache(channel, {
            ...cached,
            rateLimitedUntil: Date.now() + delayMs,
        });
        throw new RateLimitError(delayMs);
    }

    if (!response.ok) {
        throw new Error(`Unexpected status ${response.status}`);
    }

    const rawJson = (await response.json()) as Record<string, unknown>;
    const manifest =
        channel === "nightly"
            ? parseNightlyReleaseManifest(rawJson)
            : (rawJson as unknown as UpdateManifest);

    if (!manifest.version || !manifest.version.trim()) {
        throw new Error("Manifest does not contain a version.");
    }

    const etag = response.headers.get("etag") ?? undefined;
    writeFeedCache(channel, {
        etag,
        manifest,
        rateLimitedUntil: undefined,
    });

    return manifest;
}

async function checkForUpdates(manual = false) {
    if (isChecking && !manual) return;
    const serial = ++activeCheckSerial;
    isChecking = true;
    const channel = getSelectedChannel();
    let checkSucceeded = false;
    let finalStatus: UpdateStatus = "checking";
    let finalTitle = t("updates.checking_manifest", "Checking manifest...");
    let finalDescription = t("updates.checking_manifest_desc", "Fetching the hosted static JSON file and comparing versions.");
    renderStatus(finalStatus, finalTitle, finalDescription);

    try {
        const manifest = await fetchManifest(channel);
        if (serial !== activeCheckSerial) return;
        checkSucceeded = true;
        lastManifest = manifest;
        updateLatestBuildDetails(manifest);

        const hasUpdate =
            channel === "nightly"
                ? isNightlyUpdateAvailable(manifest)
                : compareVersions(currentVersion, manifest.version) < 0;

        if (hasUpdate) {
            finalStatus = "available";
            finalTitle =
                channel === "nightly"
                    ? t("updates.nightly_available_title", "New nightly build ({sha}) is available", {
                          sha: manifest.sha || "nightly",
                      })
                    : t("updates.available_title", "Update v{version} is available", {
                          version: normalizeVersion(manifest.version),
                      });
            finalDescription =
                channel === "nightly"
                    ? t("updates.nightly_available_desc", "Installed build ({local}) is behind nightly ({remote}). Open GitHub to download.", {
                          local: BUILD_SHA || currentVersion,
                          remote: manifest.sha || "nightly",
                      })
                    : t("updates.available_desc", "A newer build was found in the hosted manifest. Use the GitHub button to open the release page.");
            renderStatus(finalStatus, finalTitle, finalDescription);

            showUpdateAvailableNotification(manifest, manual);

            return;
        }

        finalStatus = "up-to-date";
        finalTitle = t("updates.up_to_date_title", "You are up to date");
        finalDescription =
            channel === "nightly"
                ? t("updates.nightly_up_to_date_desc", "Installed build ({local}) is up to date with nightly ({remote}).", {
                      local: BUILD_SHA || currentVersion,
                      remote: manifest.sha || "nightly",
                  })
                : t("updates.up_to_date_desc", "Installed version v{version} matches the newest build from the manifest.", {
                      version: currentVersion,
                  });
        renderStatus(finalStatus, finalTitle, finalDescription);
    } catch (error) {
        if (serial !== activeCheckSerial) return;
        console.warn("Failed to check update manifest", error);
        finalStatus = "error";
        if (error instanceof RateLimitError) {
            const minutes = Math.max(1, Math.ceil(error.retryAfterMs / 60000));
            finalTitle = t("updates.rate_limited_title", "Rate limit reached");
            finalDescription = t(
                "updates.rate_limited_desc",
                "GitHub rate-limited update checks. Try again in ~{minutes} min.",
                { minutes: String(minutes) },
            );
        } else {
            finalTitle = t("updates.error_title", "Manifest is unavailable");
            finalDescription = t("updates.error_desc", "The version file could not be loaded right now. You can still open GitHub Releases manually.");
        }
        renderStatus(finalStatus, finalTitle, finalDescription);
        updateLatestBuildDetails(lastManifest);
    } finally {
        if (serial === activeCheckSerial) {
            isChecking = false;
            if (checkSucceeded) {
                writeLastCheckAt(Date.now());
            }
            renderStatus(finalStatus, finalTitle, finalDescription);
        }
    }
}

function scheduleNextAutoCheck() {
    if (autoCheckTimer !== null) {
        window.clearTimeout(autoCheckTimer);
    }

    autoCheckTimer = window.setTimeout(() => {
        void checkForUpdates(false).finally(scheduleNextAutoCheck);
    }, nextAutoCheckDelay());
}

function bindActions() {
    const checkButton = document.getElementById("update-check-btn");
    const openGithubButton = document.getElementById("update-open-github-btn");
    const helpUpdatesLink = document.getElementById("help-updates-link");
    const updateModal = document.getElementById("update-available-modal");
    const updateModalOpenButton = document.getElementById(
        "update-modal-open-btn",
    );
    const updateModalLaterButton = document.getElementById(
        "update-modal-later-btn",
    );

    checkButton?.addEventListener("click", () => {
        void checkForUpdates(true);
    });

    const channelRow = document.getElementById("updates-channel-toggle");
    const channelButtons = document.querySelectorAll<HTMLElement>(
        "#updates-channel-toggle .multi-btn",
    );
    channelButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const nextChannel = button.dataset.value?.trim().toLowerCase();
            if (nextChannel !== "latest" && nextChannel !== "nightly") {
                return;
            }
            channelButtons.forEach((entry) => entry.classList.remove("active"));
            button.classList.add("active");
            const indicator =
                channelRow?.querySelector<HTMLElement>(".slide-indicator");
            if (indicator && button.offsetWidth > 0) {
                indicator.style.width = `${button.offsetWidth}px`;
                indicator.style.left = `${button.offsetLeft}px`;
            }
            localStorage.setItem(UPDATE_CHANNEL_STORAGE_KEY, nextChannel);
            setChannelPill();
            const cachedForChannel = readFeedCache()[nextChannel]?.manifest ?? null;
            lastManifest = cachedForChannel;
            updateLatestBuildDetails(cachedForChannel);
            void persistCurrentSettings();
            void checkForUpdates(true);
        });
    });

    window.addEventListener("flu-update-channel-changed", () => {
        setChannelPill();
    });

    const activateUpdates = () => {
        openDrawer("section-updates", "Help & Resources > Updates", "&#xe47b;");
        if (currentStatus === "idle" || currentStatus === "error") {
            void checkForUpdates(true);
        }
    };

    const bindUpdatesActivation = (element: HTMLElement | null) => {
        if (!element) return;
        element.addEventListener("click", activateUpdates);
        element.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            activateUpdates();
        });
    };

    bindUpdatesActivation(helpUpdatesLink);

    const versionTag = document.getElementById("app-version-tag");
    bindUpdatesActivation(versionTag);

    openGithubButton?.addEventListener("click", () => {
        void openGitHubReleases();
    });

    updateModalOpenButton?.addEventListener("click", () => {
        hideModal(updateModal);
        void openGitHubReleases();
    });

    updateModalLaterButton?.addEventListener("click", () => {
        if (lastManifest) {
            snoozeUpdateNotification(normalizeVersion(lastManifest.version));
        }
        hideModal(updateModal);
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && shouldAutoCheck()) {
            void checkForUpdates(false).finally(scheduleNextAutoCheck);
        }
    });
}

export async function initUpdateChecks() {
    currentVersion = normalizeVersion(BUILD_VERSION);
    setVersionTag();

    currentVersion = await resolveCurrentVersion();
    setVersionTag();
    setChannelPill();
    bindActions();
    updateLatestBuildDetails(null);
    renderStatus(
        "idle",
        t("updates.idle_title", "Version checks are ready"),
        t("updates.idle_desc", "Checks compare your installed version with the hosted static release manifest."),
    );

    const autoCheckToggle = document.getElementById("updates-auto-check-toggle");
    const autoCheckOnStartup = autoCheckToggle
        ? autoCheckToggle.classList.contains("active")
        : localStorage.getItem(UPDATE_AUTO_CHECK_STORAGE_KEY) !== "false";

    if (autoCheckOnStartup) {
        void checkForUpdates(false).finally(scheduleNextAutoCheck);
    } else {
        scheduleNextAutoCheck();
    }
}
