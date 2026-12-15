export type HotkeyBindingMap = Record<string, string>;

export function normalizeHotkeySignature(shortcut: string): string {
    const parts = shortcut
        .split("+")
        .map((part) => part.trim())
        .filter(Boolean);
    if (parts.length === 0) return "";

    const modifiers: string[] = [];
    let main = "";

    for (const part of parts) {
        const lower = part.toLowerCase();
        if (lower === "ctrl" || lower === "control") {
            if (!modifiers.includes("ctrl")) modifiers.push("ctrl");
        } else if (lower === "shift") {
            if (!modifiers.includes("shift")) modifiers.push("shift");
        } else if (lower === "alt") {
            if (!modifiers.includes("alt")) modifiers.push("alt");
        } else if (
            lower === "win" ||
            lower === "meta" ||
            lower === "cmd" ||
            lower === "super"
        ) {
            if (!modifiers.includes("meta")) modifiers.push("meta");
        } else if (/^key[a-z]$/i.test(part)) {
            main = part.slice(3).toLowerCase();
        } else if (/^digit[0-9]$/i.test(part)) {
            main = part.slice(5);
        } else if (lower === "esc") {
            main = "escape";
        } else {
            main = lower;
        }
    }

    const order = ["ctrl", "shift", "alt", "meta"];
    modifiers.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return main ? [...modifiers, main].join("+") : modifiers.join("+");
}

export function findHotkeyConflicts<T extends string>(
    bindings: Record<T, string>,
): Record<T, T[]> {
    const bySignature = new Map<string, T[]>();
    const actions = Object.keys(bindings) as T[];

    for (const action of actions) {
        const signature = normalizeHotkeySignature(bindings[action] || "");
        if (!signature) continue;
        const list = bySignature.get(signature);
        if (list) {
            list.push(action);
        } else {
            bySignature.set(signature, [action]);
        }
    }

    const conflicts = {} as Record<T, T[]>;
    for (const action of actions) {
        const signature = normalizeHotkeySignature(bindings[action] || "");
        const group = signature ? bySignature.get(signature) ?? [] : [];
        conflicts[action] = group.filter((other) => other !== action);
    }
    return conflicts;
}
