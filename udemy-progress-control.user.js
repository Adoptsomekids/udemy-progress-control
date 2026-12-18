// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      1.2.0
// @description  Automatically check or uncheck completed lessons across sections or entire Udemy courses with robust React event dispatch and API pacing.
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
        actionDelayMs: 220,      // Stagger delay between checkbox clicks for Udemy backend API sync
        expandWaitMs: 300,       // Delay after expanding section for accordion animations & React render
        pollIntervalMs: 250,     // Polling interval when waiting for DOM elements
        maxWaitTimeoutMs: 10000, // Max wait time for element availability
        btnClassPrefix: 'upc-btn',
    };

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
            .upc-btn-disabled {
                opacity: 0.55;
                pointer-events: none;
                cursor: not-allowed;
            }
            .upc-status-badge {
                font-size: 11px;
                color: #6a6f73;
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
     * Waits for an element matching selector inside a root container.
     */
    function waitForElement(selector, root = document, timeoutMs = CONFIG.maxWaitTimeoutMs) {
        return new Promise((resolve) => {
            const start = Date.now();
            const interval = setInterval(() => {
                const el = root.querySelector(selector);
                if (el) {
                    clearInterval(interval);
                    resolve(el);
                    return;
                }
                if (Date.now() - start > timeoutMs) {
                    clearInterval(interval);
                    resolve(null);
                }
            }, CONFIG.pollIntervalMs);
        });
    }

    /**
     * Creates a reusable action button element.
     */
    function createButton(text, isPrimary, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `${CONFIG.btnClassPrefix} ${isPrimary ? 'upc-btn-primary' : 'upc-btn-secondary'}`;
        btn.textContent = text;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick(btn);
        });
        return btn;
    }

    /**
     * Sets disabled state for all UPC buttons during active processing.
     */
    function setAllButtonsBusy(isBusy, statusText = '') {
        const buttons = document.querySelectorAll(`.${CONFIG.btnClassPrefix}`);
        buttons.forEach((btn) => {
            if (isBusy) {
                btn.classList.add('upc-btn-disabled');
            } else {
                btn.classList.remove('upc-btn-disabled');
            }
        });

        const statusBadges = document.querySelectorAll('.upc-status-badge');
        statusBadges.forEach((badge) => {
            badge.textContent = statusText;
        });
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
     * Expands or collapses a course section accordion with wait for transition.
     */
    async function toggleSectionCollapse(sectionEl, targetExpanded) {
        const toggleBtn = sectionEl.querySelector('button[aria-expanded], button[data-purpose*="section-title"], button[type="button"]');
        if (!toggleBtn) return;

        const currentlyExpanded = isSectionExpanded(sectionEl);
        if (currentlyExpanded !== targetExpanded) {
            toggleBtn.click();
            await sleep(CONFIG.expandWaitMs);
            if (targetExpanded) {
                await waitForElement('input[type="checkbox"], label[data-purpose*="checkbox"], div[data-purpose*="item"]', sectionEl, 2000);
            }
        }
    }

    /**
     * Checks if a checkbox/label element is considered checked in Udemy's DOM.
     */
    function isItemChecked(el) {
        if (el.tagName.toLowerCase() === 'input') {
            if (el.checked) return true;
            if (el.getAttribute('aria-checked') === 'true') return true;
            if (el.getAttribute('data-checked') === 'checked') return true;
        }

        const parent = el.closest('[data-checked], [aria-checked], [class*="checked"], label');
        if (parent) {
            if (parent.getAttribute('data-checked') === 'checked' || parent.getAttribute('data-checked') === 'true') return true;
            if (parent.getAttribute('aria-checked') === 'true') return true;
            if (parent.classList.contains('checked') || parent.classList.contains('ud-custom-checkbox-checked')) return true;
        }

        const nestedInput = el.querySelector('input[type="checkbox"]');
        if (nestedInput && nestedInput.checked) return true;

        return false;
    }

    /**
     * Triggers reliable click and change events compatible with React 18 event delegation.
     */
    function triggerReactClick(element) {
        const target = element.closest('label') || element;
        target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        target.click();
        target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    }

    /**
     * Finds all lesson checkbox elements inside a given section.
     */
    function getLessonCheckboxes(sectionEl) {
        const inputs = Array.from(sectionEl.querySelectorAll('input[type="checkbox"]'));
        if (inputs.length > 0) return inputs;

        return Array.from(sectionEl.querySelectorAll('label[data-purpose*="checkbox"], span.ud-custom-checkbox, div[data-purpose*="item-checkbox"]'));
    }

    /**
     * Marks all lessons in a given section as completed (targetChecked = true) or uncompleted (false).
     */
    async function processSection(sectionEl, targetChecked, onProgress) {
        await toggleSectionCollapse(sectionEl, true);
        await sleep(100);

        const checkboxes = getLessonCheckboxes(sectionEl);
        console.log(`[Udemy Progress Control] Section contains ${checkboxes.length} lectures.`);

        for (let j = 0; j < checkboxes.length; j++) {
            const item = checkboxes[j];
            const currentlyChecked = isItemChecked(item);

            if (currentlyChecked !== targetChecked) {
                if (onProgress) {
                    onProgress(j + 1, checkboxes.length);
                }
                triggerReactClick(item);
                await sleep(CONFIG.actionDelayMs);
            }
        }
    }

    /**
     * Applies progress action to all sections in the course.
     */
    async function processAllCourseSections(sections, targetChecked) {
        setAllButtonsBusy(true, targetChecked ? 'Starting complete...' : 'Starting reset...');
        try {
            for (let i = 0; i < sections.length; i++) {
                const section = sections[i];
                const sectionTitle = section.querySelector('h3, h4, button span, [class*="section-title"]')?.textContent?.trim() || `Section ${i + 1}`;

                await processSection(section, targetChecked, (currentLesson, totalLessons) => {
                    setAllButtonsBusy(
                        true,
                        `${targetChecked ? 'Completing' : 'Resetting'} ${i + 1}/${sections.length} (${currentLesson}/${totalLessons})...`
                    );
                });
            }
        } catch (err) {
            console.error('[Udemy Progress Control] Error processing course:', err);
        } finally {
            setAllButtonsBusy(false, '✓ Finished!');
            setTimeout(() => setAllButtonsBusy(false, ''), 2500);
        }
    }

    /**
     * Mounts custom action buttons to the course sidebar and individual sections.
     */
    function attachControls() {
        // Prevent duplicate sidebar header mounting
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

            const completeAllBtn = createButton('✓ Complete Course', true, () => {
                const currentSections = getSectionElements();
                processAllCourseSections(currentSections, true);
            });

            const resetAllBtn = createButton('↺ Reset Course', false, () => {
                const currentSections = getSectionElements();
                processAllCourseSections(currentSections, false);
            });

            const statusBadge = document.createElement('span');
            statusBadge.className = 'upc-status-badge';

            courseGroup.appendChild(completeAllBtn);
            courseGroup.appendChild(resetAllBtn);
            courseGroup.appendChild(statusBadge);

            courseActionsHeader.insertBefore(courseGroup, courseActionsHeader.firstChild);
        }

        // 2. Section-level buttons
        const sections = getSectionElements();
        sections.forEach((section) => {
            if (section.querySelector('[data-upc-section-controls]')) return;

            const sectionGroup = document.createElement('div');
            sectionGroup.className = 'upc-btn-group';
            sectionGroup.setAttribute('data-upc-section-controls', 'true');
            sectionGroup.style.padding = '4px 8px';

            const checkSecBtn = createButton('Check Section', true, async () => {
                setAllButtonsBusy(true, 'Updating section...');
                await processSection(section, true, (cur, total) => {
                    setAllButtonsBusy(true, `Checking (${cur}/${total})...`);
                });
                setAllButtonsBusy(false, '✓ Done');
                setTimeout(() => setAllButtonsBusy(false, ''), 2000);
            });

            const uncheckSecBtn = createButton('Uncheck Section', false, async () => {
                setAllButtonsBusy(true, 'Updating section...');
                await processSection(section, false, (cur, total) => {
                    setAllButtonsBusy(true, `Unchecking (${cur}/${total})...`);
                });
                setAllButtonsBusy(false, '✓ Done');
                setTimeout(() => setAllButtonsBusy(false, ''), 2000);
            });

            sectionGroup.appendChild(checkSecBtn);
            sectionGroup.appendChild(uncheckSecBtn);

            // Append right below the section title / header
            const headerEl = section.querySelector('button') || section.firstElementChild;
            if (headerEl && headerEl.parentNode) {
                headerEl.parentNode.insertBefore(sectionGroup, headerEl.nextSibling);
            } else {
                section.appendChild(sectionGroup);
            }
        });
    }

    /**
     * Collects section container elements using resilient selectors.
     */
    function getSectionElements() {
        const selectors = [
            'div[data-purpose^="section-panel-"]',
            'div[data-purpose="section-panel"]',
            'div[class*="section--section-panel"]',
            '#ct-sidebar-scroll-container div[data-purpose="curriculum-section-container"] > div',
            'div[data-purpose="curriculum-section-container"] > div'
        ];

        for (const selector of selectors) {
            const els = Array.from(document.querySelectorAll(selector));
            if (els.length > 0) return els;
        }

        return [];
    }

    /**
     * Initializes the observer and monitoring loop for SPA navigation.
     */
    function init() {
        injectStyles();

        // Initial attempt
        attachControls();

        // Observe DOM changes to handle dynamic React rendering and navigation
        const observer = new MutationObserver(() => {
            attachControls();
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });

        console.log('[Udemy Progress Control] Userscript initialized.');
    }

    // Run when ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
