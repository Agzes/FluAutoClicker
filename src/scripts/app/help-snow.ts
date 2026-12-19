import { t } from "../i18n";

type SnowFlake = {
    x: number;
    y: number;
    r: number;
    vy: number;
    vx: number;
    phase: number;
    wobble: number;
    alpha: number;
    accent: boolean;
    mass: number;
};

type SnowLedge = {
    left: number;
    right: number;
    baseY: Float32Array;
    maxHeight: number;
    pile: Float32Array;
    cols: number;
    isFloor: boolean;
    isLogo: boolean;
    key: string;
};

type LogoSurfaceDef = {
    id: string;
    x0: number;
    x1: number;
    yPeak: number;
    yLeft: number;
    yRight: number;
    shape: "flat" | "arch" | "slopeLeft";
    maxH: number;
};

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_VIEWBOX_X = -1;
const SVG_VIEWBOX_Y = -3;
const SVG_VIEWBOX_W = 226;
const SVG_VIEWBOX_H = 29;

const PILE_STEP = 2;
const MAX_FLOOR_HEIGHT = 28;
const MAX_BUTTON_HEIGHT = 7;
const MAX_SLOPE = 0.68;
const MAX_FLAKES = 210;
const MAX_PUFFS = 60;

const STORAGE_ENABLED_KEY = "help_snow_enabled";
const STORAGE_SEEN_KEY = "help_snow_seen";

const FLU_PATHS = [
    "M0 24.8321V9.28013C0 7.97879 0.32 6.81613 0.96 5.79213C1.6 4.7468 2.47467 3.92546 3.584 3.32813C4.71467 2.7308 5.99467 2.43213 7.424 2.43213H16.288V7.84013H8.48C8.032 7.84013 7.65867 7.98946 7.36 8.28813C7.06133 8.5868 6.912 8.96013 6.912 9.40813V11.8721H15.264V17.1521H6.912V24.8321H0Z",
    "M18.314 24.8319V1.47192H24.426V24.8319H18.314Z",
    "M35.861 25.2481C34.133 25.2481 32.6183 24.9281 31.317 24.2881C30.0156 23.6268 29.0023 22.7414 28.277 21.6321C27.5516 20.5014 27.189 19.2214 27.189 17.7921V8.2561H33.301V17.4081C33.301 17.7921 33.397 18.1654 33.589 18.5281C33.781 18.8908 34.0583 19.1894 34.421 19.4241C34.805 19.6374 35.2423 19.7441 35.733 19.7441C36.2236 19.7441 36.6396 19.6374 36.981 19.4241C37.3436 19.1894 37.621 18.8908 37.813 18.5281C38.005 18.1654 38.101 17.7921 38.101 17.4081V8.2561H44.245V17.7921C44.245 19.2214 43.9036 20.5014 43.221 21.6321C42.5596 22.7414 41.5996 23.6268 40.341 24.2881C39.0823 24.9281 37.589 25.2481 35.861 25.2481Z",
];

