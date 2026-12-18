import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { markAllNotificationsRead, notify } from "./notifications";
import { initJigglerPreview } from "./jiggler-preview";
import { ensureUinputPermissionsForFeature } from "./uinput-permissions";
import { createSlideIndicator, updateIndicator, updateSliderFill } from "./utils";
import { t } from "./i18n";
import { persistCurrentSettings } from "./settings-persistence";
import { LICENSE_CATEGORIES } from "../data/licenses";
import type { LicenseItem } from "../data/licenses";

const DRAWER_FOCUSABLE_SELECTOR = [
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "a[href]",
    '[tabindex]:not([tabindex="-1"])',
].join(",");

let drawerReturnFocus: HTMLElement | null = null;
let activeDrawerBackTarget: { sectionId: string; title: string; icon: string } | null = null;

const DRAWER_BACK_TARGETS: Record<string, { sectionId: string; title: string; icon: string }> = {
    "section-licenses": { sectionId: "section-help", title: "Help & Resources", icon: "&#xe47b;" },
    "section-updates": { sectionId: "section-help", title: "Help & Resources", icon: "&#xe47b;" },
};

const DRAWER_HEIGHT_KEY = "flu-drawer-height-pct";
const DRAWER_HEIGHT_DEFAULT = 75;

function isVisibleElement(element: HTMLElement) {
    return Boolean(
        element.offsetWidth ||
        element.offsetHeight ||
        element.getClientRects().length,
    );
}

function getDrawerFocusableElements(drawer: HTMLElement) {
    return Array.from(
        drawer.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE_SELECTOR),
    ).filter(
        (element) =>
            !element.hasAttribute("inert") && isVisibleElement(element),
    );
}

function setDrawerAccessibilityState(drawer: HTMLElement, isOpen: boolean) {
    drawer.toggleAttribute("inert", !isOpen);
    drawer.setAttribute("aria-hidden", isOpen ? "false" : "true");
    document.getElementById("content")?.toggleAttribute("inert", isOpen);
    document.querySelector("footer")?.toggleAttribute("inert", isOpen);
}

function rememberDrawerReturnFocus(drawer: HTMLElement) {
    const activeElement = document.activeElement;
    if (
        activeElement instanceof HTMLElement &&
        !drawer.contains(activeElement)
    ) {
        drawerReturnFocus = activeElement;
    }
}

function restoreDrawerReturnFocus(drawer: HTMLElement) {
    const activeElement = document.activeElement;
    if (
        activeElement instanceof HTMLElement &&
        drawer.contains(activeElement)
    ) {
        activeElement.blur();
    }

    if (drawerReturnFocus?.isConnected) {
        drawerReturnFocus.focus({ preventScroll: true });
    }
    drawerReturnFocus = null;
}

const DRAWER_TITLE_KEYS: Record<string, string> = {
    Settings: "drawer.settings",
    Hotkeys: "drawer.hotkeys",
    "Profiles System": "drawer.profiles",
    "Help & Resources": "drawer.help",
    "Mouse Jiggler": "jiggler.section_title",
    "Add Macro Action": "macro.add_action",
    "Edit Macro Action": "macro.edit_action",
    "Batch Edit": "macro.batch.title",
    "Recording Filters": "macro.recording_filters",
    General: "settings.group.general",
    Utils: "settings.group.utils",
    "Theme & Appearance": "settings.group.theme",
    Updates: "settings.group.updates",
    Notifications: "notifications.title",
    Licenses: "drawer.licenses",
};

