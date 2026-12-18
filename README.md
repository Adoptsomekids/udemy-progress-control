# Udemy Progress Control

A clean, secure, and resilient Tampermonkey / Greasemonkey Userscript that allows you to easily mark or unmark completed lectures across individual sections or an entire Udemy course.

## Overview & Motivation

Udemy's course player occasionally experiences bugs where completed lessons fail to be marked properly or state gets out of sync. Manually clicking through dozens or hundreds of lessons across multiple collapsible sections is tedious.

This userscript injects intuitive controls into the course sidebar, allowing you to:
- **✓ Complete Course**: Expand and mark all lectures as completed across every section.
- **↺ Reset Course**: Reset and uncheck all lectures across the entire course.
- **Check Section / Uncheck Section**: Toggle progress for individual sections directly.

## Key Improvements Over Legacy Scripts

- **Resilient DOM Handling**: Avoids brittle hardcoded child node traversal (`childNodes[2].childNodes[0]...`) by using dynamic semantic selectors and fallback strategies.
- **SPA Navigation & React State Friendly**: Uses `MutationObserver` to ensure buttons remain available even after client-side route changes and dynamic re-renders.
- **Throttled Action Execution**: Dispatches clicks with staggered timing (75ms delay) to prevent dropped API requests and race conditions on Udemy's backend.
- **Visual Feedback & UI Polish**: Integrates with Udemy's purple/grey theme, displays real-time progress status badges, and disables buttons during ongoing operations to avoid duplicate requests.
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