const AUTOCLICKER_PATHS = [
    "M45.5942 24.8321L52.7622 5.24811C53.1676 4.18145 53.8289 3.38145 54.7462 2.84811C55.6849 2.29345 56.7409 2.01611 57.9142 2.01611C59.0876 2.01611 60.1329 2.28278 61.0502 2.81611C61.9889 3.34945 62.6609 4.14945 63.0662 5.21611L70.2342 24.8321H62.9062L61.6902 20.9281H54.0422L52.7622 24.8321H45.5942ZM55.4822 15.6481H60.2502L58.1702 8.44811C58.1489 8.38411 58.1169 8.34145 58.0742 8.32011C58.0316 8.27745 57.9782 8.25611 57.9142 8.25611C57.8716 8.25611 57.8289 8.27745 57.7862 8.32011C57.7436 8.34145 57.7116 8.38411 57.6902 8.44811L55.4822 15.6481Z",
    "M80.2672 25.2481C78.5392 25.2481 77.0245 24.9281 75.7232 24.2881C74.4219 23.6268 73.4085 22.7414 72.6832 21.6321C71.9579 20.5014 71.5952 19.2214 71.5952 17.7921V8.2561H77.7072V17.4081C77.7072 17.7921 77.8032 18.1654 77.9952 18.5281C78.1872 18.8908 78.4646 19.1894 78.8272 19.4241C79.2112 19.6374 79.6485 19.7441 80.1392 19.7441C80.6299 19.7441 81.0459 19.6374 81.3872 19.4241C81.7499 19.1894 82.0272 18.8908 82.2192 18.5281C82.4112 18.1654 82.5072 17.7921 82.5072 17.4081V8.2561H88.6512V17.7921C88.6512 19.2214 88.3099 20.5014 87.6272 21.6321C86.9659 22.7414 86.0059 23.6268 84.7472 24.2881C83.4885 24.9281 81.9952 25.2481 80.2672 25.2481Z",
    "M98.1285 24.832C96.5072 24.832 95.2378 24.3734 94.3205 23.456C93.4032 22.5387 92.9445 21.2907 92.9445 19.712V4.41602H99.0885V19.136C99.0885 19.3493 99.1632 19.5307 99.3125 19.68C99.4618 19.808 99.6432 19.872 99.8565 19.872H103.472V24.832H98.1285ZM90.4485 12.928V8.25602H103.472V12.928H90.4485Z",
    "M114.205 25.2161C112.541 25.2161 111.016 24.8534 109.629 24.1281C108.264 23.4027 107.165 22.3894 106.333 21.0881C105.523 19.7654 105.117 18.2507 105.117 16.5441C105.117 14.8374 105.523 13.3334 106.333 12.0321C107.165 10.7307 108.275 9.7174 109.661 8.99207C111.048 8.2454 112.573 7.87207 114.237 7.87207C115.901 7.87207 117.416 8.2454 118.781 8.99207C120.147 9.7174 121.235 10.7307 122.045 12.0321C122.856 13.3334 123.261 14.8374 123.261 16.5441C123.261 18.2507 122.856 19.7654 122.045 21.0881C121.235 22.3894 120.136 23.4027 118.749 24.1281C117.384 24.8534 115.869 25.2161 114.205 25.2161ZM114.205 19.7121C114.781 19.7121 115.293 19.5734 115.741 19.2961C116.189 19.0187 116.531 18.6454 116.765 18.1761C117.021 17.6854 117.149 17.1307 117.149 16.5121C117.149 15.8934 117.021 15.3494 116.765 14.8801C116.531 14.4107 116.189 14.0374 115.741 13.7601C115.293 13.4827 114.781 13.3441 114.205 13.3441C113.629 13.3441 113.117 13.4827 112.669 13.7601C112.221 14.0374 111.869 14.4107 111.613 14.8801C111.357 15.3494 111.229 15.8934 111.229 16.5121C111.229 17.1307 111.357 17.6854 111.613 18.1761C111.869 18.6454 112.221 19.0187 112.669 19.2961C113.117 19.5734 113.629 19.7121 114.205 19.7121Z",
    "M137.819 24.8321C135.813 24.8321 134.021 24.5655 132.443 24.0321C130.864 23.4988 129.531 22.7308 128.443 21.7281C127.355 20.7255 126.523 19.5415 125.947 18.1761C125.371 16.8108 125.083 15.2961 125.083 13.6321C125.083 11.9681 125.371 10.4535 125.947 9.08813C126.523 7.7228 127.355 6.5388 128.443 5.53613C129.552 4.53346 130.885 3.76546 132.443 3.23213C134.021 2.6988 135.813 2.43213 137.819 2.43213H141.211V7.84013H138.043C137.061 7.84013 136.197 7.98946 135.451 8.28813C134.704 8.5868 134.085 9.0028 133.595 9.53613C133.104 10.0481 132.731 10.6561 132.475 11.3601C132.24 12.0641 132.123 12.8215 132.123 13.6321C132.123 14.4428 132.24 15.2001 132.475 15.9041C132.731 16.6081 133.104 17.2268 133.595 17.7601C134.085 18.2721 134.704 18.6775 135.451 18.9761C136.197 19.2748 137.061 19.4241 138.043 19.4241H141.211V24.8321H137.819Z",
    "M143.283 24.8319V1.47192H149.395V24.8319H143.283Z",
    "M152.158 24.832V8.256H158.302V24.832H152.158ZM155.23 6.56C154.334 6.56 153.566 6.24 152.926 5.6C152.286 4.93867 151.966 4.17067 151.966 3.296C151.966 2.4 152.286 1.632 152.926 0.991999C153.566 0.330666 154.334 0 155.23 0C156.126 0 156.894 0.330666 157.534 0.991999C158.174 1.632 158.494 2.4 158.494 3.296C158.494 4.17067 158.174 4.93867 157.534 5.6C156.894 6.24 156.126 6.56 155.23 6.56Z",
    "M169.577 24.8321C167.849 24.8321 166.313 24.4908 164.969 23.8081C163.625 23.1041 162.569 22.1334 161.801 20.8961C161.033 19.6588 160.649 18.2188 160.649 16.5761C160.649 14.9334 161.033 13.4934 161.801 12.2561C162.569 10.9974 163.625 10.0161 164.969 9.3121C166.313 8.6081 167.849 8.2561 169.577 8.2561H172.841V13.3121H170.121C169.438 13.3121 168.841 13.4614 168.329 13.7601C167.838 14.0374 167.454 14.4214 167.177 14.9121C166.899 15.4028 166.761 15.9574 166.761 16.5761C166.761 17.1948 166.899 17.7601 167.177 18.2721C167.454 18.7628 167.838 19.1574 168.329 19.4561C168.841 19.7334 169.438 19.8721 170.121 19.8721H172.841V24.8321H169.577Z",
    "M175.064 24.8319V1.47192H181.176V14.3679H182.552L185.912 8.25592H192.888L188.632 14.9439C189.72 15.4133 190.552 16.0959 191.128 16.9919C191.725 17.8879 192.024 19.0719 192.024 20.5439V24.8319H185.88V20.5439C185.88 20.0746 185.773 19.6693 185.56 19.3279C185.368 18.9866 185.091 18.7199 184.728 18.5279C184.387 18.3359 183.992 18.2399 183.544 18.2399H181.176V24.8319H175.064Z",
    "M203.875 24.8321C202.019 24.8321 200.366 24.5121 198.915 23.8721C197.465 23.2321 196.313 22.3041 195.459 21.0881C194.627 19.8507 194.211 18.3467 194.211 16.5761C194.211 14.6347 194.627 13.0241 195.459 11.7441C196.291 10.4641 197.369 9.50407 198.691 8.86407C200.035 8.20274 201.443 7.87207 202.915 7.87207C204.43 7.87207 205.785 8.19207 206.979 8.83207C208.195 9.45074 209.155 10.3467 209.859 11.5201C210.585 12.6934 210.947 14.1014 210.947 15.7441C210.947 16.1494 210.926 16.6187 210.883 17.1521C210.841 17.6641 210.777 18.1014 210.691 18.4641H200.515C200.601 18.8267 200.761 19.1361 200.995 19.3921C201.23 19.6267 201.55 19.7974 201.955 19.9041C202.361 20.0107 202.819 20.0641 203.331 20.0641H209.251V24.8321H203.875ZM200.227 15.0721H205.283C205.283 14.8161 205.251 14.5707 205.187 14.3361C205.123 14.1014 205.017 13.8881 204.867 13.6961C204.739 13.4827 204.579 13.3014 204.387 13.1521C204.195 12.9814 203.961 12.8534 203.683 12.7681C203.427 12.6827 203.139 12.6401 202.819 12.6401C202.414 12.6401 202.051 12.7041 201.731 12.8321C201.433 12.9601 201.177 13.1307 200.963 13.3441C200.75 13.5574 200.579 13.8134 200.451 14.1121C200.345 14.4107 200.27 14.7307 200.227 15.0721Z",
    "M213.25 24.8321V13.4081C213.25 11.8294 213.709 10.5814 214.626 9.66409C215.543 8.74675 216.823 8.28809 218.466 8.28809H223.778V12.9281H220.61C220.247 12.9281 219.949 13.0454 219.714 13.2801C219.501 13.4934 219.394 13.7814 219.394 14.1441V24.8321H213.25Z",
];

