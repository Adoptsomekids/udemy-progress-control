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
3. **Throttled Batch Clicks & React 18 Event Dispatch**:
   - 220ms delay between checkbox clicks gives Udemy's backend progress API and React state time to complete in-flight sync requests.
   - Accordion expansion check fixed using `aria-expanded` and layout height verification to ensure collapsed sections are properly expanded and rendered before searching for lecture checkboxes.
   - Dispatches full pointer/mouse/click/change events on inputs/labels to ensure React 18 synthetic event system catches the state change.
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
- Version 1.2.0: Fixed React 18 synthetic event dispatch, section expansion detection (`aria-expanded`), and increased API throttling delay (220ms per lecture + 300ms accordion expansion).
- Pushed to GitHub remote repository (`v1.2.0`).
