// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      4.0.0
// @description  Automates complete Udemy course progression by seeking videos, auto-clicking Up Next, multi-layer React navigation, and sessionStorage state persistence.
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
        waitAfterSeekMs: 1400,     // Wait for video playback to reach end & trigger "Up next"
        pageLoadTimeoutMs: 7000,   // Max time to wait for a lecture video to load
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
     * Ensures the sidebar is switched to the "Course content" tab if other tabs were opened.
     */
    function ensureCourseContentTabActive() {
        const courseContentTab = document.querySelector(
            'button[id*="tabs--"][data-purpose*="course-content"], button[data-purpose*="course-content"], button[data-purpose="tab-curriculum"], [role="tab"][data-purpose*="course-content"]'
        );
        if (courseContentTab && courseContentTab.getAttribute('aria-selected') === 'false') {
            log('Switching back to Course content tab...');
            courseContentTab.click();
        }
    }

    /**
     * Locates and clicks the "Up next" autoplay play button across all video overlay variations.
     */
    function clickUpNextOverlayButton() {
        // 1. Direct selector inside video player overlay
        const upNextOverlays = Array.from(
            document.querySelectorAll(
                'div[data-purpose="up-next"], div[class*="up-next"], div[class*="end-screen"], div[class*="autoplay"]'
            )
        );

        for (const overlay of upNextOverlays) {
            if (overlay.offsetParent === null) continue;

            const playBtn =
                overlay.querySelector('button[data-purpose="play-next-button"], button[data-purpose*="play"], button.ud-btn-primary') ||
                Array.from(overlay.querySelectorAll('button')).find((b) => !b.textContent?.toLowerCase().includes('cancel'));

            if (playBtn) {
                log('Clicking "Up next" circular autoplay button...');
                playBtn.click();
                return true;
            }
        }

        // 2. Search for any text container on screen that explicitly says "Up next"
        const allSpansAndDivs = Array.from(document.querySelectorAll('div, p, span, h2, h3, h4'));
        for (const el of allSpansAndDivs) {
            if (el.children.length === 0 && el.textContent?.trim().toLowerCase() === 'up next') {
                const parentBox = el.closest('div[class*="overlay"], div[class*="player"], div[data-purpose*="player"], div') || el.parentElement;
                const playBtn = parentBox?.querySelector('button:not([class*="cancel"])');
                if (playBtn) {
                    log('Found and clicked "Up next" button by header text match...');
                    playBtn.click();
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Clicks Udemy's native player "Go to next item" navigation button with strict selectors.
     */
    function clickPlayerNextButton() {
        const exactSelectors = [
            'button[data-purpose="go-to-next-item"]',
            'button[data-purpose="next-lecture-button"]',
            'a[data-purpose="go-to-next-item"]',
            'button[data-purpose="next-item"]',
            'button[data-purpose="user-activity-next-item"]',
        ];

        for (const sel of exactSelectors) {
            const btn = document.querySelector(sel);
            if (btn && !btn.disabled) {
                log(`Clicking player next button (${sel})...`);
                btn.click();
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
     * Waits for the video element or content container to be ready with valid duration.
     */
    function waitForMediaReady(timeoutMs = CONFIG.pageLoadTimeoutMs) {
        return new Promise((resolve) => {
            const start = Date.now();
            const interval = setInterval(() => {
                dismissModalsAndBanners();

                const video = getVideoElement();
                if (video && video.duration && !isNaN(video.duration) && video.duration > 0) {
                    clearInterval(interval);
                    resolve({ type: 'video', element: video });
                    return;
                }

                const nonVideoContent = document.querySelector('div[data-purpose="article-viewer"], button[data-purpose*="complete"]');
                if (nonVideoContent) {
                    clearInterval(interval);
                    resolve({ type: 'article', element: nonVideoContent });
                    return;
                }

                if (Date.now() - start > timeoutMs) {
                    clearInterval(interval);
                    const fallbackVid = getVideoElement();
                    resolve(fallbackVid ? { type: 'video', element: fallbackVid } : null);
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

        const media = await waitForMediaReady(4000);

        if (media && media.type === 'video' && media.element.duration > 0) {
            const video = media.element;

            // If already at or near the end, finish immediately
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

            try {
                await video.play();
            } catch {
                video.muted = true;
                try {
                    await video.play();
                } catch (err) {
                    log(`Play exception: ${err.message}`);
                }
            }

            // Await video completion or "Up next" overlay
            let waited = 0;
            while (waited < CONFIG.waitAfterSeekMs) {
                if (video.ended || document.querySelector('[class*="up-next"], [data-purpose*="up-next"]')) {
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
     * Simulates deep multi-element React click events on a sidebar lecture link.
     */
    function triggerSidebarLectureClick(linkEl, targetHref) {
        if (!linkEl) {
            if (targetHref) {
                log(`No DOM link element, navigating directly to ${targetHref}`);
                window.location.href = targetHref;
            }
            return;
        }

        linkEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        const elementsToClick = [
            linkEl.querySelector('[data-purpose="item-title"]'),
            linkEl.querySelector('span'),
            linkEl.querySelector('div'),
            linkEl,
            linkEl.parentElement,
        ].filter(Boolean);

        for (const el of elementsToClick) {
            el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
            el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            el.click();
            el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        }
    }

    /**
     * Expands all collapsed section accordions STRICTLY within the curriculum sidebar.
     */
    async function expandAllSections() {
        updateStatus('📂 Expanding sections...');
        ensureCourseContentTabActive();

        const sidebarContainer = document.querySelector('#ct-sidebar-scroll-container, div[data-purpose="curriculum-section-container"]');
        if (!sidebarContainer) return;

        const sectionButtons = Array.from(sidebarContainer.querySelectorAll('button[aria-expanded="false"]'));
        let count = 0;
        for (const btn of sectionButtons) {
            const isSectionTitle =
                btn.id?.includes('accordion-panel-title') ||
                btn.getAttribute('data-purpose')?.includes('section') ||
                btn.querySelector('[data-purpose*="section-title"], [class*="section-title"]');

            if (isSectionTitle) {
                btn.click();
                count++;
                await sleep(60);
            }
        }

        log(`Expanded ${count} collapsed sections.`);
        await sleep(300);
    }

    /**
     * Extracts all lecture links from the page with broad selectors.
     */
    async function getAllCourseLectureLinks() {
        ensureCourseContentTabActive();
        await expandAllSections();

        const candidates = Array.from(
            document.querySelectorAll(
                '#ct-sidebar-scroll-container a[href*="/lecture/"], [data-purpose="curriculum-section-container"] a[href*="/lecture/"], a[data-purpose="item-title"], a[data-purpose*="curriculum-item"]'
            )
        );

        const uniqueLinks = [];
        const seenIds = new Set();

        for (const link of candidates) {
            const href = link.href || link.getAttribute('href') || '';
            const match = href.match(/\/lecture\/(\d+)/);
            if (match) {
                const id = match[1];
                if (!seenIds.has(id)) {
                    seenIds.add(id);
                    uniqueLinks.push({ id, href: link.href, text: link.textContent?.trim() || `Lecture ${id}`, element: link });
                }
            }
        }

        return uniqueLinks;
    }

    /**
     * Advances to the next lecture via Up Next overlay, Player Next button, or sidebar link.
     */
    async function advanceToNext(nextLectureItem = null) {
        // 1. Try Up next overlay first (seamless instant transition)
        const clickedUpNext = clickUpNextOverlayButton();
        if (clickedUpNext) {
            log('✓ Advanced via "Up next" overlay.');
            await sleep(1800);
            return true;
        }

        // 2. Try native player next button
        const clickedPlayerNext = clickPlayerNextButton();
        if (clickedPlayerNext) {
            log('✓ Advanced via player Next button.');
            await sleep(1800);
            return true;
        }

        // 3. Try sidebar link
        if (nextLectureItem) {
            log(`Navigating to lecture ID: ${nextLectureItem.id}...`);
            triggerSidebarLectureClick(nextLectureItem.element, nextLectureItem.href);

            const start = Date.now();
            while (Date.now() - start < 2500) {
                if (getCurrentLectureId() === nextLectureItem.id) {
                    return true;
                }
                await sleep(200);
            }

            // Fallback: hard navigation (sessionStorage will resume automatically)
            log(`Triggering hard URL navigation to ${nextLectureItem.href}...`);
            sessionStorage.setItem('upc_auto_running', 'course');
            window.location.href = nextLectureItem.href;
            await sleep(3000);
            return true;
        }

        return false;
    }

    /**
     * State machine engine that processes lectures sequentially across the entire course.
     */
    async function autoCompleteEntireCourse() {
        sessionStorage.setItem('upc_auto_running', 'course');
        setRunningState(true, '🚀 Starting course auto-complete...');
        log('--- Course Auto-Complete Started ---');

        try {
            let step = 1;
            const maxSteps = 500;

            while (isAutoRunning && step <= maxSteps) {
                const currentId = getCurrentLectureId() || `Step ${step}`;
                log(`\n[Lecture Step ${step}] (ID: ${currentId})`);
                setRunningState(true, `[Lecture ${step}] Processing...`);

                // 1. Complete current video / item
                await completeCurrentLecture();
                await sleep(400);
                dismissModalsAndBanners();

                if (!isAutoRunning && sessionStorage.getItem('upc_auto_running') !== 'course') break;

                // 2. Advance to next lecture using native player controls or sidebar
                log(`[Lecture Step ${step}] Advancing to next...`);
                const allLinks = await getAllCourseLectureLinks();
                let nextItem = null;
                if (allLinks.length > 0 && currentId) {
                    const curIdx = allLinks.findIndex((l) => l.id === currentId);
                    if (curIdx !== -1 && curIdx + 1 < allLinks.length) {
                        nextItem = allLinks[curIdx + 1];
                    }
                }

                const advanced = await advanceToNext(nextItem);
                if (!advanced) {
                    log('🎉 Reached end of course (no further next button found).');
                    break;
                }

                step++;
                // Wait for next video to mount
                await waitForMediaReady(6000);
                await sleep(600);
            }
        } catch (err) {
            log(`Error during course auto-complete: ${err.message}`);
            console.error('[Udemy Progress Control] Error:', err);
        } finally {
            sessionStorage.removeItem('upc_auto_running');
            const finishedMsg = isAutoRunning ? '✓ Course Finished!' : '⏹ Stopped';
            setRunningState(false, finishedMsg);
            setTimeout(() => updateStatus(''), 3500);
        }
    }

    /**
     * State machine engine that processes lectures within a specific section.
     */
    async function autoPlaySection(sectionHeaderBtn, sectionIndex = 1) {
        sessionStorage.setItem('upc_auto_running', `section_${sectionIndex}`);
        setRunningState(true, `Starting Section ${sectionIndex}...`);
        log(`--- Section ${sectionIndex} Auto-Play Started ---`);

        try {
            ensureCourseContentTabActive();

            if (sectionHeaderBtn.getAttribute('aria-expanded') === 'false') {
                sectionHeaderBtn.click();
                await sleep(400);
            }

            const sectionPanel = sectionHeaderBtn.closest('[data-purpose^="section-panel-"], [class*="section-panel"], .ud-accordion-panel') || sectionHeaderBtn.parentElement.parentElement;
            const links = Array.from(sectionPanel.querySelectorAll('a[href*="/lecture/"]'));

            const uniqueSectionLectures = [];
            const seenIds = new Set();
            for (const link of links) {
                const match = link.href.match(/\/lecture\/(\d+)/);
                if (match && !seenIds.has(match[1])) {
                    seenIds.add(match[1]);
                    uniqueSectionLectures.push({ id: match[1], href: link.href, text: link.textContent?.trim() || `Lecture ${match[1]}`, element: link });
                }
            }

            log(`Section ${sectionIndex} has ${uniqueSectionLectures.length} lectures.`);

            if (uniqueSectionLectures.length === 0) {
                log('No links in panel, using native player auto-advance for section...');
                for (let k = 0; k < 15; k++) {
                    if (!isAutoRunning) break;
                    await completeCurrentLecture();
                    await sleep(400);
                    const adv = await advanceToNext();
                    if (!adv) break;
                    await waitForMediaReady(6000);
                }
                return;
            }

            for (let i = 0; i < uniqueSectionLectures.length; i++) {
                if (!isAutoRunning && !sessionStorage.getItem('upc_auto_running')?.startsWith('section_')) break;

                const item = uniqueSectionLectures[i];
                log(`Sec ${sectionIndex} [${i + 1}/${uniqueSectionLectures.length}] ${item.text}`);
                setRunningState(true, `Sec ${sectionIndex} [${i + 1}/${uniqueSectionLectures.length}] ${item.text.substring(0, 18)}...`);

                if (getCurrentLectureId() !== item.id) {
                    triggerSidebarLectureClick(item.element, item.href);
                    await sleep(1500);
                }

                if (!isAutoRunning && !sessionStorage.getItem('upc_auto_running')?.startsWith('section_')) break;

                await completeCurrentLecture();
                await sleep(400);
                dismissModalsAndBanners();

                const nextItem = i + 1 < uniqueSectionLectures.length ? uniqueSectionLectures[i + 1] : null;
                if (nextItem && isAutoRunning) {
                    await advanceToNext(nextItem);
                    await sleep(1200);
                }
            }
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
                autoCompleteEntireCourse();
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
            setTimeout(autoCompleteEntireCourse, 1800);
        }

        log('v4.0.0 Engine ready.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
