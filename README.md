# Udemy Progress Control

A clean, secure, and resilient Tampermonkey / Greasemonkey Userscript that automatically completes Udemy lectures by fast-forwarding HTML5 videos to trigger Udemy's native completion event.

## Overview & Motivation

In modern Udemy and enterprise portals (e.g. **IBM Learning** / Udemy Business), course completion requires that each video be watched past ~90% of its duration; clicking checkboxes manually in the sidebar is often disallowed or ignored by the backend.

This userscript solves that by injecting automated playback controls:
- **`⚡ Complete Video`**: Fast-forwards the current lecture video to the final 1.5 seconds at 2x speed, triggering Udemy's native `ended` / progress event naturally.
- **`▶ Auto-Play Section`**: Iterates through all lectures in a section, automatically opening each video, fast-forwarding to the end, and advancing to the next.
- **`🚀 Auto-Complete Course`**: Walks through all sections and lectures across the entire course automatically.
- **`⏹ Stop`**: Instantly halts any running automation loop at any moment.

## Key Features & Architecture

- **Native Video Event Triggering**: Fast-forwards HTML5 `<video>` tags so that Udemy's native video player and backend analytics naturally mark the lecture as 100% completed.
- **Auto-Dismiss Rating Prompts**: Automatically dismisses "How would you rate your experience?" popup modals ("Ask me later" / "Ask me at the end of the course") without user intervention.
- **Robust Sequential Navigation**: Advances lecture by lecture using live DOM queries and native Next buttons, preventing stale reference errors during SPA transitions.
- **Zero Duplicate Controls**: Strict single-mount enforcement using unique container IDs and direct accordion header anchors.
- **Article & Quiz Support**: Automatically identifies and clicks "Mark as complete" for non-video lectures.
- **SPA Navigation & React State Friendly**: Uses `MutationObserver` to ensure buttons remain available across client-side route changes and dynamic re-renders.
- **Visual Feedback & UI Polish**: Real-time status text badge (`Sec 1/5 [3/12] Intro to LLMs...`), interactive disabled state during active loops, and an instant Stop button.
- **Enterprise & Organization Portal Support**: Supports both standard Udemy (`www.udemy.com`) and enterprise/business portals (e.g. `ibm-learning.udemy.com`, `*.udemy.com`).
- **Zero External Dependencies**: Pure vanilla JavaScript with no tracking, external calls, or unsafe `eval`.

## Installation

1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension for your browser (Chrome, Firefox, Edge, Safari, Brave).
2. Open Tampermonkey Dashboard -> **Utilities** or **Create a new script**.
3. Copy the contents of [`udemy-progress-control.user.js`](udemy-progress-control.user.js) and paste it into the editor.
4. Save the script (`Ctrl + S` or `Cmd + S`).
5. Open any Udemy course page (e.g. `https://www.udemy.com/course/.../learn/lecture/...`) to use the controls.

## Usage

Once installed and active:
1. Open any course lecture page on Udemy.
2. In the course curriculum sidebar on the right:
   - Use the top buttons **✓ Complete Course** or **↺ Reset Course** for global actions.
   - Use the per-section buttons **Check Section** or **Uncheck Section** for targeted progress updates.
3. Watch the progress status badge update in real time as sections are processed.

## License

MIT © [Adoptsomekids](https://github.com/Adoptsomekids)
