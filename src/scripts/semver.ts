export type ParsedSemver = {
    core: number[];
    prerelease: string;
};

export function normalizeVersion(version: string): string {
    return version.trim().replace(/^v/i, "");
}

export function parseVersion(version: string): ParsedSemver {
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

export function comparePrerelease(left: string, right: string): number {
    if (left === right) return 0;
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

        const leftNumber = /^\d+$/.test(leftPart) ? Number.parseInt(leftPart, 10) : null;
        const rightNumber = /^\d+$/.test(rightPart) ? Number.parseInt(rightPart, 10) : null;

        if (leftNumber !== null && rightNumber !== null) {
            if (leftNumber !== rightNumber) return leftNumber > rightNumber ? 1 : -1;
        } else if (leftNumber !== null) {
            return -1;
        } else if (rightNumber !== null) {
            return 1;
        } else {
            return leftPart > rightPart ? 1 : -1;
        }
    }

    return 0;
}

export function compareVersions(left: string, right: string): number {
    const parsedLeft = parseVersion(left);
    const parsedRight = parseVersion(right);
    const maxLength = Math.max(parsedLeft.core.length, parsedRight.core.length);

    for (let index = 0; index < maxLength; index += 1) {
        const leftPart = parsedLeft.core[index] ?? 0;
        const rightPart = parsedRight.core[index] ?? 0;

        if (leftPart !== rightPart) {
            return leftPart > rightPart ? 1 : -1;
        }
    }

    return comparePrerelease(parsedLeft.prerelease, parsedRight.prerelease);
}