export function openDrawer(sectionId: string, title: string, icon?: string) {
    const drawer = document.getElementById("drawer-shell");
    const drawerOverlay = document.getElementById("drawer-overlay");
    const drawerSection = document.getElementById("drawer-title-section");
    const drawerGroup = document.getElementById("drawer-title-group");
    const drawerTitleIcon = document.getElementById("drawer-title-icon");
    const drawerBackBtn = document.getElementById("drawer-back-btn");
    const drawerHeaderLeft = drawerTitleIcon?.parentElement ?? null;
    const drawerSections = document.querySelectorAll(".drawer-section");

    if (!drawer || !drawerOverlay || !drawerSection) return;

    rememberDrawerReturnFocus(drawer);
    setDrawerAccessibilityState(drawer, true);

    const titleParts = title.split(" > ");
    const translatedParts = titleParts.map((part) =>
        t(DRAWER_TITLE_KEYS[part] || "", part),
    );
    drawerSection.textContent = translatedParts[0];
    drawerSection.removeAttribute("data-i18n");
    if (translatedParts.length > 1 && drawerGroup) {
        drawerGroup.innerHTML = `<span style="color: var(--text-dim);"> ></span> ${translatedParts.slice(1).join(" > ")}`;
    } else if (drawerGroup) {
        drawerGroup.textContent = "";
    }
    const backTarget = DRAWER_BACK_TARGETS[sectionId] ?? null;
    activeDrawerBackTarget = backTarget;
    if (backTarget) {
        if (drawerTitleIcon) drawerTitleIcon.style.display = "none";
        if (drawerBackBtn) drawerBackBtn.style.display = "flex";
        drawerHeaderLeft?.classList.add("has-back");
    } else {
        if (drawerBackBtn) drawerBackBtn.style.display = "none";
        drawerHeaderLeft?.classList.remove("has-back");
        if (drawerTitleIcon) {
            drawerTitleIcon.innerHTML = icon || "";
            drawerTitleIcon.style.display = icon ? "flex" : "none";
        }
    }

    drawerSections.forEach((s) => s.classList.remove("active"));
    const target = document.getElementById(sectionId);
    if (target) target.classList.add("active");

    drawer.classList.add("active");
    drawerOverlay.classList.add("active");
    document.getElementById("content")?.classList.add("blurred");

    setTimeout(() => {
        refreshDrawerUi(target);
        const focusable = getDrawerFocusableElements(drawer);
        focusable[0]?.focus({ preventScroll: true });
    }, 50);
}

export function closeDrawer() {
    const drawer = document.getElementById("drawer-shell");
    const drawerOverlay = document.getElementById("drawer-overlay");
    drawer?.classList.remove("active");
    drawerOverlay?.classList.remove("active");
    if (drawer) {
        restoreDrawerReturnFocus(drawer);
        setDrawerAccessibilityState(drawer, false);
    }
    setTimeout(() => {
        document.getElementById("content")?.classList.remove("blurred");
    }, 300);

    try {
        if (sessionStorage.getItem("flu-language-pending-reload") === "1") {
            sessionStorage.removeItem("flu-language-pending-reload");
            void persistCurrentSettings().finally(() => {
                window.location.reload();
            });
        }
    } catch {}
}

function refreshDrawerUi(section?: HTMLElement | null) {
    const rows = document.querySelectorAll(".toggle-row, .multi-button-row");
    rows.forEach((row) => {
        const activeBtn = row.querySelector(".toggle-option.active, .multi-btn.active") as HTMLElement | null;
        if (activeBtn) {
            createSlideIndicator(row, activeBtn, true);
        }
    });

    section?.querySelectorAll(".interval-slider").forEach((slider) => {
        updateSliderFill(slider as HTMLInputElement);
    });
}

function bindHelpLink(elementId: string, url: string, label: string) {
    const element = document.getElementById(elementId);
    if (!element) return;

    const openResource = async () => {
        try {
            await openUrl(url);
        } catch (error) {
            console.error(`Failed to open ${label}`, error);
            notify(`Could not open ${label}.`, "error", 2600);
        }
    };

    element.addEventListener("click", () => {
        void openResource();
    });

    element.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        void openResource();
    });
}

function handleLicenseLinkClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest(".license-item-link");
    if (!target) return;
    const url = target.getAttribute("data-url");
    if (!url) return;
    e.preventDefault();
    openUrl(url).catch((err) => {
        console.error("Failed to open link", err);
        notify("Could not open link.", "error", 2600);
    });
}

