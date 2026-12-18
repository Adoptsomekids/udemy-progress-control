// ==UserScript==
// @name         Udemy Progress Control
// @namespace    https://github.com/Adoptsomekids/udemy-progress-control
// @version      1.1.0
// @description  Automatically check or uncheck completed lessons across sections or entire Udemy courses (supports Udemy Business/organization portals).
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
        actionDelayMs: 75,       // Stagger delay between checkbox clicks to prevent API dropped requests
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
     * Expands or collapses a course section accordion.
     */
    async function toggleSectionCollapse(sectionEl, targetExpanded) {
        const toggleBtn = sectionEl.querySelector('button[aria-expanded], button[data-purpose*="section-title"], button[type="button"]');
        if (!toggleBtn) return;

        const isCurrentlyExpanded = toggleBtn.getAttribute('aria-expanded') === 'true' ||
            sectionEl.querySelector('ul.ud-unstyled-list, div[data-purpose*="item"]') !== null;

        if (isCurrentlyExpanded !== targetExpanded) {
            toggleBtn.click();
            if (targetExpanded) {
                await waitForElement('ul, div[data-purpose*="item"], input[type="checkbox"]', sectionEl, 3000);
            }
            await sleep(100);
        }
    }

    /**
     * Marks all lessons in a given section as completed (targetChecked = true) or uncompleted (false).
     */
    async function processSection(sectionEl, targetChecked) {
        await toggleSectionCollapse(sectionEl, true);

        // Find all checkboxes inside section
        const checkboxes = sectionEl.querySelectorAll('input[type="checkbox"]');
        for (const checkbox of checkboxes) {
            if (checkbox.checked !== targetChecked) {
                checkbox.click();
                await sleep(CONFIG.actionDelayMs);
            }
        }
    }

    /**
     * Applies progress action to all sections in the course.
     */
    async function processAllCourseSections(sections, targetChecked) {
        setAllButtonsBusy(true, targetChecked ? 'Marking complete...' : 'Resetting...');
        try {
            for (let i = 0; i < sections.length; i++) {
                const section = sections[i];
                setAllButtonsBusy(true, `${targetChecked ? 'Completing' : 'Resetting'} section ${i + 1}/${sections.length}...`);
                await processSection(section, targetChecked);
            }
        } catch (err) {
            console.error('[Udemy Progress Control] Error processing course:', err);
        } finally {
            setAllButtonsBusy(false, 'Done!');
            setTimeout(() => setAllButtonsBusy(false, ''), 2000);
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
                await processSection(section, true);
                setAllButtonsBusy(false, '');
            });

            const uncheckSecBtn = createButton('Uncheck Section', false, async () => {
                setAllButtonsBusy(true, 'Updating section...');
                await processSection(section, false);
                setAllButtonsBusy(false, '');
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
