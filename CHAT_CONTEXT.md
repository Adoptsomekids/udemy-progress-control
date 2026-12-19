# Project Context & Session History: Udemy Progress Control

## Goal & Overview
- **Project Name**: `udemy-progress-control`
- **Owner / Author**: `Adoptsomekids` (Personal GitHub account)
- **Local Path**: `/Users/emilio-ibm/Documents/MOD/BOB/Adopt/udemy-progress-control/`
- **Remote Repository**: `https://github.com/Adoptsomekids/udemy-progress-control.git`
- **Default Branch**: `main`
- **Personal Git Identity**:
  - `user.name`: `Adoptsomekids`
  - `user.email`: `emiliogiacomog@gmail.com`
- **Token Location**: `PERSONALGHTOKEN` in `/Users/emilio-ibm/Documents/logs copy.txt`

## Purpose & Problem Statement
- **Core Purpose**: A high-performance, standalone Tampermonkey / Greasemonkey userscript that automatically marks Udemy lectures as completed and provides automated section and course playback progression.
- **Problem Solved**:
  - Udemy courses (especially enterprise portals like **IBM Learning** / `ibm-learning.udemy.com`) require videos to be watched past ~90% before marking them completed; checking checkboxes manually is often ignored by the backend or restricted.
  - Eliminates the manual effort of manually fast-forwarding, opening hundreds of collapsible sections, and clicking "Up next" across large courses.
- **Design Philosophy**: Replace fragile third-party scripts (which used brittle DOM indexes like `childNodes[2].childNodes[0]...` and caused tab/menu pollution) with a clean, state-machine driven, throttled, mutation-observer backed vanilla JavaScript engine with live diagnostic HUD.

## Architecture & Project Structure
```
/Users/emilio-ibm/Documents/MOD/BOB/Adopt/udemy-progress-control/
├── .gitignore                      # Git ignore file (.DS_Store, node_modules, logs)
├── package.json                    # Minimal package metadata & test scripts
├── README.md                       # Comprehensive user guide & installation instructions
├── CHAT_CONTEXT.md                 # Complete project context, architecture, and bugfix history
└── udemy-progress-control.user.js   # Production Tampermonkey userscript (v5.3.0)
```

## Key Technical Specifications & Metadata
1. **Tampermonkey Header**:
   - `@name Udemy Progress Control`
   - `@namespace https://github.com/Adoptsomekids/udemy-progress-control`
   - `@version 5.3.0`
   - `@match https://www.udemy.com/course/*`
   - `@match https://*.udemy.com/course/*` (Supports all enterprise subdomains e.g. `ibm-learning.udemy.com`)
   - `@match https://udemy.com/course/*`
   - `@grant none` (strictly sandboxed in page context without elevated privilege requirements)
   - `@run-at document-idle`

2. **DOM Selectors & DOM Anatomy**:
   - **Video Player**: `video`, `.vjs-tech`, `div[data-purpose="video-player"] video`
   - **Up Next Autoplay Overlay**: `div[data-purpose="up-next"] button`, `div[class*="up-next"] button`, circular play icon inside end-screen overlays.
   - **Player Bottom Bar Next Item**:
     - `button[data-purpose="go-to-next-item"]`
     - `button[data-purpose="next-lecture-button"]`
     - `a[data-purpose="go-to-next-item"]`
     - `button[data-purpose="next-item"]`
   - **Curriculum Sidebar Container**:
     - `#ct-sidebar-scroll-container`
     - `div[data-purpose="curriculum-section-container"]`
     - `section[data-purpose="sidebar"]`
   - **Section Accordion Toggle Headers**:
     - `button[aria-expanded][id^="accordion-panel-title-"]`
     - `button[data-purpose*="section-title"]`
   - **Lecture Links in Sidebar**:
     - `a[href*="/lecture/"]`
     - `a[data-purpose="item-title"]`
     - `div[data-purpose*="curriculum-item"]`

## Comprehensive Bug Resolution History

### v1.0.0 $\rightarrow$ v1.1.0: Enterprise Domain Support
- Added `@match https://*.udemy.com/course/*` to support organization/enterprise portals like `ibm-learning.udemy.com`.

### v1.2.0 $\rightarrow$ v1.3.0: React Event Delegation & Pacing
- Fixed section expansion check by explicitly evaluating `aria-expanded="true"`.
- Resolved double-click cancellation when targeting `<label>` elements; switched to direct `<input>` targeting and React prototype value setters.

