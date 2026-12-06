import { safeInvoke } from "./invoke";
import { t } from "./i18n";

export function qs<T extends HTMLElement = HTMLElement>(id: string): T | null {
    return document.getElementById(id) as T | null;
}

let slideResizeObserver: ResizeObserver | null = null;
const observedSlideContainers = new WeakSet<Element>();

function getSlideResizeObserver(): ResizeObserver | null {
    if (typeof ResizeObserver === "undefined") return null;
    if (!slideResizeObserver) {
        slideResizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const container = entry.target;
                const activeBtn = container.querySelector<HTMLElement>(
                    ":scope > .tab.active, :scope > .toggle-option.active, :scope > .multi-btn.active",
                );
                if (activeBtn && activeBtn.offsetWidth > 0) {
                    updateIndicator(container, activeBtn, undefined, true);
                }
            }
        });
    }
    return slideResizeObserver;
}

export function observeSlideContainer(container: Element) {
    if (observedSlideContainers.has(container)) return;
    const observer = getSlideResizeObserver();
    if (!observer) return;
    observedSlideContainers.add(container);
    observer.observe(container);
}

export function createSlideIndicator(container: Element, activeBtn: Element, noTransition = false) {
    observeSlideContainer(container);
    let indicator = container.querySelector<HTMLElement>(":scope > .slide-indicator");
    if (!indicator) {
        indicator = document.createElement("div");
        indicator.classList.add("slide-indicator");
        container.insertBefore(indicator, container.firstChild);
    }
    updateIndicator(container, activeBtn, indicator, noTransition);
    return indicator;
}

export function updateIndicator(
    container: Element,
    activeBtn: Element,
    indicator?: HTMLElement,
    noTransition = false,
) {
    observeSlideContainer(container);
    if (!activeBtn) return;

    if (!indicator) {
        indicator = container.querySelector<HTMLElement>(":scope > .slide-indicator") ?? undefined;
    }
    if (!indicator) {
        indicator = document.createElement("div");
        indicator.classList.add("slide-indicator");
        container.insertBefore(indicator, container.firstChild);
        noTransition = true;
    }

    const btn = activeBtn as HTMLElement;
    const width = btn.offsetWidth;
    if (width <= 0) return;

    const left = btn.offsetLeft;
    const nextLeft = `${left}px`;
    const nextWidth = `${width}px`;

    const currentWidth = indicator.style.width;
    if (!currentWidth || currentWidth === "0px" || currentWidth.endsWith("%")) {
        noTransition = true;
    }

    if (indicator.style.left === nextLeft && indicator.style.width === nextWidth) {
        return;
    }

    if (noTransition) {
        indicator.classList.add("no-transition");
    }
    indicator.style.left = nextLeft;
    indicator.style.width = nextWidth;
    if (noTransition) {
        void indicator.offsetWidth;
        indicator.classList.remove("no-transition");
    }
}

export function updateSliderFill(slider: HTMLInputElement) {
    const min = parseFloat(slider.min) || 0;
    const max = parseFloat(slider.max) || 1000;
    const val = parseFloat(slider.value) || 0;
    const ratio = max === min ? 0 : Math.min(1, Math.max(0, (val - min) / (max - min)));
    const thumbWidth = 16;
    const fillPx = slider.clientWidth > thumbWidth
        ? thumbWidth / 2 + ratio * (slider.clientWidth - thumbWidth)
        : ratio * 100;
    const fillStop = slider.clientWidth > thumbWidth ? `${fillPx}px` : `${fillPx}%`;

    slider.style.background = `linear-gradient(to right, var(--accent-dim) ${fillStop}, rgba(11, 11, 11, 1) ${fillStop})`;
}

function getCssHighlightColor() {
    const dummy = document.createElement('div');
    dummy.style.color = 'Highlight'; 
    dummy.style.display = 'none';
    document.body.appendChild(dummy);
    const color = getComputedStyle(dummy).color;
    document.body.removeChild(dummy);
    
    const rgbMatch = color.match(/\d+/g);
    if (rgbMatch && rgbMatch.length >= 3) {
        return '#' + rgbMatch.slice(0,3).map(x => parseInt(x).toString(16).padStart(2, '0')).join('');
    }
    return '#77B6DD';
}

export async function getSystemAccentColor() {
    return safeInvoke<string>("get_system_accent_color", undefined, {
        fallback: getCssHighlightColor(),
    });
}

export async function toggleWebviewDevtools() {
    await safeInvoke<void>("plugin:webview|internal_toggle_devtools");
}

export function isBetaBuild() {
    return __APP_VERSION__.toLowerCase().includes("beta");
}

export async function isWebviewDevtoolsAvailable() {
    if (!isBetaBuild()) return false;

    const capabilities = await safeInvoke<{ webview_devtools?: boolean }>(
        "get_platform_capabilities",
        undefined,
        { fallback: {} },
    );
    return Boolean(capabilities.webview_devtools);
}

export function formatDuration(ms: number): string {
    if (ms >= 1000) {
        return t("duration.s", undefined, { value: (ms / 1000).toFixed(2) });
    }
    return t("duration.ms", undefined, { value: String(ms) });
}