function renderLicenseItem(item: LicenseItem): string {
    const parts: string[] = ['<div class="license-item">'];
    if (item.name) {
        const flagHtml = item.flagSvg
            ? `<span class="license-flag">${item.flagSvg}</span> `
            : "";
        parts.push(
            `<div class="license-item-header"><div class="license-item-name-row"><span class="license-item-name">${flagHtml}${item.name}</span>`,
        );
        if (item.license) {
            parts.push(
                `<span class="license-item-type">${item.license}</span>`,
            );
        }
        parts.push("</div>");
        if (item.author) {
            parts.push(
                `<span class="license-item-by">by ${item.author}</span>`,
            );
        }
        parts.push("</div>");
    }
    if (item.description) {
        parts.push(`<div class="license-item-text">${item.description}</div>`);
    }
    const links: string[] = [];
    if (item.licenseLink && item.licenseLinkAlt) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.licenseLink}">MIT</button>`,
        );
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.licenseLinkAlt}">Apache-2.0</button>`,
        );
        if (item.licenseLinkThird) {
            links.push(
                `<button type="button" class="license-item-link" data-url="${item.licenseLinkThird}">zlib</button>`,
            );
        }
    } else if (item.licenseLink) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.licenseLink}">${t("licenses.btn_license", "License")}</button>`,
        );
    }
    if (item.link) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.link}">${t("licenses.btn_project", "Project")}</button>`,
        );
    }
    if (item.linkAlt) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.linkAlt}">${t("licenses.btn_mirror", "Mirror")}</button>`,
        );
    }
    if (item.linkArchived) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.linkArchived}">${t("licenses.btn_legacy", "Legacy")}</button>`,
        );
    }
    if (item.packageLink) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.packageLink}">${t("licenses.btn_package", "Package")}</button>`,
        );
    }
    if (item.siteLink) {
        links.push(
            `<button type="button" class="license-item-link" data-url="${item.siteLink}">${t("licenses.btn_site", "Site")}</button>`,
        );
    }
    if (links.length > 0) {
        parts.push(`<div class="license-item-links">${links.join("")}</div>`);
    }
    parts.push("</div>");
    return parts.join("");
}

function renderLicenses(): void {
    const container = document.getElementById("licenses-container");
    if (!container) return;
    container.innerHTML = LICENSE_CATEGORIES.map((cat) => {
        const group: string[] = [];
        if (cat.titleKey) {
            group.push(`<h3 class="license-category">${t(cat.titleKey)}</h3>`);
        } else if (cat.titleText) {
            group.push(`<h3 class="license-category">${cat.titleText}</h3>`);
        }
        cat.items.forEach((item) => group.push(renderLicenseItem(item)));
        return group.join("");
    }).join("");
    container.addEventListener("click", handleLicenseLinkClick);
}