### v2.0.0 $\rightarrow$ v2.1.0: Video Fast-Forward Engine & Modal Disarmer
- Re-architected engine around HTML5 `<video>` fast-forwarding (`video.currentTime = duration - 1.0s`, `playbackRate = 2.0`, `muted = true`).
- Implemented `dismissModalsAndBanners()` to automatically close rating popups ("How would you rate your experience?").
- Fixed duplicate button mounting using strict container IDs (`#upc-course-controls-bar`).

### v2.2.0 $\rightarrow$ v2.5.0: Up Next Overlay & Live DOM Indexing
- Intercepted the circular countdown "Up next" autoplay overlay screen (`clickUpNextOverlayButton()`) to bypass the 10-second wait between videos.
- Eliminated global selector click pollution by scoping accordion expansion strictly inside `#ct-sidebar-scroll-container`.

### v3.0.0 $\rightarrow$ v3.4.0: State Machine, Sniffer HUD & CPU Optimization
- Added real-time in-page diagnostic terminal (`#upc-hud-logs`) to monitor events live.
- Fixed 100% CPU thrashing by introducing debounced mutation observation (`scheduleAttachControls`, 300ms) and fast-exit modal checks.
- Eliminated accidental clicks on the 3-dots course menu and theater/expanded view by replacing wildcard selectors with strict exact attribute matches.

### v4.0.0: Deep Up Next Detection & SessionStorage Navigation Persistence
- **State Recovery**: Saves `upc_auto_running` state to `sessionStorage` so that when route transitions or page reloads occur, the script automatically resumes execution after 1.8 seconds.
- **Multi-Layer React Event Bubbling**: Dispatches `mouseover` $\rightarrow$ `mousedown` $\rightarrow$ `click` $\rightarrow$ `mouseup` across the link, its title element, and container to trigger React Router navigation smoothly.

### v5.0.0: Continuous Video Watcher Engine (Zero Jitter & Scroll Free)
- **Decoupled from Sidebar DOM**: Replaced all sidebar accordion expanding and DOM link scrolling with a continuous HTML5 video watcher loop.
- **Direct Video Player Pipeline**: Directly fast-forwards the active `<video>` player, waits for completion, triggers the Up Next or Next Item buttons, and watches for video duration/ID changes to proceed seamlessly.

### v5.1.0: Instant Up Next Overlay Autoplay Clicker (Eliminated Countdown Wait)
- **Aggressive 80ms Polling Loop**: Instead of waiting for Udemy's 5–10s countdown to expire, polls every 80ms the moment video completion is reached.
- **Multi-Event React Synthetic Triggers**: Dispatches `pointerdown` $\rightarrow$ `mousedown` $\rightarrow$ `focus` $\rightarrow$ `click` $\rightarrow$ `mouseup` $\rightarrow$ `pointerup` on the circular play button or overlay action.
- **Expanded Selector Matchers**: Covers `button[data-purpose*="play-next"]`, `button[data-purpose="up-next-play"]`, `button[aria-label*="Siguiente" i]`, end-screen containers, and control bar next items.

### v5.2.0: Strict Next-Item Navigation (Prevented Unpause Replay Glitch)
- **Disarmed Video Canvas & Play Toggle Selectors**: Removed generic `play-button`, `aria-label="Reproducir"`, and `<video>` canvas fallback clicks that previously caused the finished video to unpause and replay instead of navigating to the next lecture.
- **Prioritized Player Control Bar Navigation**: Clicks `button[data-purpose="go-to-next-item"]` / `button[data-purpose="next-lecture-button"]` directly, triggering instantaneous clean navigation.

### v5.3.0: Guaranteed 3-Tier Next Navigation (Removed offsetParent & Fragile Text Matches)
- **Removed `offsetParent !== null` Check**: Allowed synthetic clicks on player control bar next buttons even when controls are auto-hidden by Udemy's player.
- **Eliminated Fragile Text Match Fallback**: Replaced text searches (which previously clicked unrelated container buttons) with deterministic sequential sidebar link detection (`getSidebarLectureLinks()`).
- **Direct URL Fallback**: If React route transition is stuck for >3s, automatically navigates via `window.location.href` to the next lecture URL with `sessionStorage` state persistence.

## Controls & Usage in Browser
1. **`⚡ Complete Video`**: Seeks the currently active video to the final second and triggers completion.
2. **`▶ Auto-Play Section`**: Iterates through all lectures of that specific section.
3. **`🚀 Auto-Complete Course`**: Walks through all sections and lectures across the entire course automatically.
4. **`⏹ Stop`**: Immediately pauses automation, clears `sessionStorage`, and resets UI state.
5. **HUD Console**: Expandable green terminal log right below controls showing exact real-time operations.