const LOGO_SURFACES: LogoSurfaceDef[] = [
    { id: "l-F", x0: 3.1, x1: 16.25, yPeak: 2.43, yLeft: 3.7, yRight: 2.43, shape: "slopeLeft", maxH: 4.4 },
    { id: "l-l1", x0: 18.32, x1: 24.42, yPeak: 1.47, yLeft: 1.47, yRight: 1.47, shape: "flat", maxH: 3.8 },
    { id: "l-u1a", x0: 27.2, x1: 33.3, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 3.4 },
    { id: "l-u1b", x0: 38.1, x1: 44.24, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 3.4 },
    { id: "l-A", x0: 53.5, x1: 62.3, yPeak: 2.02, yLeft: 3.65, yRight: 3.55, shape: "arch", maxH: 3.6 },
    { id: "l-u2a", x0: 71.6, x1: 77.7, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 3.4 },
    { id: "l-u2b", x0: 82.5, x1: 88.65, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 3.4 },
    { id: "l-t", x0: 92.95, x1: 99.08, yPeak: 4.42, yLeft: 4.42, yRight: 4.42, shape: "flat", maxH: 3.6 },
    { id: "l-tl", x0: 90.46, x1: 92.95, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 2.4 },
    { id: "l-tr", x0: 99.08, x1: 103.46, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 2.4 },
    { id: "l-o", x0: 108.6, x1: 119.8, yPeak: 7.87, yLeft: 9.65, yRight: 9.65, shape: "arch", maxH: 3.5 },
    { id: "l-C", x0: 129.6, x1: 141.2, yPeak: 2.43, yLeft: 4.6, yRight: 2.43, shape: "slopeLeft", maxH: 4.2 },
    { id: "l-l2", x0: 143.28, x1: 149.39, yPeak: 1.47, yLeft: 1.47, yRight: 1.47, shape: "flat", maxH: 3.8 },
    { id: "l-i", x0: 152.1, x1: 158.36, yPeak: 0.0, yLeft: 2.0, yRight: 2.0, shape: "arch", maxH: 3.2 },
    { id: "l-c", x0: 164.2, x1: 172.83, yPeak: 8.26, yLeft: 9.85, yRight: 8.26, shape: "slopeLeft", maxH: 3.5 },
    { id: "l-k", x0: 175.07, x1: 181.17, yPeak: 1.47, yLeft: 1.47, yRight: 1.47, shape: "flat", maxH: 3.8 },
    { id: "l-kr", x0: 185.92, x1: 192.88, yPeak: 8.26, yLeft: 8.26, yRight: 8.26, shape: "flat", maxH: 3.3 },
    { id: "l-e", x0: 197.8, x1: 208.1, yPeak: 7.87, yLeft: 9.45, yRight: 9.4, shape: "arch", maxH: 3.5 },
    { id: "l-r", x0: 214.8, x1: 223.75, yPeak: 8.29, yLeft: 9.65, yRight: 8.29, shape: "slopeLeft", maxH: 3.4 },
];

function isWinterSeason(): boolean {
    const month = new Date().getMonth();
    return month === 11 || month === 0 || month === 1;
}

function createPath(d: string): SVGPathElement {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    return path;
}

function buildLogoSvg(): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "logo-snow-svg logo-snow-hero");
    svg.setAttribute(
        "viewBox",
        `${SVG_VIEWBOX_X} ${SVG_VIEWBOX_Y} ${SVG_VIEWBOX_W} ${SVG_VIEWBOX_H}`,
    );
    svg.setAttribute("fill", "none");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "FluAutoClicker");

    const fluGroup = document.createElementNS(SVG_NS, "g");
    fluGroup.setAttribute("class", "logo-flu");
    for (const d of FLU_PATHS) fluGroup.appendChild(createPath(d));

    const autoGroup = document.createElementNS(SVG_NS, "g");
    autoGroup.setAttribute("class", "logo-autoclicker");
    for (const d of AUTOCLICKER_PATHS) autoGroup.appendChild(createPath(d));

    svg.appendChild(fluGroup);
    svg.appendChild(autoGroup);
    return svg;
}

function createSnowflakeIcon(): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    const lines = [
        "M12 2v20",
        "m2 12 20 0",
        "m4.93 4.93 14.14 14.14",
        "m19.07 4.93-14.14 14.14",
    ];
    for (const d of lines) svg.appendChild(createPath(d));
    return svg;
}