export function initDrawer() {
    const drawerOverlay = document.getElementById("drawer-overlay");
    const drawer = document.getElementById("drawer-shell");
    const drawerClose = document.getElementById("drawer-close-btn");

    if (drawer) {
        setDrawerAccessibilityState(
            drawer,
            drawer.classList.contains("active"),
        );

        drawer.addEventListener("keydown", (event) => {
            if (!drawer.classList.contains("active")) return;

            if (event.key === "Escape") {
                if (
                    document.querySelector(".listening") ||
                    document.querySelector(".kb-record-btn.running")
                ) {
                    return;
                }
                event.preventDefault();
                closeDrawer();
                return;
            }

            if (event.key !== "Tab") return;

            const focusableElements = getDrawerFocusableElements(drawer);
            if (focusableElements.length === 0) {
                event.preventDefault();
                return;
            }

            const firstElement = focusableElements[0];
            const lastElement = focusableElements[focusableElements.length - 1];
            const activeElement = document.activeElement;

            if (event.shiftKey && activeElement === firstElement) {
                event.preventDefault();
                lastElement.focus({ preventScroll: true });
            } else if (!event.shiftKey && activeElement === lastElement) {
                event.preventDefault();
                firstElement.focus({ preventScroll: true });
            }
        });
    }

    drawerClose?.addEventListener("click", closeDrawer);
    drawerOverlay?.addEventListener("click", closeDrawer);
    document.getElementById("drawer-back-btn")?.addEventListener("click", () => {
        if (!activeDrawerBackTarget) return;
        const { sectionId, title, icon } = activeDrawerBackTarget;
        openDrawer(sectionId, title, icon);
    });

    document
        .getElementById("settings-btn")
        ?.addEventListener("click", () =>
            openDrawer("section-settings", "Settings > General", "&#xe154;"),
        );
    document
        .getElementById("hotkeys-btn")
        ?.addEventListener("click", () =>
            openDrawer("section-hotkeys", "Hotkeys", "&#xe284;"),
        );
    document
        .getElementById("profiles-btn")
        ?.addEventListener("click", () =>
            openDrawer("section-profiles", "Profiles System", "&#xe36b;"),
        );
    document
        .getElementById("help-btn")
        ?.addEventListener("click", () =>
            openDrawer("section-help", "Help & Resources", "&#xe47b;"),
        );
    document
        .getElementById("notifications-btn")
        ?.addEventListener("click", () => {
            openDrawer("section-notifications", "Notifications", "&#57593;");
            markAllNotificationsRead();
        });
    bindHelpLink(
        "help-discord-link",
        "https://agzes.github.io/go/to/discord",
        "Discord",
    );
    bindHelpLink(
        "help-github-link",
        "https://github.com/Agzes/FluAutoClicker",
        "GitHub",
    );
    bindHelpLink(
        "help-donate-link",
        "https://agzes.github.io/donate",
        "Donate",
    );
    document
        .getElementById("help-licenses-link")
        ?.addEventListener("click", () =>
            openDrawer("section-licenses", "Licenses", "&#58696;"),
        );
    renderLicenses();
    initDrawerResize();
    initDrawerHoverTitle();

    return { openDrawer, closeDrawer };
}

