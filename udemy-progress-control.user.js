// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      2.0.0
// @description  Automatically completes Udemy lectures by fast-forwarding HTML5 videos to trigger native completion, with section & course batch automation.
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
        videoSeekMarginSec: 1.5,   // Seek to (duration - 1.5s) to trigger completion naturally
        videoPlaybackSpeed: 2.0,   // Play at 2x for the final second
        waitAfterSeekMs: 1800,     // Wait for video playback to finish and Udemy analytics to register
        pageLoadTimeoutMs: 8000,   // Max time to wait for a lecture video to load
        pollIntervalMs: 250,
        btnClassPrefix: 'upc-btn',
    };

    let isAutoRunning = false;

    /**
     * Injects base styles for control buttons.
     */
    function injectStyles() {
        if (document.getElementById('upc-custom-styles')) return;

        const style = document.createElement('style');
        style.id = 'upc-custom-styles';
        style.textContent = `
            .upc-btn-group {
                display: flex;
                gap: 6px;
                margin: 6px 0;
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
        `;
        document.head.appendChild(style);
    }

    /**
     * Async sleep helper.
     */
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
     * Waits for the video element or content container to be ready.
     */
    function waitForVideoReady(timeoutMs = CONFIG.pageLoadTimeoutMs) {
        return new Promise((resolve) => {
            const start = Date.now();
            const interval = setInterval(() => {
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
        updateStatus('⚡ Seeking video...');
        const video = await waitForVideoReady(4000);

        if (video && video.duration && !isNaN(video.duration)) {
            const targetTime = Math.max(0, video.duration - CONFIG.videoSeekMarginSec);
            console.log(`[Udemy Progress Control] Fast-forwarding video to ${targetTime.toFixed(1)}s / ${video.duration.toFixed(1)}s`);

            video.currentTime = targetTime;
            video.playbackRate = CONFIG.videoPlaybackSpeed;

            try {
                await video.play();
            } catch {
                video.muted = true;
                try {
                    await video.play();
                } catch (err) {
                    console.warn('[Udemy Progress Control] Playback trigger warning:', err);
                }
            }

            await sleep(CONFIG.waitAfterSeekMs);
            updateStatus('✓ Video completed!');
            return true;
        }

        // Non-video lecture: try clicking "Mark as Complete" button
        const markCompleteBtn = document.querySelector('button[data-purpose="mark-as-complete"], button[data-purpose*="complete"]');
        if (markCompleteBtn) {
            console.log('[Udemy Progress Control] Clicking mark-as-complete button for article/quiz');
            markCompleteBtn.click();
            await sleep(800);
            updateStatus('✓ Item completed!');
            return true;
        }

        // Fallback: check sidebar checkbox for current lecture
        const currentItem = document.querySelector('[class*="item--current"], [aria-current="true"]');
        if (currentItem) {
            const checkbox = currentItem.querySelector('input[type="checkbox"]');
            if (checkbox && !checkbox.checked) {
                checkbox.click();
                await sleep(500);
            }
        }

        return false;
    }

    /**
     * Checks if a section accordion is currently expanded.
     */
    function isSectionExpanded(sectionEl) {
        const toggleBtn = sectionEl.querySelector('button[aria-expanded]');
        if (toggleBtn) {
            return toggleBtn.getAttribute('aria-expanded') === 'true';
        }
        const list = sectionEl.querySelector('ul, [role="region"], div[data-purpose*="item"]');
        return Boolean(list && list.offsetHeight > 0);
    }

    /**
     * Expands a course section accordion.
     */
    async function ensureSectionExpanded(sectionEl) {
        const toggleBtn = sectionEl.querySelector('button[aria-expanded], button[data-purpose*="section-title"], button[type="button"]');
        if (!toggleBtn) return;

        if (!isSectionExpanded(sectionEl)) {
            toggleBtn.click();
            await sleep(350);
        }
    }

    /**
     * Collects all lecture item links inside a section.
     */
    function getSectionLectureLinks(sectionEl) {
        const links = Array.from(sectionEl.querySelectorAll('a[href*="/learn/lecture/"], a[data-purpose="item-title"], div[data-purpose*="item-container"] a'));
        return links.filter((link) => link.href && link.href.includes('/learn/lecture/'));
    }

    /**
     * Iterates through a list of lecture links and fast-forwards each video.
     */
    async function processLectureList(links, sectionLabel = '') {
        for (let i = 0; i < links.length; i++) {
            if (!isAutoRunning) {
                console.log('[Udemy Progress Control] Automation stopped by user.');
                break;
            }

            const link = links[i];
            const title = link.textContent?.trim() || `Lecture ${i + 1}`;
            setRunningState(true, `${sectionLabel} [${i + 1}/${links.length}] ${title.substring(0, 20)}...`);

            // Scroll into view & click lecture link
            link.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            link.click();

            // Wait for video player or content to load
            await sleep(1200);

            if (!isAutoRunning) break;

            // Fast-forward video to finish
            await completeCurrentLecture();
            await sleep(600);
        }
    }

    /**
     * Automatically completes all lectures inside a single section.
     */
    async function processSection(sectionEl, sectionIndex = 1, totalSections = 1) {
        await ensureSectionExpanded(sectionEl);
        await sleep(200);

        const links = getSectionLectureLinks(sectionEl);
        console.log(`[Udemy Progress Control] Section ${sectionIndex} has ${links.length} lectures.`);

        if (links.length === 0) return;

        await processLectureList(links, `Sec ${sectionIndex}/${totalSections}`);
    }

    /**
     * Automatically completes all lectures across the entire course.
     */
    async function processAllCourseSections(sections) {
        setRunningState(true, 'Starting Course Auto-Complete...');
        try {
            for (let i = 0; i < sections.length; i++) {
                if (!isAutoRunning) break;
                await processSection(sections[i], i + 1, sections.length);
            }
        } catch (err) {
            console.error('[Udemy Progress Control] Error during course auto-complete:', err);
        } finally {
            const finishedMsg = isAutoRunning ? '✓ Course Finished!' : '⏹ Stopped';
            setRunningState(false, finishedMsg);
            setTimeout(() => updateStatus(''), 3000);
        }
    }

    /**
     * Collects section container elements using resilient selectors.
     */
    function getSectionElements() {
        const selectors = [
            'div[data-purpose^="section-panel-"]',
            'div[data-purpose="section-panel"]',
            'div[class*="section--section-panel"]',
            'div.ud-accordion-panel',
            'div[class*="section-panel"]',
            '#ct-sidebar-scroll-container div[data-purpose="curriculum-section-container"] > div',
            'div[data-purpose="curriculum-section-container"] > div'
        ];

        for (const selector of selectors) {
            const els = Array.from(document.querySelectorAll(selector));
            const valid = els.filter((el) => el.querySelector('button[aria-expanded], [data-purpose*="section-title"], h3, h4'));
            if (valid.length > 0) return valid;
        }

        const btns = Array.from(document.querySelectorAll('button[aria-expanded][data-purpose*="section-title"], button[aria-expanded]'));
        if (btns.length > 0) {
            return btns.map((btn) => btn.closest('[class*="section"], [data-purpose*="section"], .ud-accordion-panel') || btn.parentElement).filter(Boolean);
        }

        return [];
    }

    /**
     * Mounts custom action buttons to the course sidebar and individual sections.
     */
    function attachControls() {
        const sidebar = document.querySelector('section[data-purpose="sidebar"], div[data-purpose="curriculum-section-container"]');
        if (!sidebar) return;

        // 1. Course-level buttons
        const courseActionsHeader = document.querySelector('section[data-purpose="sidebar"] > div, #ct-sidebar-scroll-container') || sidebar;
        if (courseActionsHeader && !courseActionsHeader.querySelector('[data-upc-course-controls]')) {
            const courseGroup = document.createElement('div');
            courseGroup.className = 'upc-btn-group';
            courseGroup.setAttribute('data-upc-course-controls', 'true');
            courseGroup.style.padding = '8px 16px';
            courseGroup.style.borderBottom = '1px solid #d1d7dc';

            const completeCurrentBtn = createButton('⚡ Complete Video', 'upc-btn-primary', async () => {
                await completeCurrentLecture();
            });

            const autoCourseBtn = createButton('🚀 Auto-Complete Course', 'upc-btn-secondary', () => {
                const currentSections = getSectionElements();
                processAllCourseSections(currentSections);
            });

            const stopBtn = createButton('⏹ Stop', 'upc-btn-stop', () => {
                setRunningState(false, '⏹ Stopping...');
            });
            stopBtn.style.display = 'none';

            const statusBadge = document.createElement('span');
            statusBadge.className = 'upc-status-badge';

            courseGroup.appendChild(completeCurrentBtn);
            courseGroup.appendChild(autoCourseBtn);
            courseGroup.appendChild(stopBtn);
            courseGroup.appendChild(statusBadge);

            courseActionsHeader.insertBefore(courseGroup, courseActionsHeader.firstChild);
        }

        // 2. Section-level buttons
        const sections = getSectionElements();
        sections.forEach((section, idx) => {
            if (section.querySelector('[data-upc-section-controls]')) return;

            const sectionGroup = document.createElement('div');
            sectionGroup.className = 'upc-btn-group';
            sectionGroup.setAttribute('data-upc-section-controls', 'true');
            sectionGroup.style.padding = '4px 8px';

            const autoSectionBtn = createButton('▶ Auto-Play Section', 'upc-btn-primary', async () => {
                setRunningState(true, `Starting Section ${idx + 1}...`);
                try {
                    await processSection(section, idx + 1, sections.length);
                } finally {
                    setRunningState(false, '✓ Section Finished');
                    setTimeout(() => updateStatus(''), 2500);
                }
            });

            sectionGroup.appendChild(autoSectionBtn);

            const headerEl = section.querySelector('button') || section.firstElementChild;
            if (headerEl && headerEl.parentNode) {
                headerEl.parentNode.insertBefore(sectionGroup, headerEl.nextSibling);
            } else {
                section.appendChild(sectionGroup);
            }
        });
    }

    /**
     * Initializes the observer and monitoring loop for SPA navigation.
     */
    function init() {
        injectStyles();
        attachControls();

        const observer = new MutationObserver(() => {
            attachControls();
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
        });

        console.log('[Udemy Progress Control] v2.0.0 Video Seeker Engine initialized.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
