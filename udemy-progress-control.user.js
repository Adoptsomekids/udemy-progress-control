// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      3.0.0
// @description  Automates Udemy course completion via state-machine video seeking, Up Next overlay clicking, live diagnostic HUD, and resilient auto-resume.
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
        waitAfterSeekMs: 1500,     // Wait for video playback to reach end & trigger "Up next"
        pageLoadTimeoutMs: 8000,   // Max time to wait for a lecture video to load
        pollIntervalMs: 200,
        btnClassPrefix: 'upc-btn',
    };

    let isAutoRunning = false;
    const logBuffer = [];

    /**
     * Diagnostic logger that outputs to both browser console and in-page HUD.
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
                max-height: 90px;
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
     * Automatically dismisses rating modals and "Check your skills" assessment prompts.
     */
    function dismissModalsAndBanners() {
        const buttons = Array.from(document.querySelectorAll('button, a'));
        for (const btn of buttons) {
            const text = btn.textContent?.trim().toLowerCase() || '';

            // Rating popup: Ask me later / at the end
            if (
                text.includes('ask me later') ||
                text.includes('ask me at the end') ||
                text.includes('pregúntame más tarde') ||
                text.includes('pregúntame al final')
            ) {
                log('Auto-dismissing rating prompt...');
                btn.click();
                return true;
            }

            // Skills assessment banner: Dismiss button
            if (text === 'dismiss' || text === 'descartar') {
                const parentBanner = btn.closest('[class*="banner"], [class*="alert"], [class*="notification"], [data-purpose*="banner"]');
                if (parentBanner || btn.getAttribute('data-purpose')?.includes('dismiss')) {
                    log('Auto-dismissing skills banner...');
                    btn.click();
                    return true;
                }
            }
        }

        // Close icon buttons on modal/banners
        const modalClose = document.querySelector(
            'div[class*="modal"] button[data-purpose*="cancel"], div[class*="modal"] button[aria-label*="close" i], button[data-purpose="dont-ask-again"], div[class*="banner"] button[aria-label*="close" i]'
        );
        if (modalClose) {
            modalClose.click();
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
     * Checks if the "Up next" autoplay overlay is currently visible.
     */
    function isUpNextOverlayVisible() {
        const overlay = document.querySelector(
            'div[class*="up-next"], div[data-purpose*="up-next"], [class*="up-next--container"], div[class*="end-screen"]'
        );
        return Boolean(overlay && overlay.offsetParent !== null);
    }

    /**
     * Clicks the "Up next" autoplay overlay button if displayed on screen.
     */
    function clickUpNextOverlayButton() {
        const upNextContainer = document.querySelector(
            'div[class*="up-next"], div[data-purpose*="up-next"], [class*="up-next--container"], div[class*="end-screen"]'
        );

        if (upNextContainer) {
            const playBtn =
                upNextContainer.querySelector('button:not([class*="cancel"]), button[data-purpose*="play"], button[aria-label*="next" i]') ||
                upNextContainer.querySelector('button');
            if (playBtn) {
                log('Clicking "Up next" autoplay button...');
                playBtn.click();
                return true;
            }
        }

        const explicitNextBtn = document.querySelector('button[data-purpose="play-next-button"], button[data-purpose="next-lecture-button"]');
        if (explicitNextBtn) {
            log('Clicking explicit next lecture button...');
            explicitNextBtn.click();
            return true;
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

                // If non-video item (quiz / article), check for content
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
     * Fast-forwards the current lecture video to the end to trigger native completion and Up Next overlay.
     */
    async function completeCurrentLecture() {
        dismissModalsAndBanners();
        updateStatus('⚡ Seeking video...');

        const media = await waitForMediaReady(4500);

        if (media && media.type === 'video' && media.element.duration > 0) {
            const video = media.element;
            const targetTime = Math.max(0, video.duration - CONFIG.videoSeekMarginSec);
            log(`Fast-forwarding video to ${targetTime.toFixed(1)}s / ${video.duration.toFixed(1)}s`);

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
                if (video.ended || isUpNextOverlayVisible()) {
                    break;
                }
                await sleep(150);
                waited += 150;
            }

            await sleep(400);
            dismissModalsAndBanners();
            updateStatus('✓ Video completed!');
            return true;
        }

        // Non-video lecture: click Mark as Complete
        const markCompleteBtn = document.querySelector('button[data-purpose="mark-as-complete"], button[data-purpose*="complete"]');
        if (markCompleteBtn) {
            log('Clicking mark-as-complete button for article/quiz');
            markCompleteBtn.click();
            await sleep(800);
            updateStatus('✓ Item completed!');
            return true;
        }

        return false;
    }

    /**
     * Triggers robust navigation to a specific lecture link with full pointer simulation.
     */
    function triggerLectureClick(linkEl, targetHref) {
        if (!linkEl) {
            if (targetHref) window.location.href = targetHref;
            return;
        }

        linkEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        const target = linkEl.querySelector('span, div, p') || linkEl;
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        target.click();

        if (target !== linkEl) {
            linkEl.click();
        }
    }

    /**
     * Navigates to a target lecture with SPA event trigger and fallback to hard location change.
     */
    async function navigateToLecture(targetItem, timeoutMs = 3500) {
        const linkEl = document.querySelector(`a[href*="/lecture/${targetItem.id}"]`);
        triggerLectureClick(linkEl, targetItem.href);

        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            if (getCurrentLectureId() === targetItem.id) {
                return true;
            }
            await sleep(200);
        }

        log(`SPA navigation timed out for lecture ${targetItem.id}, navigating directly...`);
        window.location.href = targetItem.href;
        await sleep(3000);
        return false;
    }

    /**
     * Expands all collapsed section accordions STRICTLY within the curriculum sidebar.
     */
    async function expandAllSections() {
        updateStatus('📂 Expanding sections...');
        ensureCourseContentTabActive();

        const sidebarContainer = document.querySelector('#ct-sidebar-scroll-container, div[data-purpose="curriculum-section-container"], section[data-purpose="sidebar"]');
        if (!sidebarContainer) return;

        const sectionButtons = Array.from(sidebarContainer.querySelectorAll('button[aria-expanded="false"]'));

        for (const btn of sectionButtons) {
            const isSectionHeader =
                btn.getAttribute('data-purpose')?.includes('section-title') ||
                btn.querySelector('[data-purpose*="section-title"], [class*="section-title"]') ||
                btn.id?.includes('accordion-panel-title');

            if (isSectionHeader) {
                btn.click();
                await sleep(80);
            }
        }
        await sleep(350);
    }

    /**
     * Extracts all lecture links STRICTLY from the curriculum sidebar.
     */
    function getAllCourseLectureLinks() {
        ensureCourseContentTabActive();

        const sidebarContainer = document.querySelector('#ct-sidebar-scroll-container, div[data-purpose="curriculum-section-container"], section[data-purpose="sidebar"]');
        if (!sidebarContainer) return [];

        const links = Array.from(sidebarContainer.querySelectorAll('a[href*="/learn/lecture/"], a[href*="/lecture/"]'));
        const uniqueLinks = [];
        const seenIds = new Set();

        for (const link of links) {
            const match = link.href.match(/\/lecture\/(\d+)/);
            if (match) {
                const id = match[1];
                if (!seenIds.has(id)) {
                    seenIds.add(id);
                    uniqueLinks.push({ id, href: link.href, text: link.textContent?.trim() || `Lecture ${id}` });
                }
            }
        }

        return uniqueLinks;
    }

    /**
     * State machine engine that processes lectures sequentially across the entire course.
     */
    async function autoCompleteEntireCourse() {
        sessionStorage.setItem('upc_auto_running', 'course');
        setRunningState(true, '🚀 Starting course auto-complete...');
        log('--- Course Auto-Complete Started ---');

        try {
            await expandAllSections();

            const lectures = getAllCourseLectureLinks();
            log(`Found ${lectures.length} total lectures in curriculum.`);

            if (lectures.length === 0) {
                sessionStorage.removeItem('upc_auto_running');
                setRunningState(false, '⚠️ No lectures found in sidebar');
                return;
            }

            const currentId = getCurrentLectureId();
            let index = currentId ? lectures.findIndex((l) => l.id === currentId) : 0;
            if (index === -1) index = 0;

            log(`Starting from lecture index ${index + 1}/${lectures.length}`);

            while (isAutoRunning && index < lectures.length) {
                const item = lectures[index];
                log(`[${index + 1}/${lectures.length}] ${item.text} (ID: ${item.id})`);
                setRunningState(true, `[${index + 1}/${lectures.length}] ${item.text.substring(0, 20)}...`);

                // 1. Ensure we are on this lecture
                if (getCurrentLectureId() !== item.id) {
                    log(`Switching lecture to ID ${item.id}...`);
                    await navigateToLecture(item);
                    await sleep(1500);
                }

                if (!isAutoRunning && sessionStorage.getItem('upc_auto_running') !== 'course') break;

                // 2. Complete current lecture video / item
                await completeCurrentLecture();
                await sleep(500);
                dismissModalsAndBanners();

                // 3. Advance to the next item
                const nextItem = index + 1 < lectures.length ? lectures[index + 1] : null;
                if (nextItem && isAutoRunning) {
                    log(`Advancing to [${index + 2}/${lectures.length}]...`);

                    const clickedUpNext = clickUpNextOverlayButton();
                    if (clickedUpNext) {
                        log('Clicked "Up next" autoplay overlay.');
                        await sleep(2000);
                    } else {
                        log(`Navigating to lecture ${nextItem.id}...`);
                        await navigateToLecture(nextItem);
                        await sleep(1500);
                    }
                    index++;
                } else {
                    log('Course complete reached!');
                    break;
                }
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
                    uniqueSectionLectures.push({ id: match[1], href: link.href, text: link.textContent?.trim() || `Lecture ${match[1]}` });
                }
            }

            log(`Section ${sectionIndex} has ${uniqueSectionLectures.length} lectures.`);

            if (uniqueSectionLectures.length === 0) {
                sessionStorage.removeItem('upc_auto_running');
                setRunningState(false, '⚠️ No lectures found in section');
                return;
            }

            for (let i = 0; i < uniqueSectionLectures.length; i++) {
                if (!isAutoRunning && !sessionStorage.getItem('upc_auto_running')?.startsWith('section_')) break;

                const item = uniqueSectionLectures[i];
                log(`Sec ${sectionIndex} [${i + 1}/${uniqueSectionLectures.length}] ${item.text}`);
                setRunningState(true, `Sec ${sectionIndex} [${i + 1}/${uniqueSectionLectures.length}] ${item.text.substring(0, 18)}...`);

                if (getCurrentLectureId() !== item.id) {
                    await navigateToLecture(item);
                    await sleep(1500);
                }

                if (!isAutoRunning && !sessionStorage.getItem('upc_auto_running')?.startsWith('section_')) break;

                await completeCurrentLecture();
                await sleep(500);
                dismissModalsAndBanners();

                const nextItem = i + 1 < uniqueSectionLectures.length ? uniqueSectionLectures[i + 1] : null;
                if (nextItem && isAutoRunning) {
                    const clickedUpNext = clickUpNextOverlayButton();
                    if (clickedUpNext) {
                        await sleep(2000);
                    } else {
                        await navigateToLecture(nextItem);
                        await sleep(1500);
                    }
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
        dismissModalsAndBanners();

        const sidebar = document.querySelector('section[data-purpose="sidebar"], div[data-purpose="curriculum-section-container"]');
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
     * Initializes the observer, monitoring loop, and auto-resume from sessionStorage.
     */
    function init() {
        injectStyles();
        attachControls();

        setInterval(dismissModalsAndBanners, 1500);

        const observer = new MutationObserver(() => {
            attachControls();
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
        });

        const savedAuto = sessionStorage.getItem('upc_auto_running');
        if (savedAuto === 'course') {
            log('Resuming course auto-complete from sessionStorage...');
            setTimeout(autoCompleteEntireCourse, 2000);
        }

        log('v3.0.0 Diagnostic Engine initialized.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
