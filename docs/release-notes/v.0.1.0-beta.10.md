# FluAutoClicker v0.1.0-beta.10

Release date: 20.12.2026

## Overview

The largest update since beta.9: AMOLED and Light themes (beta) with adaptive accent colors, Window Transparency, a major macro editor overhaul, Wayland XDG GlobalShortcuts portal and Hyprland 0.55+ support, update channels with in-app announcements, Input Test, system tray controls, stronger security (CSP, atomic saves, config migrations), and a new landing page with interactive CPS test.

## Themes & Appearance

- Added **AMOLED** and **Light** theme modes (beta) with a new segmented selector.
- Added adaptive accent contrast and shade flipping when switching between Dark, AMOLED, and Light themes.
- Added **Window Transparency** setting (two-step toggle + `30%-99%` slider with smooth expand animation): native Win32 `WS_EX_LAYERED` / `SetLayeredWindowAttributes` on Windows and CSS opacity fallback on Linux/macOS.
- Improved Acrylic glass contrast, time cards, slider fills, and drag handles.
- Added responsive header mode tabs with icons and active label.
- Added shared overlay scrollbars across lists and drawers.
- Restyled toast notifications to match app rows and queued them inside the expanding footer.
- Added an inline warning notification when selecting very fast intervals (`< 3ms`).
- Added a seasonal winter snow effect in **Help & Resources** (Dec-Feb) with interactive cursor plowing, snow ledges on buttons and hero logo, top-right toggle, and a frosted first-visit hint on the Help button.
- Added a Back button inside Help sub-sections (Updates, Licenses).
- Added donate links in the main bar and Help section.
- Refined overall UI contrast and removed unnecessary decorative effects.

## Macro Editor & Playback

