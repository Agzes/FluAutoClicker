const DIALOG_IDS = [
    "first-welcome-modal",
    "beta-warning-modal",
    "update-available-modal",
    "uinput-permission-modal",
    "feature-config-modal",
    "macro-clear-confirm-modal",
    "timing-warning-modal",
    "accent-color-modal",
    "font-settings-modal",
    "font-picker-modal",
    "language-picker-modal",
    "icon-picker-modal",
    "create-profile-modal",
    "rename-confirm-modal",
    "delete-confirm-modal",
];

const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
].join(",");

const CLOSE_SELECTOR = [
    ".startup-close-button",
    ".control-btn.close",
    "#modal-close-btn",
    "#accent-modal-close",
    "#font-settings-close",
    "#font-picker-close",
    "#language-picker-close",
    "#icon-picker-close",
    "#timing-cancel-btn",
    "#update-modal-later-btn",
    "#macro-clear-confirm-close",
    "#create-profile-close",
    "#rename-confirm-close",
    "#delete-confirm-close",
].join(",");

type DialogState = { returnFocus: HTMLElement | null };

const openDialogs = new Map<HTMLElement, DialogState>();
const inertedElements = new Map<HTMLElement, boolean>();
let titleCounter = 0;

function getFocusable(dialog: HTMLElement) {
    return Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter(
        (element) =>
            !element.hasAttribute("inert") &&
            Boolean(
                element.offsetWidth ||
                    element.offsetHeight ||
                    element.getClientRects().length,
            ),
    );
}

function inertBackground() {
    document
        .querySelectorAll<HTMLElement>(
            "header, main#app, #mouse-feature-bar, footer, #drawer-shell",
        )
        .forEach((element) => {
            if (!inertedElements.has(element)) {
                inertedElements.set(element, element.hasAttribute("inert"));
            }
            element.setAttribute("inert", "");
        });
}

function restoreBackground() {
    inertedElements.forEach((wasInert, element) => {
        if (!wasInert) element.removeAttribute("inert");
    });
    inertedElements.clear();
}

function labelDialog(dialog: HTMLElement) {
    if (
        dialog.hasAttribute("aria-label") ||
        dialog.hasAttribute("aria-labelledby")
    ) {
        return;
    }

    const label = dialog.querySelector<HTMLElement>(
        "h1, h2, h3, strong, .modal-header h3, .drawer-modal-header-title, .startup-copy-block strong",
    );

    if (label) {
        if (!label.id) {
            titleCounter += 1;
            label.id = `dialog-title-${titleCounter}`;
        }
        dialog.setAttribute("aria-labelledby", label.id);
    } else {
        dialog.setAttribute("aria-label", "Dialog");
    }
}

function openDialog(dialog: HTMLElement) {
    if (openDialogs.has(dialog)) return;

    const activeElement = document.activeElement;
    openDialogs.set(dialog, {
        returnFocus:
            activeElement instanceof HTMLElement ? activeElement : null,
    });

    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("tabindex", "-1");
    labelDialog(dialog);
    inertBackground();

    requestAnimationFrame(() => {
        const focusable = getFocusable(dialog);
        (focusable[0] ?? dialog).focus({ preventScroll: true });
    });
}

function closeDialog(dialog: HTMLElement) {
    const state = openDialogs.get(dialog);
    if (!state) return;

    openDialogs.delete(dialog);
    if (openDialogs.size === 0) {
        restoreBackground();
    }

    if (state.returnFocus?.isConnected) {
        state.returnFocus.focus({ preventScroll: true });
    }
}

function closeViaButton(dialog: HTMLElement) {
    const closeButton = dialog.querySelector<HTMLElement>(CLOSE_SELECTOR);
    if (!closeButton) return false;
    closeButton.click();
    return true;
}

function handleKeydown(event: KeyboardEvent, dialog: HTMLElement) {
    if (event.key === "Escape") {
        if (closeViaButton(dialog)) {
            event.preventDefault();
            event.stopPropagation();
        }
        return;
    }

    if (event.key !== "Tab") return;

    const focusable = getFocusable(dialog);
    if (focusable.length === 0) {
        event.preventDefault();
        return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
    } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
    } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
    }
}

export function initModalAccessibility() {
    DIALOG_IDS.forEach((id) => {
        const dialog = document.getElementById(id);
        if (!dialog) return;

        dialog.addEventListener("keydown", (event) =>
            handleKeydown(event, dialog),
        );

        const observer = new MutationObserver(() => {
            if (dialog.classList.contains("active")) {
                openDialog(dialog);
            } else if (openDialogs.has(dialog)) {
                closeDialog(dialog);
            }
        });
        observer.observe(dialog, {
            attributes: true,
            attributeFilter: ["class"],
        });
    });
}