export function initJiggler() {
    initJigglerPreview();

    const jigglerToggle = document.getElementById("jiggler-toggle");
    if (jigglerToggle) {
        jigglerToggle.addEventListener("click", async () => {
            if (!(await ensureUinputPermissionsForFeature())) {
                return;
            }

            const newState = (await invoke("toggle_jiggler")) as boolean;
            jigglerToggle.classList.toggle("active", newState);

            const mainBtn = document.getElementById("jiggler-btn");
            mainBtn?.classList.toggle("active", newState);
        });
    }

    void listen<{ active?: boolean }>("jiggler-status-changed", (event) => {
        const active = Boolean(event.payload?.active);
        document.getElementById("jiggler-toggle")?.classList.toggle("active", active);
        document.getElementById("jiggler-btn")?.classList.toggle("active", active);
    });

    const patternRow = document.getElementById("jiggler-pattern-row");
    if (patternRow) {
        const buttons = patternRow.querySelectorAll(".multi-btn");
        const ozoneHelp = document.getElementById("jiggler-ozone-help");
        const syncOzoneHelp = () => {
            const activePattern = (
                patternRow.querySelector(
                    ".multi-btn.active",
                ) as HTMLElement | null
            )?.dataset.pattern;
            ozoneHelp?.classList.toggle("visible", activePattern === "ozn");
        };
        const positionIndicator = (noTransition = false) => {
            const activeBtn = patternRow.querySelector(
                ".multi-btn.active",
            ) as HTMLElement | null;
            if (activeBtn) {
                createSlideIndicator(patternRow, activeBtn, noTransition);
            }
        };
        syncOzoneHelp();
        positionIndicator(true);
        buttons.forEach((btn) => {
            btn.addEventListener("click", async () => {
                buttons.forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                syncOzoneHelp();
                updateIndicator(patternRow, btn);

                const pattern = (btn as HTMLElement).dataset.pattern;
                if (pattern) {
                    await invoke("set_jiggler_pattern", { pattern });
                }
            });
        });
    }

    const intervalSlider = document.getElementById(
        "jiggler-slider",
    ) as HTMLInputElement | null;
    const intervalInput = document.getElementById(
        "jiggler-interval-input",
    ) as HTMLInputElement | null;
    const setIntervalValue = (
        value: number,
        updateInput: boolean,
        updateSlider: boolean,
    ) => {
        const clamped = Math.min(300000, Math.max(100, Math.round(value)));
        if (updateSlider && intervalSlider)
            intervalSlider.value = String(clamped);
        if (updateInput && intervalInput) intervalInput.value = String(clamped);
        invoke("set_jiggler_interval", { interval: clamped });
    };

    intervalSlider?.addEventListener("input", () => {
        updateSliderFill(intervalSlider);
        setIntervalValue(
            Number.parseInt(intervalSlider.value, 10) || 100,
            true,
            false,
        );
    });
    intervalInput?.addEventListener("change", () => {
        setIntervalValue(
            Number.parseInt(intervalInput.value, 10) || 100,
            false,
            true,
        );
    });

    const distanceSlider = document.getElementById(
        "jiggler-distance-slider",
    ) as HTMLInputElement | null;
    const distanceInput = document.getElementById(
        "jiggler-distance-input",
    ) as HTMLInputElement | null;
    const setDistanceValue = (
        value: number,
        updateInput: boolean,
        updateSlider: boolean,
    ) => {
        const clamped = Math.min(500, Math.max(5, Math.round(value)));
        if (updateSlider && distanceSlider)
            distanceSlider.value = String(clamped);
        if (updateInput && distanceInput) distanceInput.value = String(clamped);
        invoke("set_jiggler_distance", { distance: clamped });
        window.requestAnimationFrame(() =>
            window.dispatchEvent(new CustomEvent("flu:jiggler-preview")),
        );
    };

    distanceSlider?.addEventListener("input", () => {
        updateSliderFill(distanceSlider);
        setDistanceValue(
            Number.parseInt(distanceSlider.value, 10) || 5,
            true,
            false,
        );
    });
    distanceInput?.addEventListener("change", () => {
        setDistanceValue(
            Number.parseInt(distanceInput.value, 10) || 5,
            false,
            true,
        );
    });
}

function getDrawerHeightPct(): number {
    try {
        const v = localStorage.getItem(DRAWER_HEIGHT_KEY);
        if (v !== null) {
            const n = Number(v);
            if (!isNaN(n) && n >= 25 && n <= 90) return n;
        }
    } catch {}
    return DRAWER_HEIGHT_DEFAULT;
}

function saveDrawerHeightPct(pct: number) {
    try {
        localStorage.setItem(DRAWER_HEIGHT_KEY, String(pct));
    } catch {}
}

function applyDrawerHeightPct(pct: number) {
    const drawer = document.getElementById("drawer-shell");
    if (!drawer) return;
    const maxH = window.innerHeight * (pct / 100);
    const minH = window.innerHeight * 0.25;
    const clamped = Math.max(minH, maxH);
    drawer.style.height = `${clamped}px`;
}

function setDrawerHeight(heightPx: number) {
    const drawer = document.getElementById("drawer-shell");
    if (!drawer) return;
    const maxH = window.innerHeight * 0.9;
    const minH = window.innerHeight * 0.25;
    const clamped = Math.max(minH, Math.min(maxH, heightPx));
    drawer.style.height = `${clamped}px`;
}

