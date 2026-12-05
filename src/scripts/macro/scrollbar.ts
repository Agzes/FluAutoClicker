import { initCustomScrollbar } from "../custom-scrollbar";

export function initMacroScrollbar() {
    const list = document.getElementById("macro-list-container");
    const track = document.getElementById("macro-scrollbar");
    const thumb = document.getElementById("macro-scrollbar-thumb");
    if (!list || !track || !thumb) return;

    initCustomScrollbar(list, track, thumb);
}