function isReduceMotion(): boolean {
    const mode = document.documentElement.dataset.reduceMotion;
    if (mode === "reduce" || mode === "remove" || mode === "full" || mode === "all") {
        return true;
    }
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function parseHexRgb(raw: string): string {
    const clean = raw.trim().replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(clean)) {
        return "226, 238, 248";
    }
    const value = Number.parseInt(clean, 16);
    return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

function resetFlake(f: SnowFlake, width: number, height: number, randomY: boolean) {
    const depth = Math.random();
    f.x = Math.random() * Math.max(1, width);
    f.y = randomY ? Math.random() * Math.max(1, height) : -4 - Math.random() * 14;
    f.r = 0.55 + depth * 0.9;
    f.vy = 14 + depth * 26;
    f.vx = -3 + (Math.random() - 0.5) * 6;
    f.phase = Math.random() * Math.PI * 2;
    f.wobble = 4 + depth * 8;
    f.alpha = 0.24 + depth * 0.52;
    f.accent = Math.random() < 0.1;
    f.mass = 0.24 + depth * 0.3;
}

function createFlake(width: number, height: number, randomY: boolean): SnowFlake {
    const f: SnowFlake = {
        x: 0,
        y: 0,
        r: 1,
        vy: 20,
        vx: 0,
        phase: 0,
        wobble: 5,
        alpha: 0.5,
        accent: false,
        mass: 0.3,
    };
    resetFlake(f, width, height, randomY);
    return f;
}

function readSnowEnabled(): boolean {
    try {
        return localStorage.getItem(STORAGE_ENABLED_KEY) !== "0";
    } catch {
        return true;
    }
}

function writeSnowEnabled(enabled: boolean) {
    try {
        localStorage.setItem(STORAGE_ENABLED_KEY, enabled ? "1" : "0");
    } catch {
        return;
    }
}

function readSnowSeen(): boolean {
    try {
        return localStorage.getItem(STORAGE_SEEN_KEY) === "1";
    } catch {
        return false;
    }
}

function writeSnowSeen() {
    try {
        localStorage.setItem(STORAGE_SEEN_KEY, "1");
    } catch {
        return;
    }
}

function sampleLogoY(def: LogoSurfaceDef, t: number): number {
    if (def.shape === "flat") return def.yPeak;
    if (def.shape === "arch") {
        const u = (t - 0.5) * 2;
        return def.yPeak + u * u * ((def.yLeft + def.yRight) * 0.5 - def.yPeak);
    }
    if (t < 0.55) {
        const u = (0.55 - t) / 0.55;
        return def.yPeak + u * u * (def.yLeft - def.yPeak);
    }
    return def.yPeak;
}

function makeFlatBaseY(cols: number, y: number): Float32Array {
    const arr = new Float32Array(cols);
    arr.fill(y);
    return arr;
}

function makeSeededPile(cols: number, maxH: number, ratio: number): Float32Array {
    const arr = new Float32Array(cols);
    for (let i = 0; i < cols; i += 1) {
        const t = cols > 1 ? i / (cols - 1) : 0.5;
        arr[i] = maxH * ratio * Math.sin(t * Math.PI);
    }
    return arr;
}

function makeSeededFloor(cols: number, maxH: number): Float32Array {
    const arr = new Float32Array(cols);
    for (let i = 0; i < cols; i += 1) {
        const t = cols > 1 ? i / (cols - 1) : 0.5;
        const drift =
            0.28 +
            0.12 * Math.sin(t * Math.PI * 2.2 + 0.4) +
            0.06 * Math.sin(t * Math.PI * 5.7 + 1.8) +
            0.04 * Math.sin(t * Math.PI * 11.3);
        arr[i] = Math.max(2, Math.min(maxH * 0.5, maxH * drift));
    }
    return arr;
}

export function initHelpSnow() {
    if (!isWinterSeason()) return;

    const section = document.getElementById("section-help");
    const drawerBody = document.querySelector<HTMLElement>(".drawer-body");
    if (!section || !drawerBody) return;

    const helpBtn = document.getElementById("help-btn");
    const markSeen = () => {
        if (helpBtn) helpBtn.classList.remove("help-btn-snow-hint");
        writeSnowSeen();
    };
    if (helpBtn && !readSnowSeen()) {
        helpBtn.classList.add("help-btn-snow-hint");
        helpBtn.addEventListener("click", markSeen, { once: true });
    }

    let enabled = readSnowEnabled();

    const heroTitle = section.querySelector<HTMLElement>(".app-hero-title");
    const originalHeroHtml = heroTitle?.innerHTML ?? "";
    let logoSvg: SVGSVGElement | null = null;
    let logoSeeded = false;
    let floorSeeded = false;
    const buttonsSeeded = new Set<string>();
    let lastLogoOffsetY = Number.NaN;
    let lastSyncFrame = 0;
    let settleTimers: number[] = [];

    const clearSettleTimers = () => {
        for (const id of settleTimers) window.clearTimeout(id);
        settleTimers = [];
    };

    const syncHeroLogo = () => {
        if (!heroTitle) return;
        if (enabled) {
            if (!logoSvg) {
                const measuredWidth = heroTitle.getBoundingClientRect().width;
                logoSvg = buildLogoSvg();
                if (measuredWidth > 40) {
                    const matchedHeight = Math.round((measuredWidth * SVG_VIEWBOX_H) / SVG_VIEWBOX_W);
                    logoSvg.style.height = `${Math.max(24, Math.min(44, matchedHeight))}px`;
                }
                heroTitle.textContent = "";
                heroTitle.appendChild(logoSvg);
            }
        } else if (logoSvg) {
            logoSvg = null;
            heroTitle.innerHTML = originalHeroHtml;
        }
    };

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "help-snow-toggle";
    toggleBtn.id = "help-snow-toggle-btn";
    toggleBtn.appendChild(createSnowflakeIcon());
    const syncToggleUi = () => {
        const label = enabled
            ? t("help.snow_disable", "Disable snow")
            : t("help.snow_enable", "Enable snow");
        toggleBtn.classList.toggle("active", enabled);
        toggleBtn.setAttribute("aria-pressed", String(enabled));
        toggleBtn.title = label;
        toggleBtn.setAttribute("aria-label", label);
    };
    window.addEventListener("flu-language-changed", syncToggleUi);
    section.appendChild(toggleBtn);

    const canvas = document.createElement("canvas");
    canvas.className = "help-snow-canvas";
    canvas.setAttribute("aria-hidden", "true");
    drawerBody.appendChild(canvas);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
        canvas.remove();
        toggleBtn.remove();
        return;
    }

    let width = 0;
    let height = 0;
    let rafId: number | null = null;
    let lastTs = 0;
    let accentFill = "rgb(226, 238, 248)";
    let flakeFill = "rgb(232, 241, 248)";
    let snowFill = "rgba(232, 241, 248, 0.94)";
    let snowFloorFill = "rgba(222, 236, 248, 0.9)";
    let snowStroke = "rgba(148, 163, 184, 0.45)";
    let isLight = false;
    let flakes: SnowFlake[] = [];
    const puffs: SnowFlake[] = [];
    let ledges: SnowLedge[] = [];

    let pointerActive = false;
    let pointerX = 0;
    let pointerY = 0;
    let pointerVx = 0;
    let pointerVy = 0;

    const syncTheme = () => {
        isLight = document.documentElement.getAttribute("data-theme") === "light";
        const accentRaw = getComputedStyle(document.documentElement)
            .getPropertyValue("--accent")
            .trim();
        const accentRgb = parseHexRgb(accentRaw);
        accentFill = `rgb(${accentRgb})`;
        flakeFill = isLight ? "rgb(100, 116, 139)" : "rgb(232, 241, 248)";
        snowFill = isLight ? "rgba(255, 255, 255, 0.96)" : "rgba(234, 243, 250, 0.94)";
        snowFloorFill = isLight ? "rgba(255, 255, 255, 0.95)" : "rgba(220, 235, 248, 0.9)";
        snowStroke = "rgba(148, 163, 184, 0.45)";
    };

    const copyResampled = (prev: Float32Array | undefined, cols: number, maxH: number): Float32Array => {
        const pile = new Float32Array(cols);
        if (!prev || prev.length === 0) return pile;
        for (let i = 0; i < cols; i += 1) {
            const src = Math.min(prev.length - 1, Math.round((i / Math.max(1, cols - 1)) * (prev.length - 1)));
            pile[i] = Math.min(maxH, prev[src]);
        }
        return pile;
    };

    const measureLedges = () => {
        const prevMap = new Map<string, Float32Array>();
        for (const ledge of ledges) {
            prevMap.set(ledge.key, ledge.pile);
        }

        const nextLedges: SnowLedge[] = [];
        const floorCols = Math.max(2, Math.ceil(width / PILE_STEP) + 1);
        const prevFloor = prevMap.get("floor");
        const floorPile = prevFloor
            ? copyResampled(prevFloor, floorCols, MAX_FLOOR_HEIGHT)
            : !floorSeeded
              ? makeSeededFloor(floorCols, MAX_FLOOR_HEIGHT)
              : new Float32Array(floorCols);
        floorSeeded = true;
        nextLedges.push({
            left: 0,
            right: width,
            baseY: makeFlatBaseY(floorCols, height),
            maxHeight: MAX_FLOOR_HEIGHT,
            pile: floorPile,
            cols: floorCols,
            isFloor: true,
            isLogo: false,
            key: "floor",
        });

        if (section.classList.contains("active")) {
            const bodyRect = drawerBody.getBoundingClientRect();

            if (logoSvg) {
                const svgRect = logoSvg.getBoundingClientRect();
                if (svgRect.width > 20 && svgRect.height > 8) {
                    lastLogoOffsetY = svgRect.top - bodyRect.top;
                    const scaleX = svgRect.width / SVG_VIEWBOX_W;
                    const scaleY = svgRect.height / SVG_VIEWBOX_H;
                    for (const def of LOGO_SURFACES) {
                        const left = svgRect.left - bodyRect.left + (def.x0 - SVG_VIEWBOX_X) * scaleX;
                        const right = svgRect.left - bodyRect.left + (def.x1 - SVG_VIEWBOX_X) * scaleX;
                        const span = right - left;
                        if (span < 3) continue;

                        const cols = Math.max(3, Math.ceil(span / PILE_STEP) + 1);
                        const baseY = new Float32Array(cols);
                        for (let i = 0; i < cols; i += 1) {
                            const t = i / (cols - 1);
                            baseY[i] =
                                svgRect.top -
                                bodyRect.top +
                                (sampleLogoY(def, t) - SVG_VIEWBOX_Y) * scaleY;
                        }
                        const maxH = Math.max(2.2, def.maxH * scaleY);
                        const prev = prevMap.get(def.id);
                        const pile = prev
                            ? copyResampled(prev, cols, maxH)
                            : !logoSeeded
                              ? makeSeededPile(cols, maxH, 0.62)
                              : new Float32Array(cols);
                        nextLedges.push({
                            left,
                            right,
                            baseY,
                            maxHeight: maxH,
                            pile,
                            cols,
                            isFloor: false,
                            isLogo: true,
                            key: def.id,
                        });
                    }
                    logoSeeded = true;
                }
            }

            const targets = section.querySelectorAll<HTMLElement>(
                ".help-duo-item, #app-version-tag",
            );
            let idx = 0;
            for (const el of targets) {
                const rect = el.getBoundingClientRect();
                if (rect.width < 12 || rect.height < 10) continue;
                const inset = el.id === "app-version-tag" ? 4 : 6;
                const left = Math.max(0, rect.left - bodyRect.left + inset);
                const right = Math.min(width, rect.right - bodyRect.left - inset);
                const top = rect.top - bodyRect.top;
                if (right - left < 8 || top < 6 || top > height - 6) continue;

                const cols = Math.max(2, Math.ceil((right - left) / PILE_STEP) + 1);
                const key = el.id || `btn-${idx}`;
                idx += 1;
                const prev = prevMap.get(key);
                const pile = prev
                    ? copyResampled(prev, cols, MAX_BUTTON_HEIGHT)
                    : !buttonsSeeded.has(key)
                      ? makeSeededPile(cols, MAX_BUTTON_HEIGHT, 0.48)
                      : new Float32Array(cols);
                buttonsSeeded.add(key);
                nextLedges.push({
                    left,
                    right,
                    baseY: makeFlatBaseY(cols, top),
                    maxHeight: MAX_BUTTON_HEIGHT,
                    pile,
                    cols,
                    isFloor: false,
                    isLogo: false,
                    key,
                });
            }
        }

        ledges = nextLedges;
    };

    const resize = () => {
        const rect = drawerBody.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = Math.max(1, Math.round(rect.width));
        height = Math.max(1, Math.round(rect.height));
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const targetCount = Math.min(MAX_FLAKES, Math.max(72, Math.round((width * height) / 1000)));
        if (flakes.length === 0) {
            flakes = Array.from({ length: targetCount }, () => createFlake(width, height, true));
        } else if (flakes.length > targetCount) {
            flakes.length = targetCount;
        } else {
            while (flakes.length < targetCount) {
                flakes.push(createFlake(width, height, true));
            }
        }
        measureLedges();
    };

    const depositOnLedge = (ledge: SnowLedge, x: number, amount: number) => {
        const span = Math.max(1, ledge.right - ledge.left);
        const idx = Math.max(
            0,
            Math.min(ledge.cols - 1, Math.round(((x - ledge.left) / span) * (ledge.cols - 1))),
        );
        const maxH = ledge.maxHeight;
        ledge.pile[idx] = Math.min(maxH, ledge.pile[idx] + amount * 0.55);
        if (idx > 0) ledge.pile[idx - 1] = Math.min(maxH, ledge.pile[idx - 1] + amount * 0.225);
        if (idx < ledge.cols - 1) {
            ledge.pile[idx + 1] = Math.min(maxH, ledge.pile[idx + 1] + amount * 0.225);
        }
    };

    const spawnPuff = (x: number, y: number, vx: number, vy: number, count: number) => {
        for (let k = 0; k < count; k += 1) {
            if (puffs.length >= MAX_PUFFS) break;
            const depth = Math.random();
            puffs.push({
                x: x + (Math.random() - 0.5) * 14,
                y: Math.min(height - 2, y - Math.random() * 4),
                r: 0.6 + depth * 0.85,
                vx: vx * 0.32 + (Math.random() - 0.5) * 34,
                vy: Math.min(-18, vy * 0.1 - 16 - Math.random() * 34),
                phase: Math.random() * Math.PI * 2,
                wobble: 4 + depth * 6,
                alpha: 0.38 + depth * 0.45,
                accent: false,
                mass: 0.2 + depth * 0.24,
            });
        }
    };

    const relaxLedge = (ledge: SnowLedge) => {
        const pile = ledge.pile;
        const cols = ledge.cols;
        const slope = ledge.isLogo ? MAX_SLOPE * 0.72 : MAX_SLOPE;
        for (let i = 0; i < cols - 1; i += 1) {
            const diff = pile[i] - pile[i + 1];
            if (diff > slope) {
                const t = (diff - slope) * 0.35;
                pile[i] -= t;
                pile[i + 1] += t;
            } else if (diff < -slope) {
                const t = (-diff - slope) * 0.35;
                pile[i] += t;
                pile[i + 1] -= t;
            }
        }
        for (let i = cols - 2; i >= 0; i -= 1) {
            const diff = pile[i] - pile[i + 1];
            if (diff > slope) {
                const t = (diff - slope) * 0.35;
                pile[i] -= t;
                pile[i + 1] += t;
            } else if (diff < -slope) {
                const t = (-diff - slope) * 0.35;
                pile[i] += t;
                pile[i + 1] -= t;
            }
        }

        if (!ledge.isFloor) {
            pile[0] *= 0.992;
            pile[cols - 1] *= 0.992;
        }
    };

    const plowLedge = (ledge: SnowLedge, px: number, py: number, vx: number, vy: number) => {
        const speed = Math.hypot(vx, vy);
        if (speed < 0.8) return;
        const radius = ledge.isFloor ? 16 : ledge.isLogo ? 10 : 12;
        if (px < ledge.left - radius || px > ledge.right + radius) return;

        const pile = ledge.pile;
        const cols = ledge.cols;
        const span = Math.max(1, ledge.right - ledge.left);
        const step = span / Math.max(1, cols - 1);
        const startCol = Math.max(0, Math.floor((px - radius - ledge.left) / step));
        const endCol = Math.min(cols - 1, Math.ceil((px + radius - ledge.left) / step));
        const pushDir = vx >= 0 ? 1 : -1;
        let displaced = 0;
        let hitY = ledge.baseY[Math.floor(cols / 2)];

        for (let i = startCol; i <= endCol; i += 1) {
            const base = ledge.baseY[i];
            if (py < base - ledge.maxHeight - 10 || py > base + 8) continue;

            const colX = ledge.left + i * step;
            const dx = (colX - px) / radius;
            const profile = Math.max(0, 1 - dx * dx);
            const distAbove = base - py;
            const targetTop = Math.max(0, distAbove - 2);
            if (pile[i] > targetTop) {
                const remove = Math.min(
                    pile[i] - targetTop,
                    profile * Math.min(pile[i], 5 + speed * 0.14),
                );
                if (remove > 0.04) {
                    pile[i] -= remove;
                    displaced += remove;
                    hitY = base;
                }
            }
        }

        if (displaced <= 0.08) return;

        const targetX = px + pushDir * (radius + 4);
        if (!ledge.isFloor && (targetX < ledge.left || targetX > ledge.right)) {
            spawnPuff(Math.max(ledge.left, Math.min(ledge.right, targetX)), hitY, vx, vy, 3);
            return;
        }

        const moundCenter = Math.max(
            0,
            Math.min(cols - 1, Math.round((targetX - ledge.left) / step)),
        );
        const share = displaced / 5;
        for (let offset = -2; offset <= 2; offset += 1) {
            const t = moundCenter + offset * pushDir;
            if (t >= 0 && t < cols) {
                pile[t] = Math.min(ledge.maxHeight, pile[t] + share);
            }
        }

        const puffs = Math.min(3, Math.floor(displaced * 0.4) + (ledge.isLogo ? 1 : 0));
        if (puffs > 0) spawnPuff(px, py, vx, vy, puffs);
    };

    const drawLedge = (ledge: SnowLedge) => {
        const pile = ledge.pile;
        const baseY = ledge.baseY;
        const cols = ledge.cols;
        if (cols < 2) return;

        let hasSnow = false;
        for (let i = 0; i < cols; i += 1) {
            if (pile[i] > 0.16) {
                hasSnow = true;
                break;
            }
        }
        if (!hasSnow) return;

        const span = ledge.right - ledge.left;
        const step = span / (cols - 1);
        const yOff = ledge.isLogo ? -0.15 : 0;

        let peakY = height;
        let maxBaseY = 0;
        for (let i = 0; i < cols; i += 1) {
            const topY = baseY[i] + yOff - pile[i];
            if (topY < peakY) peakY = topY;
            const by = baseY[i] + yOff;
            if (by > maxBaseY) maxBaseY = by;
        }

        ctx.beginPath();
        ctx.moveTo(ledge.left, baseY[0] + yOff);
        ctx.lineTo(ledge.left, baseY[0] + yOff - pile[0]);
        for (let i = 1; i < cols - 1; i += 1) {
            const x = ledge.left + i * step;
            const y = baseY[i] + yOff - pile[i];
            const nextX = ledge.left + (i + 1) * step;
            const nextY = baseY[i + 1] + yOff - pile[i + 1];
            ctx.quadraticCurveTo(x, y, (x + nextX) * 0.5, (y + nextY) * 0.5);
        }
        const lastX = ledge.right;
        const lastTopY = baseY[cols - 1] + yOff - pile[cols - 1];
        ctx.lineTo(lastX, lastTopY);
        for (let i = cols - 1; i >= 0; i -= 1) {
            ctx.lineTo(ledge.left + i * step, baseY[i] + yOff);
        }
        ctx.closePath();

        if (isLight) {
            ctx.fillStyle = ledge.isFloor ? snowFloorFill : snowFill;
            ctx.fill();
            ctx.strokeStyle = snowStroke;
            ctx.lineWidth = ledge.isLogo ? 0.6 : 0.85;
            ctx.stroke();
        } else if (ledge.isFloor) {
            const grad = ctx.createLinearGradient(0, peakY, 0, Math.max(peakY + 1, maxBaseY));
            grad.addColorStop(0, "rgba(241, 247, 252, 0.96)");
            grad.addColorStop(1, "rgba(186, 206, 224, 0.9)");
            ctx.fillStyle = grad;
            ctx.fill();
        } else {
            ctx.fillStyle = snowFill;
            ctx.fill();
        }
    };

    const stop = () => {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        lastTs = 0;
        ctx.clearRect(0, 0, width, height);
    };

    const shouldShow = () => enabled && section.classList.contains("active");

    const shouldRun = () =>
        shouldShow() &&
        !document.hidden &&
        !document.body.classList.contains("window-minimized") &&
        !isReduceMotion();

    const frame = (ts: number) => {
        if (!shouldRun()) {
            stop();
            return;
        }

        const dt = lastTs > 0 ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
        lastTs = ts;
        lastSyncFrame += 1;
        if (logoSvg && lastSyncFrame >= 10) {
            lastSyncFrame = 0;
            const offset =
                logoSvg.getBoundingClientRect().top - drawerBody.getBoundingClientRect().top;
            if (!Number.isFinite(lastLogoOffsetY) || Math.abs(offset - lastLogoOffsetY) > 0.5) {
                measureLedges();
            }
        }
        ctx.clearRect(0, 0, width, height);

        for (let i = 0; i < flakes.length; i += 1) {
            const f = flakes[i];
            f.phase += dt * 1.1;

            if (pointerActive) {
                const dx = f.x - pointerX;
                const dy = f.y - pointerY;
                const distSq = dx * dx + dy * dy;
                if (distSq < 3025 && distSq > 1) {
                    const dist = Math.sqrt(distSq);
                    const inv = (1 - dist / 55) * dt * 2.2;
                    f.vx += pointerVx * inv * 0.45 + (dx / dist) * inv * 22;
                    f.vy += pointerVy * inv * 0.18;
                }
            }

            if (f.vy < 20) f.vy += dt * 95;
            f.vx *= 1 - dt * 1.2;
            const prevY = f.y;
            f.y += f.vy * dt;
            f.x += (f.vx + Math.sin(f.phase) * f.wobble) * dt;

            if (f.x < -6) f.x = width + 4;
            if (f.x > width + 6) f.x = -4;

            let landed = false;
            if (f.vy > 0) {
                for (let j = ledges.length - 1; j >= 0; j -= 1) {
                    const ledge = ledges[j];
                    if (f.x < ledge.left || f.x > ledge.right) continue;
                    const span = Math.max(1, ledge.right - ledge.left);
                    const colIdx = Math.max(
                        0,
                        Math.min(
                            ledge.cols - 1,
                            Math.round(((f.x - ledge.left) / span) * (ledge.cols - 1)),
                        ),
                    );
                    const surfaceY = ledge.baseY[colIdx] - ledge.pile[colIdx];
                    if (ledge.isFloor) {
                        if (f.y >= surfaceY) {
                            depositOnLedge(ledge, f.x, f.mass);
                            resetFlake(f, width, height, false);
                            landed = true;
                            break;
                        }
                    } else if (prevY <= surfaceY + 2 && f.y >= surfaceY) {
                        if (ledge.pile[colIdx] < ledge.maxHeight - 0.25) {
                            depositOnLedge(ledge, f.x, f.mass * (ledge.isLogo ? 0.65 : 0.85));
                            resetFlake(f, width, height, false);
                            landed = true;
                            break;
                        }
                    }
                }
            }
            if (landed) continue;

            ctx.globalAlpha = f.accent
                ? isLight
                    ? f.alpha * 0.85
                    : f.alpha * 0.72
                : isLight
                  ? f.alpha * 0.55
                  : f.alpha;
            ctx.fillStyle = f.accent ? accentFill : flakeFill;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.fillStyle = flakeFill;
        for (let i = puffs.length - 1; i >= 0; i -= 1) {
            const f = puffs[i];
            f.phase += dt * 1.4;
            f.vy += dt * 110;
            f.vx *= 1 - dt * 1.6;
            f.y += f.vy * dt;
            f.x += (f.vx + Math.sin(f.phase) * f.wobble) * dt;
            f.alpha -= dt * 0.28;

            if (f.alpha <= 0.04 || f.x < -8 || f.x > width + 8 || f.y > height + 4) {
                const last = puffs.length - 1;
                if (i < last) puffs[i] = puffs[last];
                puffs.pop();
                continue;
            }

            if (f.vy > 0 && ledges.length > 0) {
                const floor = ledges[0];
                const colIdx = Math.max(
                    0,
                    Math.min(floor.cols - 1, Math.round((f.x / Math.max(1, width)) * (floor.cols - 1))),
                );
                if (f.y >= floor.baseY[colIdx] - floor.pile[colIdx]) {
                    depositOnLedge(floor, f.x, f.mass * 0.6);
                    const last = puffs.length - 1;
                    if (i < last) puffs[i] = puffs[last];
                    puffs.pop();
                    continue;
                }
            }

            ctx.globalAlpha = isLight ? f.alpha * 0.55 : f.alpha;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.globalAlpha = 1;
        for (let j = 0; j < ledges.length; j += 1) {
            relaxLedge(ledges[j]);
            drawLedge(ledges[j]);
        }

        pointerVx *= 0.82;
        pointerVy *= 0.82;

        rafId = requestAnimationFrame(frame);
    };

    const onPointerMove = (e: PointerEvent) => {
        if (!shouldRun()) return;
        const rect = drawerBody.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (pointerActive) {
            pointerVx = Math.max(-60, Math.min(60, x - pointerX));
            pointerVy = Math.max(-60, Math.min(60, y - pointerY));
            for (let j = 0; j < ledges.length; j += 1) {
                plowLedge(ledges[j], x, y, pointerVx, pointerVy);
            }
        }
        pointerX = x;
        pointerY = y;
        pointerActive = true;
    };

    const onPointerLeave = () => {
        pointerActive = false;
        pointerVx = 0;
        pointerVy = 0;
    };

    const syncPlayback = () => {
        if (section.classList.contains("active")) {
            markSeen();
        }
        canvas.classList.toggle("active", shouldShow());
        syncHeroLogo();
        syncToggleUi();

        if (shouldRun()) {
            syncTheme();
            resize();
            clearSettleTimers();
            requestAnimationFrame(() => {
                if (shouldRun()) measureLedges();
            });
            for (const delay of [120, 320, 520]) {
                settleTimers.push(
                    window.setTimeout(() => {
                        if (shouldRun()) measureLedges();
                    }, delay),
                );
            }
            if (rafId === null) {
                rafId = requestAnimationFrame(frame);
            }
        } else {
            clearSettleTimers();
            stop();
        }
    };

    toggleBtn.addEventListener("click", () => {
        enabled = !enabled;
        writeSnowEnabled(enabled);
        syncPlayback();
    });

    const observer = new MutationObserver(syncPlayback);
    observer.observe(section, { attributes: true, attributeFilter: ["class"] });
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-reduce-motion", "style"],
    });

    const resizeObserver = new ResizeObserver(() => {
        if (shouldRun()) resize();
    });
    resizeObserver.observe(drawerBody);

    drawerBody.addEventListener("pointermove", onPointerMove, { passive: true });
    drawerBody.addEventListener("pointerleave", onPointerLeave, { passive: true });
    const scroller = drawerBody.querySelector(".drawer-sections-wrapper");
    if (scroller) {
        scroller.addEventListener("scroll", () => {
            if (shouldRun()) measureLedges();
        }, { passive: true });
    }
    document.addEventListener("visibilitychange", syncPlayback);
    window.addEventListener("flu:window-restored", syncPlayback);

    syncPlayback();
}
