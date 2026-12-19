// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      5.3.0
// @description  Automates complete Udemy course progression via continuous video fast-forwarding, instant Up Next triggering, and zero scroll jumping.
// @author       Adoptsomekids
// @match        https://www.udemy.com/course/*
// @match        https://*.udemy.com/course/*
// @match        https://udemy.com/course/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=udemy.com
// @grant        none
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    const CONFIG = {
        videoSeekMarginSec: 1.0,   // Seek to (duration - 1.0s) to trigger completion
        videoPlaybackSpeed: 2.0,   // Play at 2x for the final moment
        pageLoadTimeoutMs: 10000,  // Max time to wait for a lecture video to load
        pollIntervalMs: 200,
        btnClassPrefix: 'upc-btn',
    };

    let isAutoRunning = false;
    let attachDebounceTimer = null;
    const logBuffer = [];

    /**
     * Diagnostic logger that outputs to console and in-page HUD.
     */
    function log(msg) {
        const time = new Date().toLocaleTimeString();
        const formatted = `[${time}] ${msg}`;
        console.log(`[Udemy Progress Control] ${msg}`);
        logBuffer.push(formatted);
        if (logBuffer.length > 50) logBuffer.shift();

        const hudLog = document.getElementById('upc-hud-logs');
        if (hudLog) {
            hudLog.textContent = logBuffer.slice(-8).join('\n');
            hudLog.scrollTop = hudLog.scrollHeight;
        }
    }

    /**
     * Injects base styles and diagnostic HUD styles.
     */
    function injectStyles() {
        if (document.getElementById('upc-custom-styles')) return;

        const style = document.createElement('style');
        style.id = 'upc-custom-styles';
        style.textContent = `
            .upc-btn-group {
                display: flex;
                gap: 6px;
                margin: 4px 0;
                align-items: center;
                flex-wrap: wrap;
            }
            .upc-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                padding: 4px 10px;
                border-radius: 4px;
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                border: 1px solid transparent;
                transition: background-color 0.15s ease, opacity 0.15s ease, transform 0.05s ease;
                user-select: none;
                line-height: 1.4;
            }
            .upc-btn:active {
                transform: scale(0.97);
            }
            .upc-btn-primary {
                background-color: #a435f0;
                color: #ffffff;
                border-color: #a435f0;
            }
            .upc-btn-primary:hover {
                background-color: #8710d8;
            }
            .upc-btn-secondary {
                background-color: transparent;
                color: #2d2f31;
                border-color: #6a6f73;
            }
            .upc-btn-secondary:hover {
                background-color: rgba(0, 0, 0, 0.05);
            }
            .upc-btn-stop {
                background-color: #dc2626;
                color: #ffffff;
                border-color: #dc2626;
            }
            .upc-btn-stop:hover {
                background-color: #b91c1c;
            }
            .upc-btn-disabled {
                opacity: 0.55;
                pointer-events: none;
                cursor: not-allowed;
            }
            .upc-status-badge {
                font-size: 11px;
                font-weight: 600;
                color: #2d2f31;
                margin-left: 4px;
            }
            #upc-hud-logs {
                font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
                font-size: 10px;
                line-height: 1.3;
                background: #1e1e24;
                color: #4ade80;
                padding: 6px 8px;
                border-radius: 4px;
                max-height: 85px;
                overflow-y: auto;
                white-space: pre-wrap;
                margin-top: 6px;
                display: none;
            }
        `;
        document.head.appendChild(style);
    }

    /**
     * Async sleep helper.
     */
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /**
     * Extracts current lecture ID from URL path.
     */
    function getCurrentLectureId() {
        const match = window.location.pathname.match(/\/lecture\/(\d+)/);
        return match ? match[1] : null;
    }

    /**
     * Ultra-fast targeted dismiss for rating modals and banners.
     */
    function dismissModalsAndBanners() {
        const activeDialog = document.querySelector('div[class*="modal"], div[class*="banner"], div[data-purpose*="modal"], [data-purpose*="banner"]');
        if (!activeDialog) return false;

        const buttons = Array.from(activeDialog.querySelectorAll('button, a'));
        for (const btn of buttons) {
            const text = btn.textContent?.trim().toLowerCase() || '';
            if (
                text.includes('ask me later') ||
                text.includes('ask me at the end') ||
                text.includes('pregúntame más tarde') ||
                text.includes('pregúntame al final') ||
                text === 'dismiss' ||
                text === 'descartar'
            ) {
                log('Dismissed popup/banner.');
                btn.click();
                return true;
            }
        }

        const closeBtn = activeDialog.querySelector('button[aria-label*="close" i], button[data-purpose*="cancel"], button[data-purpose="dont-ask-again"]');
        if (closeBtn) {
            closeBtn.click();
            return true;
        }

        return false;
    }

    /**
     * Deep click helper that dispatches pointer, mouse, and native click events to satisfy React synthetic listeners.
     */
    function triggerDeepClick(element) {
        if (!element) return;
        try {
            element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            element.focus();
            element.click();
            element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
            element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
        } catch {
            element.click();
        }
    }

    /**
     * Helper to retrieve all unique sequential lecture links present in the sidebar DOM.
     */
    function getSidebarLectureLinks() {
        const links = Array.from(document.querySelectorAll('a[href*="/lecture/"]'));
        const unique = [];
        const seen = new Set();
        for (const a of links) {
            const m = a.href.match(/\/lecture\/(\d+)/);
            if (m && !seen.has(m[1])) {
                seen.add(m[1]);
                unique.push({ id: m[1], href: a.href, element: a });
            }
        }
        return unique;
    }

    /**
     * Triggers the next lecture instantly by targeting native player controls,
     * overlay action buttons, or sequential sidebar links (100% deterministic).
     */
    function clickAnyNextTrigger() {
        // Priority 1: Native player navigation "Go to next item" button (present in all Udemy player skins)
        const playerNextSelectors = [
            'button[data-purpose="go-to-next-item"]',
            'a[data-purpose="go-to-next-item"]',
            'button[data-purpose="next-lecture-button"]',
            'a[data-purpose="next-lecture-button"]',
            'button[data-purpose="next-item"]',
            'a[data-purpose="next-item"]',
            'button[aria-label*="Next item" i]',
            'button[aria-label*="Next lecture" i]',
            'button[aria-label*="Siguiente lección" i]',
            'button[aria-label*="Siguiente elemento" i]',
        ];

        for (const sel of playerNextSelectors) {
            const btn = document.querySelector(sel);
            if (btn && !btn.disabled) {
                log(`⚡ Triggered player next item (${sel})`);
                triggerDeepClick(btn);
                return true;
            }
        }

        // Priority 2: Explicit "Up Next" / End-screen overlay play CTA buttons
        const upNextSelectors = [
            'button[data-purpose="play-next-button"]',
            'button[data-purpose="up-next-play-button"]',
            'button[data-purpose="up-next-cta"]',
            'button[data-purpose*="play-next"]',
            'button[data-purpose*="up-next"]',
            'a[data-purpose*="up-next"]',
            'div[data-purpose="up-next"] button:not([class*="cancel"])',
            'div[class*="up-next"] button:not([class*="cancel"])',
            'div[class*="end-screen"] button:not([class*="cancel"])',
            'div[class*="autoplay"] button:not([class*="cancel"])',
            'button[aria-label*="Play next" i]',
            'button[aria-label*="Reproducir siguiente" i]',
            'button[aria-label*="Siguiente" i]',
        ];

        for (const sel of upNextSelectors) {
            const btn = document.querySelector(sel);
            if (btn && !btn.disabled) {
                const label = (btn.textContent || btn.getAttribute('aria-label') || '').toLowerCase();
                const purpose = (btn.getAttribute('data-purpose') || '').toLowerCase();
                if (purpose === 'play-button' || purpose === 'pause-button') continue;
                if (!label.includes('cancel') && !label.includes('cancelar')) {
                    log(`⚡ Instant Up Next overlay trigger: ${sel}`);
                    triggerDeepClick(btn);
                    return true;
                }
            }
        }

        // Priority 3: Direct React click on the next sequential lecture link in the sidebar
        const currentId = getCurrentLectureId();
        if (currentId) {
            const sidebarLectures = getSidebarLectureLinks();
            const curIdx = sidebarLectures.findIndex((l) => l.id === currentId);
            if (curIdx !== -1 && curIdx + 1 < sidebarLectures.length) {
                const nextItem = sidebarLectures[curIdx + 1];
                log(`⚡ Triggered next sidebar lecture link (ID: ${nextItem.id})`);
                triggerDeepClick(nextItem.element);
                return true;
            }
        }

        return false;
    }

    /**
     * Updates status badge text across all control panels.
     */
    function updateStatus(text) {
        document.querySelectorAll('.upc-status-badge').forEach((badge) => {
            badge.textContent = text;
        });
    }

    /**
     * Toggles UI state between busy (running) and idle.
     */
    function setRunningState(running, statusText = '') {
        isAutoRunning = running;
        updateStatus(statusText);

        const stopBtns = document.querySelectorAll('.upc-btn-stop');
        stopBtns.forEach((btn) => {
            btn.style.display = running ? 'inline-flex' : 'none';
        });

        const hudLog = document.getElementById('upc-hud-logs');
        if (hudLog) {
            hudLog.style.display = running ? 'block' : 'none';
        }

        const actionBtns = document.querySelectorAll(`.${CONFIG.btnClassPrefix}:not(.upc-btn-stop)`);
        actionBtns.forEach((btn) => {
            if (running) {
                btn.classList.add('upc-btn-disabled');
            } else {
                btn.classList.remove('upc-btn-disabled');
            }
        });
    }

    /**
     * Creates a reusable button element.
     */
    function createButton(text, btnClass, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `${CONFIG.btnClassPrefix} ${btnClass}`;
        btn.textContent = text;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick(btn);
        });
        return btn;
    }

    /**
     * Finds the HTML5 video element on the current lecture page.
     */
    function getVideoElement() {
        return document.querySelector('video') || document.querySelector('.vjs-tech');
    }

    /**
     * Waits for an active HTML5 video or article element to be loaded.
     */
    function waitForActiveVideo(timeoutMs = CONFIG.pageLoadTimeoutMs) {
        return new Promise((resolve) => {
            const start = Date.now();
            const interval = setInterval(() => {
                dismissModalsAndBanners();

                const video = getVideoElement();
                if (video && video.duration && !isNaN(video.duration) && video.duration > 0) {
                    clearInterval(interval);
                    resolve(video);
                    return;
                }

                // If non-video item (quiz / article), check for content
                const nonVideoContent = document.querySelector('div[data-purpose="article-viewer"], button[data-purpose*="complete"]');
                if (nonVideoContent) {
                    clearInterval(interval);
                    resolve(null);
                    return;
                }

                if (Date.now() - start > timeoutMs) {
                    clearInterval(interval);
                    resolve(getVideoElement());
                }
            }, CONFIG.pollIntervalMs);
        });
    }

    /**
     * Fast-forwards the current lecture video to the end to trigger native completion.
     */
    async function completeCurrentLecture() {
        dismissModalsAndBanners();
        updateStatus('⚡ Seeking video...');

        const video = await waitForActiveVideo(4000);

        if (video && video.duration && !isNaN(video.duration) && video.duration > 0) {
            if (video.ended || video.currentTime >= video.duration - CONFIG.videoSeekMarginSec) {
                log(`Video already at end (${video.currentTime.toFixed(1)}s / ${video.duration.toFixed(1)}s).`);
                await sleep(300);
                updateStatus('✓ Video completed!');
                return true;
            }

            const targetTime = Math.max(0, video.duration - CONFIG.videoSeekMarginSec);
            log(`Fast-forwarding to ${targetTime.toFixed(1)}s / ${video.duration.toFixed(1)}s`);

            video.currentTime = targetTime;
            video.playbackRate = CONFIG.videoPlaybackSpeed;
            video.muted = true;

            try {
                await video.play();
            } catch (err) {
                log(`Play notice: ${err.message}`);
            }

            let waited = 0;
            while (waited < 2500) {
                if (video.ended || video.currentTime >= video.duration - 0.2) {
                    break;
                }
                await sleep(150);
                waited += 150;
            }

            await sleep(300);
            dismissModalsAndBanners();
            updateStatus('✓ Video completed!');
            return true;
        }

        // Non-video lecture: click Mark as Complete
        const markCompleteBtn = document.querySelector('button[data-purpose="mark-as-complete"], button[data-purpose*="complete"]');
        if (markCompleteBtn) {
            log('Clicking mark-as-complete button for article/quiz');
            markCompleteBtn.click();
            await sleep(600);
            updateStatus('✓ Item completed!');
            return true;
        }

        return false;
    }

    /**
     * Continuous video fast-forward engine that steps through the course automatically.
     */
    async function runContinuousProgressionLoop(maxSteps = 500) {
        sessionStorage.setItem('upc_auto_running', 'course');
        setRunningState(true, '🚀 Starting auto-complete...');
        log('--- Continuous Video Progression Started ---');

        let step = 1;

        try {
            while (isAutoRunning && step <= maxSteps) {
                dismissModalsAndBanners();

                // 1. Wait for video element
                const video = await waitForActiveVideo(8000);
                if (!isAutoRunning && sessionStorage.getItem('upc_auto_running') !== 'course') break;

                const currentId = getCurrentLectureId() || `Step ${step}`;

                if (video && video.duration && !isNaN(video.duration) && video.duration > 0) {
                    const duration = video.duration;
                    log(`\n[Lecture Step ${step}] (ID: ${currentId}) Duration: ${duration.toFixed(1)}s`);
                    setRunningState(true, `[Lecture ${step}] Fast-forwarding (${duration.toFixed(0)}s)...`);

                    // 2. Fast forward video to final second
                    const targetTime = Math.max(0, duration - CONFIG.videoSeekMarginSec);
                    video.currentTime = targetTime;
                    video.playbackRate = CONFIG.videoPlaybackSpeed;
                    video.muted = true;

                    try {
                        await video.play();
                    } catch (err) {
                        log(`Play trigger: ${err.message}`);
                    }

                    // 3. Wait for video to finish / trigger ended event
                    let waitTime = 0;
                    while (isAutoRunning && waitTime < 2500 && !video.ended && video.currentTime < duration - 0.2) {
                        await sleep(100);
                        waitTime += 100;
                    }

                    dismissModalsAndBanners();
                    log(`[Lecture ${step}] Completed! Fast-clicking "Up next" / Next lecture...`);

                    // 4. High-frequency aggressive polling loop (every 80ms) to click Up Next the exact millisecond it appears
                    let clickedNext = false;
                    let clickPollCount = 0;
                    while (isAutoRunning && clickPollCount < 35) {
                        dismissModalsAndBanners();
                        if (clickAnyNextTrigger()) {
                            clickedNext = true;
                            break;
                        }
                        await sleep(80);
                        clickPollCount++;
                    }

                    if (!clickedNext) {
                        clickAnyNextTrigger();
                    }

                    // 5. Wait for the new video to load
                    const prevId = currentId;
                    const prevDuration = duration;
                    log('Waiting for next lecture to load...');

                    let navWait = 0;
                    let nextLoaded = false;
                    while (isAutoRunning && navWait < 10000) {
                        dismissModalsAndBanners();
                        await sleep(200);
                        navWait += 200;

                        const newId = getCurrentLectureId();
                        const newVid = getVideoElement();
                        const newDuration = newVid?.duration || 0;

                        if ((newId && newId !== prevId) || (newDuration > 0 && Math.abs(newDuration - prevDuration) > 1)) {
                            log(`✓ Next lecture loaded (ID: ${newId || 'new'}).`);
                            nextLoaded = true;
                            break;
                        }

                        // Re-trigger click rapidly if still on end screen
                        if (navWait % 400 === 0) {
                            clickAnyNextTrigger();
                        }

                        // Ultimate fallback: direct hard URL navigation to next lecture if SPA state hung
                        if (navWait >= 3000 && navWait % 1200 === 0) {
                            const curLectureId = getCurrentLectureId();
                            if (curLectureId) {
                                const allLectures = getSidebarLectureLinks();
                                const idx = allLectures.findIndex((item) => item.id === curLectureId);
                                if (idx !== -1 && idx + 1 < allLectures.length) {
                                    const nextHref = allLectures[idx + 1].href;
                                    log(`⚡ Direct fallback navigation to next lecture URL: ${nextHref}`);
                                    sessionStorage.setItem('upc_auto_running', 'course');
                                    window.location.href = nextHref;
                                    break;
                                }
                            }
                        }
                    }

                    if (!nextLoaded && navWait >= 10000) {
                        log('🎉 Reached end of course or no further lectures found.');
                        break;
                    }

                    step++;
                } else {
                    // Non-video lecture
                    log(`[Lecture ${step}] Processing non-video lecture...`);
                    const markBtn = document.querySelector('button[data-purpose="mark-as-complete"], button[data-purpose*="complete"]');
                    if (markBtn) {
                        markBtn.click();
                        await sleep(800);
                    }
                    await clickAnyNextTrigger();
                    await sleep(2500);
                    step++;
                }
            }
        } catch (err) {
            log(`Error during progression: ${err.message}`);
            console.error('[Udemy Progress Control] Error:', err);
        } finally {
            sessionStorage.removeItem('upc_auto_running');
            const finishedMsg = isAutoRunning ? '✓ Course Finished!' : '⏹ Stopped';
            setRunningState(false, finishedMsg);
            setTimeout(() => updateStatus(''), 3500);
        }
    }

    /**
     * Section-specific fast-forward progression.
     */
    async function autoPlaySection(sectionHeaderBtn, sectionIndex = 1) {
        sessionStorage.setItem('upc_auto_running', `section_${sectionIndex}`);
        setRunningState(true, `Starting Section ${sectionIndex}...`);
        log(`--- Section ${sectionIndex} Auto-Play Started ---`);

        try {
            if (sectionHeaderBtn.getAttribute('aria-expanded') === 'false') {
                sectionHeaderBtn.click();
                await sleep(400);
            }

            const sectionPanel = sectionHeaderBtn.closest('[data-purpose^="section-panel-"], [class*="section-panel"], .ud-accordion-panel') || sectionHeaderBtn.parentElement.parentElement;
            const links = Array.from(sectionPanel.querySelectorAll('a[href*="/lecture/"]'));

            const count = links.length > 0 ? links.length : 12;
            log(`Section ${sectionIndex} running ${count} lectures...`);

            await runContinuousProgressionLoop(count);
        } catch (err) {
            log(`Error during section auto-play: ${err.message}`);
        } finally {
            sessionStorage.removeItem('upc_auto_running');
            const finishedMsg = isAutoRunning ? '✓ Section Finished!' : '⏹ Stopped';
            setRunningState(false, finishedMsg);
            setTimeout(() => updateStatus(''), 3000);
        }
    }

    /**
     * Mounts custom action buttons strictly inside the curriculum sidebar.
     */
    function attachControls() {
        const sidebar = document.querySelector('section[data-purpose="sidebar"], div[data-purpose="curriculum-section-container"], aside');
        if (!sidebar) return;

        // 1. Course-level buttons & HUD Console
        if (!document.getElementById('upc-course-controls-bar')) {
            const courseGroup = document.createElement('div');
            courseGroup.id = 'upc-course-controls-bar';
            courseGroup.className = 'upc-btn-group';
            courseGroup.style.padding = '8px 16px';
            courseGroup.style.borderBottom = '1px solid #d1d7dc';

            const completeCurrentBtn = createButton('⚡ Complete Video', 'upc-btn-primary', async () => {
                await completeCurrentLecture();
            });

            const autoCourseBtn = createButton('🚀 Auto-Complete Course', 'upc-btn-secondary', () => {
                runContinuousProgressionLoop();
            });

            const stopBtn = createButton('⏹ Stop', 'upc-btn-stop', () => {
                sessionStorage.removeItem('upc_auto_running');
                setRunningState(false, '⏹ Stopping...');
            });
            stopBtn.style.display = isAutoRunning ? 'inline-flex' : 'none';

            const statusBadge = document.createElement('span');
            statusBadge.className = 'upc-status-badge';

            const hudLog = document.createElement('div');
            hudLog.id = 'upc-hud-logs';

            courseGroup.appendChild(completeCurrentBtn);
            courseGroup.appendChild(autoCourseBtn);
            courseGroup.appendChild(stopBtn);
            courseGroup.appendChild(statusBadge);
            courseGroup.appendChild(hudLog);

            const mountParent = document.querySelector('section[data-purpose="sidebar"] > div, #ct-sidebar-scroll-container') || sidebar;
            mountParent.insertBefore(courseGroup, mountParent.firstChild);
        }

        // 2. Section-level buttons
        const sidebarContainer = document.querySelector('#ct-sidebar-scroll-container, div[data-purpose="curriculum-section-container"], section[data-purpose="sidebar"]') || document;
        const sectionHeaders = Array.from(
            sidebarContainer.querySelectorAll('button[data-purpose*="section-title"], button[aria-expanded][id^="accordion-panel-title-"]')
        );

        sectionHeaders.forEach((headerBtn, idx) => {
            const sectionPanel = headerBtn.closest('[data-purpose^="section-panel-"], [class*="section-panel"], .ud-accordion-panel') || headerBtn.parentElement;
            if (!sectionPanel) return;

            if (sectionPanel.querySelector('[data-upc-section-controls]')) return;

            const sectionGroup = document.createElement('div');
            sectionGroup.className = 'upc-btn-group';
            sectionGroup.setAttribute('data-upc-section-controls', 'true');
            sectionGroup.style.padding = '2px 8px';

            const autoSectionBtn = createButton('▶ Auto-Play Section', 'upc-btn-primary', () => {
                autoPlaySection(headerBtn, idx + 1);
            });

            sectionGroup.appendChild(autoSectionBtn);

            headerBtn.parentNode.insertBefore(sectionGroup, headerBtn.nextSibling);
        });
    }

    /**
     * Debounced attachControls to prevent MutationObserver thrashing.
     */
    function scheduleAttachControls() {
        if (attachDebounceTimer) return;
        attachDebounceTimer = setTimeout(() => {
            attachDebounceTimer = null;
            attachControls();
        }, 300);
    }

    /**
     * Initializes the script and resumes state if navigation occurred.
     */
    function init() {
        injectStyles();
        attachControls();

        setInterval(dismissModalsAndBanners, 3000);

        const observer = new MutationObserver(() => {
            scheduleAttachControls();
        });

        const targetNode = document.querySelector('#ct-sidebar-scroll-container, section[data-purpose="sidebar"]') || document.body;
        observer.observe(targetNode, {
            childList: true,
            subtree: true,
        });

        // Auto-resume if active progression triggered a page navigation
        const savedAuto = sessionStorage.getItem('upc_auto_running');
        if (savedAuto === 'course') {
            log('Resuming course progression after navigation...');
            setTimeout(runContinuousProgressionLoop, 1800);
        }

        log('v5.3.0 Guaranteed Next-Lecture Navigation Engine ready.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