- Added **quick-add bar** with **drag-to-insert** (insert actions directly before a target action).
- Added **inline action editing** and **batch edit** for macro actions.
- Added **multi-select**, **copy/paste** (full backend action configs), and **play selected actions** with a persistent selection bar (shown only on the Macro tab).
- Added **undo/redo** (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`, up to 50 snapshots).
- Added **pause/resume** playback and **confirmation** before clearing all actions.
- Added **`.flumacro` / JSON import & export** with drag-and-drop support and repeat drawer.
- Added **custom scrollbar**, animated action reordering, and editor keyboard shortcuts (`Del`, `Ctrl+D`, `Ctrl+Shift+Up/Down`).
- Added macro length cap and improved backup retention.
- Debounced macro persistence (`250ms`) to avoid redundant disk writes during rapid edits.
- Improved playback timing precision, cancellable sleeps, interval drift handling, and duration estimates.
- Serialized action reorder requests to preserve order and batched step highlight updates per animation frame.

## Mouse, Keyboard & Jiggler

- Upgraded **CPS Test** into **Input Test** with live surface theme and storage sync; focuses the existing window instead of recreating it.
- Added **figure-eight (Lissajous)** motion pattern to Mouse Jiggler.
- Added Mouse Jiggler **trajectory canvas preview**, millisecond interval control, and compact layout.
- Added **live status bar** with real-time CPS, counters, progress, focus prompt, and visibility toggle.
- Added **global panic stop** hotkey (`Ctrl+Shift+Backspace`) to halt all engines and hide the window.
- Added completion notifications for finite runs.
- Enforced safe engine shutdown on exit, prevented simultaneous mode overlap, and made holds interruptible.
- Avoided busy-waiting on long clicker intervals.

## Hotkeys, Tray & Window

- Added **conflict detection and highlighting** for duplicate hotkey bindings in the drawer.
- Normalized local shortcut matching and added live update listeners.
- Added **XDG GlobalShortcuts portal** support for Wayland (adapted to `zbus 6`).
- Fixed **Hyprland 0.55+** global hotkeys, system accent color sync, and XDG/`totray` autostart.
- Overhauled **system tray menu**: start/stop, mode switcher, jiggler toggle, and profile switcher.
- Persisted window geometry across restarts and focused the existing main window on second launch.

## Updates, Profiles & Security

- Added **update channels** (`latest` / `nightly`), ETag caching, notification history, and **in-app announcements**.
- Rendered Markdown release notes directly inside the Updates UI and formatted published dates in the selected UI language.
- Added **atomic writes** for config, profile, and macro files, serialized macro saves, and hardened Windows file writes.
- Added **step-based config migrations** and stopped masking load errors.
- Loaded profile summaries in a single IPC call and prevented profile collisions.
- Validated imported font file names, content, and size.
- Enabled strict **CSP**, disabled global Tauri API, added log rotation, and auto-detected OS language.

## Bug Fixes

- Fixed immediate nightly update detection and cached manifest sync (`FLU_BUILD_CHANNEL`).
- Fixed effective CPS calculation for keyboard mode, Hold, and Double/Triple clicks.
- Fixed mouse interval precision, `SmoothMove` duration, numpad `data-key` mapping, and arrow key recording.
- Fixed Linux `evdev` modifier key lookup and inverted scroll wheel direction.
- Fixed `editingActionId` reset when returning to action selection and key recorder listener cleanup on `Escape`.
- Fixed DOM reordering after moving macro actions with keyboard.
- Fixed active profile sync/race on save and aligned default jiggler and tray settings with saved config.
- Fixed jiggler preview resize observer loop.
- Fixed running Start button label being overwritten on translation refresh and persisted selected language before drawer reload.
- Fixed batch edit insertion ordering (`sort_by_key`).

## Localization & Accessibility

- Localized drawer Back button, Window Transparency setting, snow toggle tooltip, hotkey conflict tooltip, `uinput` permission statuses, font download/import notifications, macro quick-add drag hints, and completion notifications across all 9 languages.
- Added untranslated badge indicator and hardened modal listeners.
- Added dialog focus management, keyboard navigation, Escape handling, and context menu support in text inputs.

## Web, Packaging & Docs

- Added **AUR** package (`fluautoclicker`) info to `README.md` and release template.
- Added **GitHub Pages** landing page with live preview, i18n, changelog view, release auto-detect, and interactive CPS test.
- Updated `README.md` banner, added 2x2 theme showcase (`Dark`, `Acrylic`, `AMOLED`, `Light`), and simplified `docs/roadmap.md`.
- Added maintenance scripts documentation (`scripts/README.md`).
- Relicensed the project under **GPL-3.0-or-later**.
- Added `workflow_dispatch` with automatic version tagging in release workflow and updated default release banner.

## Under the hood & Dependencies

- Split backend commands module and unified `uinput`, state, semver, query, and event-bus helpers.
- Cached autostart state and removed dead helpers/events (`record_local_macro_event`) and duplicate `vite.config.ts`.
- Switched icons to `lucide-static` package instead of vendored font files.
- Added gitleaks scanning, Node.js 22 in CI workflows, non-Windows `taplo` guard, and raised gzip bundle budget to `250 KiB`.
- Migrated `evdev` to `0.13.2` and Wayland portal hotkeys to `zbus 6.6.0`.
- Updated dependencies and resolved security advisories (`cookie`, `serde_json`, `url`, `tauri 2.13.0`, `tokio 1.54.2`, `serde 1.0.230`, `vite 8.4.2`, `eslint 10.17.0`, `typescript-eslint 8.75.0`, `lucide-static 1.90.0`, and GitHub Actions).

## Notes

- **AMOLED**, **Light**, and **Acrylic** themes remain marked as beta/experimental while polish continues.
- **Window Transparency** uses native OS transparency on Windows and a CSS webview fallback on Linux/macOS.
- On Linux, mouse and keyboard automation requires writable `/dev/uinput` (in-app prompt or persistent udev rule).
- On Arch Linux, FluAutoClicker is available on the [AUR](https://aur.archlinux.org/packages/fluautoclicker) (`yay -S fluautoclicker` / `paru -S fluautoclicker`).
- Nightly builds are automated from `next` and may break at any time; use beta releases for daily use.