export function initDrawerResize() {
    const handle = document.getElementById("drawer-drag-handle");
    const drawer = document.getElementById("drawer-shell");
    if (!handle || !drawer) return;

    applyDrawerHeightPct(getDrawerHeightPct());

    let isDragging = false;
    let startY = 0;
    let startHeight = 0;

    const onStart = (clientY: number) => {
        isDragging = true;
        startY = clientY;
        startHeight = drawer.offsetHeight;
        document.body.style.cursor = "ns-resize";
        document.body.style.userSelect = "none";
    };

    const onMove = (clientY: number) => {
        if (!isDragging) return;
        const maxDelta = window.innerHeight * 0.9 - startHeight;
        const minDelta = window.innerHeight * 0.25 - startHeight;
        let delta = startY - clientY;
        delta = Math.max(minDelta, Math.min(maxDelta, delta));
        setDrawerHeight(startHeight + delta);
    };

    const onEnd = () => {
        if (!isDragging) return;
        isDragging = false;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        const pct = Math.round(
            (drawer.offsetHeight / window.innerHeight) * 100,
        );
        saveDrawerHeightPct(Math.max(25, Math.min(90, pct)));
    };

    handle.addEventListener("mousedown", (e) => {
        e.preventDefault();
        onStart(e.clientY);
    });
    window.addEventListener("mousemove", (e) => onMove(e.clientY));
    window.addEventListener("mouseup", onEnd);

    handle.addEventListener(
        "touchstart",
        (e) => {
            onStart(e.touches[0].clientY);
        },
        { passive: true },
    );
    window.addEventListener(
        "touchmove",
        (e) => {
            onMove(e.touches[0].clientY);
        },
        { passive: true },
    );
    window.addEventListener("touchend", onEnd);
}

function setDrawerTitleHtml(group: string) {
    const groupEl = document.getElementById("drawer-title-group");
    const section = document.getElementById("drawer-title-section");
    if (!groupEl || !section) return;

    const translatedGroup = t(DRAWER_TITLE_KEYS[group] || "", group);
    const newHtml = `<span style="color: var(--text-dim);"> ></span> ${translatedGroup}`;
    if (groupEl.innerHTML === newHtml) return;

    const oldSectionRect = section.getBoundingClientRect();
    const oldSectionCenter = oldSectionRect.left + oldSectionRect.width / 2;

    groupEl.classList.add("slide-out");

    setTimeout(() => {
        groupEl.innerHTML = newHtml;

        const newSectionRect = section.getBoundingClientRect();
        const newSectionCenter = newSectionRect.left + newSectionRect.width / 2;
        const movedBy = newSectionCenter - oldSectionCenter;

        section.style.transition = "none";
        section.style.transform = `translateX(${-movedBy}px)`;
        void section.offsetWidth;

        groupEl.classList.remove("slide-out");
        groupEl.classList.add("slide-in");

        section.style.transition =
            "transform 0.2s cubic-bezier(0.4, 0, 0.2, 1)";
        section.style.transform = "translateX(0)";

        void groupEl.offsetWidth;

        groupEl.classList.add("slide-in-active");

        setTimeout(() => {
            groupEl.classList.remove("slide-in", "slide-in-active");
            section.style.transition = "";
            section.style.transform = "";
        }, 220);
    }, 200);
}

function initDrawerHoverTitle() {
    const wrapper = document.getElementById("drawer-sections-wrapper");
    if (!wrapper) return;

    let hoverTimer: ReturnType<typeof setTimeout> | null = null;
    let currentGroup = "";

    const getGroupForItem = (item: HTMLElement): string | null => {
        let el: HTMLElement | null = item;
        while (el && el !== wrapper && el.parentElement !== wrapper) {
            const prev = el.previousElementSibling as HTMLElement | null;
            if (prev && prev.hasAttribute("data-group")) {
                return prev.getAttribute("data-group");
            }
            el = prev;
        }
        return null;
    };

    wrapper.addEventListener("mouseover", (e) => {
        const target = (e.target as HTMLElement).closest(
            ".settings-list-item, .hotkey-list-item, .help-list-item",
        );
        if (!target) return;

        const group = getGroupForItem(target as HTMLElement);
        if (!group || group === currentGroup) return;

        if (hoverTimer) clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => {
            currentGroup = group;
            setDrawerTitleHtml(group);
        }, 200);
    });
}
