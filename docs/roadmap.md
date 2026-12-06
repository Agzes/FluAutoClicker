# Roadmap

Major directions for FluAutoClicker...

## Next

- Window targeting.
- Engine failure recovery dialog.

## Macros

- Conditions, branches, loops, and variables.
- Library of named macros.
- Timeline view.
- Cleanup and normalization of recorded movement and pauses.
- Parallel branches and dry-run mode.

## Interface

- Status overlay.
- Onboarding and hotkey overview with conflict detection.
- Region picker, themes, zoom, and transparency.
- Full keyboard navigation and accessibility.

## System and input

- Wayland: recording, hotkeys, input. ([ref 1: (AntiAFK-RBX-Sober docs)](https://github.com/Agzes/AntiAFK-RBX-Sober/blob/main/docs/README.md), [ref 2: (AntiAFK-RBX-Sober code)](https://github.com/Agzes/AntiAFK-RBX-Sober/tree/main/src/inputs))
- Input backend selection with automatic fallback.
- Arbitrary key combinations, keyboard recording, and text typing.
- Profiles: folders, favorites, per-profile hotkeys, focus trigger, and import diff preview.

## Localization and updates

- Translated errors, RTL, and community translations.
- Full auto-update over stable / beta / nightly channels (security-first, only with manual approval).
- Flatpak, Winget, maybe other...

## Quality

- Diagnostics page with log viewer and issue report export.
- Frontend tests, macro playback tests, migration checks, and CPS accuracy benchmarks.
- Performance optimization for large macros and high-speed playback.
