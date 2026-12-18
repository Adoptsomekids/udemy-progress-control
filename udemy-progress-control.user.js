// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      2.1.0
// @description  Automatically completes Udemy lectures via HTML5 video fast-forwarding, robust sequential navigation, modal auto-dismiss, and zero-duplicate controls.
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
        videoSeekMarginSec: 1.2,   // Seek to (duration - 1.2s) to trigger completion
        videoPlaybackSpeed: 2.0,   // Play at 2x for the final moment
        waitAfterSeekMs: 1600,     // Wait for video playback to finish and telemetry to sync
        pageLoadTimeoutMs: 7000,   // Max time to wait for a lecture video to load
        pollIntervalMs: 200,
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
        `;
        document.head.appendChild(style);
    }

    /**
     * Async sleep helper.
     */
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /**
     * Automatically dismisses rating / review popups like "How would you rate your experience?".
     */
    function dismissRatingModal() {
        const buttons = Array.from(document.querySelectorAll('button, a'));
        for (const btn of buttons) {
            const text = btn.textContent?.trim().toLowerCase() || '';
            if (
                text.includes('ask me later') ||
                text.includes('ask me at the end') ||
                text.includes('pregúntame más tarde') ||
                text.includes('pregúntame al final')
            ) {
                console.log('[Udemy Progress Control] Auto-dismissing rating prompt modal...');
                btn.click();
                return true;
            }
        }

        // Check for modal close buttons
        const modalClose = document.querySelector(
            'div[class*="modal"] button[data-purpose*="cancel"], div[class*="modal"] button[aria-label*="close" i], button[data-purpose="dont-ask-again"]'
        );
        if (modalClose) {
            modalClose.click();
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
                dismissRatingModal();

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
        dismissRatingModal();
        updateStatus('⚡ Seeking video...');

        const video = await waitForVideoReady(4000);

        if (video && video.duration && !isNaN(video.duration)) {
            const targetTime = Math.max(0, video.duration - CONFIG.videoSeekMarginSec);
            console.log(`[Udemy Progress Control] Seeking video to ${targetTime.toFixed(1)}s / ${video.duration.toFixed(1)}s`);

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
            dismissRatingModal();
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
     * Finds Udemy's native "Go to next item" navigation button.
     */
    function getNextLectureButton() {
        const selectors = [
            'button[data-purpose="go-to-next-item"]',
            'button[data-purpose="next-lecture-button"]',
            'a[data-purpose="go-to-next-item"]',
            'button[data-purpose*="next"]',
            'button[aria-label*="next" i]',
            'a[aria-label*="next" i]',
        ];

        for (const sel of selectors) {
            const btn = document.querySelector(sel);
            if (btn && !btn.disabled && btn.offsetParent !== null) {
                return btn;
            }
        }
        return null;
    }

    /**
     * Finds the next lecture link directly in the sidebar curriculum list.
     */
    function findNextSidebarLectureLink() {
        const currentItem = document.querySelector('[class*="item--current"], [aria-current="true"], [data-purpose*="current"]');
        if (!currentItem) return null;

        // Try next sibling in current section list
        let nextSibling = currentItem.nextElementSibling;
        while (nextSibling) {
            const link = nextSibling.querySelector('a[href*="/learn/lecture/"]') || (nextSibling.tagName === 'A' ? nextSibling : null);
            if (link) return link;
            nextSibling = nextSibling.nextElementSibling;
        }

        // Try first link of next section
        const currentSection = currentItem.closest('[data-purpose^="section-panel-"], [class*="section-panel"], .ud-accordion-panel');
        if (currentSection) {
            let nextSection = currentSection.nextElementSibling;
            while (nextSection) {
                const link = nextSection.querySelector('a[href*="/learn/lecture/"]');
                if (link) return link;
                nextSection = nextSection.nextElementSibling;
            }
        }

        return null;
    }

    /**
     * Automatically completes all lectures across the entire course.
     */
    async function autoCompleteEntireCourse() {
        setRunningState(true, '🚀 Starting course auto-complete...');
        let step = 1;
        const maxSteps = 600; // Safety cap

        try {
            while (isAutoRunning && step <= maxSteps) {
                dismissRatingModal();

                // 1. Complete current lecture video
                updateStatus(`[Step ${step}] Completing lecture...`);
                await completeCurrentLecture();
                await sleep(800);

                if (!isAutoRunning) break;
                dismissRatingModal();

                // 2. Advance to next lecture
                const nextBtn = getNextLectureButton();
                if (nextBtn) {
                    updateStatus(`[Step ${step}] Next lecture...`);
                    nextBtn.click();
                    step++;
                    await sleep(1800);
                } else {
                    const nextLink = findNextSidebarLectureLink();
                    if (nextLink) {
                        updateStatus(`[Step ${step}] Next via sidebar...`);
                        nextLink.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                        nextLink.click();
                        step++;
                        await sleep(1800);
                    } else {
                        console.log('[Udemy Progress Control] Reached end of course.');
                        break;
                    }
                }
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
     * Automatically completes all lectures within a specific section.
     */
    async function autoPlaySection(sectionEl, sectionIndex = 1) {
        setRunningState(true, `Starting Section ${sectionIndex}...`);

        try {
            // Expand section accordion
            const toggleBtn = sectionEl.querySelector('button[aria-expanded], button[data-purpose*="section-title"], button[type="button"]');
            if (toggleBtn && toggleBtn.getAttribute('aria-expanded') !== 'true') {
                toggleBtn.click();
                await sleep(350);
            }

            const links = Array.from(sectionEl.querySelectorAll('a[href*="/learn/lecture/"]'));
            console.log(`[Udemy Progress Control] Section ${sectionIndex} has ${links.length} lectures.`);

            for (let i = 0; i < links.length; i++) {
                if (!isAutoRunning) break;

                const link = links[i];
                const title = link.textContent?.trim() || `Lecture ${i + 1}`;
                setRunningState(true, `Sec ${sectionIndex} [${i + 1}/${links.length}] ${title.substring(0, 18)}...`);

                link.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                link.click();
                await sleep(1400);

                if (!isAutoRunning) break;
                await completeCurrentLecture();
                await sleep(600);
            }
        } catch (err) {
            console.error('[Udemy Progress Control] Error during section auto-play:', err);
        } finally {
            const finishedMsg = isAutoRunning ? '✓ Section Finished!' : '⏹ Stopped';
            setRunningState(false, finishedMsg);
            setTimeout(() => updateStatus(''), 2500);
        }
    }

    /**
     * Mounts custom action buttons to the course sidebar and individual sections with zero duplicates.
     */
    function attachControls() {
        dismissRatingModal();

        const sidebar = document.querySelector('section[data-purpose="sidebar"], div[data-purpose="curriculum-section-container"]');
        if (!sidebar) return;

        // 1. Course-level buttons (Strict Single Mount via ID)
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
                setRunningState(false, '⏹ Stopping...');
            });
            stopBtn.style.display = 'none';

            const statusBadge = document.createElement('span');
            statusBadge.className = 'upc-status-badge';

            courseGroup.appendChild(completeCurrentBtn);
            courseGroup.appendChild(autoCourseBtn);
            courseGroup.appendChild(stopBtn);
            courseGroup.appendChild(statusBadge);

            const mountParent = document.querySelector('section[data-purpose="sidebar"] > div, #ct-sidebar-scroll-container') || sidebar;
            mountParent.insertBefore(courseGroup, mountParent.firstChild);
        }

        // 2. Section-level buttons (Target explicit section headers only)
        const sectionHeaders = Array.from(
            document.querySelectorAll('button[data-purpose*="section-title"], button[aria-expanded][id^="accordion-panel-title-"]')
        );

        sectionHeaders.forEach((headerBtn, idx) => {
            const sectionPanel = headerBtn.closest('[data-purpose^="section-panel-"], [class*="section-panel"], .ud-accordion-panel') || headerBtn.parentElement;
            if (!sectionPanel) return;

            // Prevent duplicate section buttons
            if (sectionPanel.querySelector('[data-upc-section-controls]')) return;

            const sectionGroup = document.createElement('div');
            sectionGroup.className = 'upc-btn-group';
            sectionGroup.setAttribute('data-upc-section-controls', 'true');
            sectionGroup.style.padding = '2px 8px';

            const autoSectionBtn = createButton('▶ Auto-Play Section', 'upc-btn-primary', () => {
                autoPlaySection(sectionPanel, idx + 1);
            });

            sectionGroup.appendChild(autoSectionBtn);

            // Insert directly after the header button
            headerBtn.parentNode.insertBefore(sectionGroup, headerBtn.nextSibling);
        });
    }

    /**
     * Initializes the observer and monitoring loop for SPA navigation and modal dismissal.
     */
    function init() {
        injectStyles();
        attachControls();

        // Continuous lightweight watcher for rating modal auto-dismissal
        setInterval(dismissRatingModal, 1500);

        const observer = new MutationObserver(() => {
            attachControls();
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
        });

        console.log('[Udemy Progress Control] v2.1.0 Engine initialized.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
