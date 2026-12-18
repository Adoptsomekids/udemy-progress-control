# Project Context & Session History: Udemy Progress Control

## Goal & Overview
- **Project Name**: `udemy-progress-control`
- **Owner**: `Adoptsomekids`
- **Purpose**: A secure, standalone Tampermonkey userscript for Google Chrome (and other browsers) that allows users to batch check/uncheck Udemy lectures at the section level or course level.
- **Problem Solved**: Addresses a recurring Udemy bug where course progress fails to mark lectures completed, and eliminates the manual effort of expanding and checking dozens of lessons one by one.
- **Design Philosophy**: Replace legacy, brittle third-party scripts (which used risky hardcoded DOM indexes like `childNodes[2].childNodes[0]...`) with clean, secure, throttled, mutation-observer backed vanilla JavaScript.

## Architecture & File Structure
```
/Users/emilio-ibm/Documents/MOD/BOB/Adopt/udemy-progress-control/
├── .gitignore
├── package.json
├── README.md
├── CHAT_CONTEXT.md
└── udemy-progress-control.user.js
```

## Key Technical Details
1. **Tampermonkey Metadata**:
   - `@match https://www.udemy.com/course/*`
   - `@match https://*.udemy.com/course/*` (Supports Udemy Business, e.g. `ibm-learning.udemy.com`)
   - `@match https://udemy.com/course/*`
   - `@grant none` (no elevated privileges needed, strictly sandboxed in page context)
   - `@run-at document-idle`
2. **DOM Selectors & Fallbacks**:
   - Course sidebar container: `section[data-purpose="sidebar"]`, `#ct-sidebar-scroll-container`, `div[data-purpose="curriculum-section-container"]`
   - Section containers: `div[data-purpose^="section-panel-"]`, `div[data-purpose="section-panel"]`, `div[class*="section--section-panel"]`
   - Section accordion toggle buttons: `button[aria-expanded]`, `button[data-purpose*="section-title"]`
   - Lesson checkboxes: `input[type="checkbox"]` inside section elements
3. **Video Fast-Forward & Completion Engine (v3.1.0)**:
   - Zero-lag Performance Optimization: debounced MutationObserver (`scheduleAttachControls`, 300ms) with targeted sidebar root scoping, and instant early-exit dialog checks to eliminate 100% CPU lockups.
   - State-Machine Progression Loop: explicit verification of current lecture ID, media readiness (`waitForMediaReady`), video seeking, "Up next" overlay click, and next lecture navigation.
   - Real-Time Sniffer HUD (`#upc-hud-logs`): in-page terminal box showing live event logs, lecture IDs, durations, seek operations, and navigation events in real time.
   - Seamless "Up next" Autoplay Button Clicker (`clickUpNextOverlayButton`): intercepts the circular countdown play overlay at the end of every video and clicks it instantly to transition immediately to the next video without waiting.
   - Multi-phase lecture navigation fallback (`navigateToLecture`): checks Up Next overlay $\rightarrow$ player bottom bar $\rightarrow$ sidebar link/URL redirection.
   - Auto-resume via `sessionStorage` (`upc_auto_running`) to survive and continue across any page navigations or refreshes.
   - Scopes section expansion strictly within `#ct-sidebar-scroll-container` / curriculum container.
   - Automatically re-activates "Course content" tab if active tab drifts.
   - Targets HTML5 `<video>` element on the page, jumps `video.currentTime` to `(video.duration - 1.0s)`, and plays at 2x speed for the final second.
   - Triggers Udemy's native completion event and backend analytics beacon naturally, bypassing checkbox restrictions.
   - Auto-dismisses course review/rating popups AND "Check your skills" assessment banners (`dismissModalsAndBanners`).
   - Advances sequentially across the course from current lecture to the end using URL ID indexing and direct SPA navigation.
   - Strict single-mount enforcement eliminates duplicate buttons.
   - Includes real-time status feedback (`[5/42] Intro to LLMs...`) and an instant red `⏹ Stop` cancel button.
4. **SPA & React Re-render Handling**:
   - `MutationObserver` watches DOM changes to dynamically inject control buttons when the sidebar loads or updates during route changes.
5. **UI & UX**:
   - Injected buttons styled with Udemy brand colors (`#a435f0` primary, subtle border secondary).
   - Real-time status text badge (`Completing section 1/12...`, `Done!`).
   - Button disabling while operations are running to prevent race conditions.

## Git & Repository Settings
- **Local Git Identity**:
  - `user.name`: `Adoptsomekids`
  - `user.email`: `emiliogiacomog@gmail.com`
- **Remote**: `https://github.com/Adoptsomekids/udemy-progress-control.git`
- **Default Branch**: `main`

## Current Status
- Project scaffolded at `/Users/emilio-ibm/Documents/MOD/BOB/Adopt/udemy-progress-control`.
- Added wildcard `@match` support for Udemy Business / organization subdomains (`ibm-learning.udemy.com`).
- Version 3.1.0: Optimized CPU usage with debounced MutationObserver (300ms), scoped sidebar node observing, and fast-exit modal querying.
- Pushed to GitHub remote repository (`v3.1.0`).
