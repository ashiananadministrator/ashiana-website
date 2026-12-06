// Ashiana CHS Redevelopment Portal - Interactive Scripts
document.addEventListener('DOMContentLoaded', () => {
    // 1. Language Translation Logic
    let currentLang = localStorage.getItem('ashiana_lang') || 'en';

    function applyLanguage(lang) {
        currentLang = lang;
        localStorage.setItem('ashiana_lang', lang);
        
        // Update document lang attribute
        document.documentElement.lang = lang;

        // Sync language selector active classes
        const langLinks = document.querySelectorAll('.lang-link');
        langLinks.forEach(link => {
            if (link.dataset.lang === lang) {
                link.classList.add('active');
            } else {
                link.classList.remove('active');
            }
        });

        // Translate elements with data-i18n attribute
        const i18nElements = document.querySelectorAll('[data-i18n]');
        i18nElements.forEach(el => {
            const key = el.dataset.i18n;
            if (window.portalTranslations && window.portalTranslations[lang] && window.portalTranslations[lang][key]) {
                el.textContent = window.portalTranslations[lang][key];
            }
        });

        // Translate inputs/textareas with data-i18n-placeholder attribute
        const placeholderElements = document.querySelectorAll('[data-i18n-placeholder]');
        placeholderElements.forEach(el => {
            const key = el.dataset.i18nPlaceholder;
            if (window.portalTranslations && window.portalTranslations[lang] && window.portalTranslations[lang][key]) {
                el.placeholder = window.portalTranslations[lang][key];
            }
        });

        // Update document title and description meta tag
        if (window.portalTranslations && window.portalTranslations[lang]) {
            document.title = window.portalTranslations[lang].meta_title || document.title;
            const metaDesc = document.querySelector('meta[name="description"]');
            if (metaDesc && window.portalTranslations[lang].meta_desc) {
                metaDesc.setAttribute('content', window.portalTranslations[lang].meta_desc);
            }
        }

        // Re-render visitor counters with localized digits
        if (typeof updateVisitorCountersDisplay === 'function') {
            updateVisitorCountersDisplay(lang);
            window.dispatchEvent(new CustomEvent('ashiana:langchange', { detail: { lang } }));
        }

        // Re-run search/filter in case of language changes affecting titles
        filterDocuments();
    }

    // Bind language selector event listeners
    const langLinks = document.querySelectorAll('.lang-link');
    langLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            applyLanguage(link.dataset.lang);
        });
    });

    // 2. Mobile Menu Toggle
    const mobileMenuBtn = document.getElementById('mobileMenuBtn');
    const mainNav = document.getElementById('mainNav');
    if (mobileMenuBtn && mainNav) {
        mobileMenuBtn.addEventListener('click', () => {
            mainNav.classList.toggle('active');
            const icon = mobileMenuBtn.querySelector('i');
            if (icon) {
                if (mainNav.classList.contains('active')) {
                    icon.className = 'fas fa-times';
                } else {
                    icon.className = 'fas fa-bars';
                }
            }
        });
    }
    // Close menu when clicking navigation links on mobile
    const navLinks = document.querySelectorAll('nav ul li a');
    navLinks.forEach(link => {
        link.addEventListener('click', () => {
            if (mainNav && mainNav.classList.contains('active')) {
                mainNav.classList.remove('active');
                const icon = mobileMenuBtn.querySelector('i');
                if (icon) icon.className = 'fas fa-bars';
            }
        });
    });

    // 3. Document Search & Filter Logic
    const searchInput = document.getElementById('docSearch');
    const filterButtons = document.querySelectorAll('.filter-btn');
    const docCards = document.querySelectorAll('.doc-card');
    const noDocsMessage = document.getElementById('noDocsMessage');
    let activeCategory = 'all';
    let searchQuery = '';

    function filterDocuments() {
        let visibleCount = 0;
        docCards.forEach(card => {
            const titleEl = card.querySelector('.doc-title');
            if (!titleEl) return; // Skip cards that don't have a title (like log cards)

            const title = titleEl.textContent.toLowerCase();
            const originalTitle = card.dataset.titleEn ? card.dataset.titleEn.toLowerCase() : '';
            const category = card.dataset.category;
            const matchesSearch = title.includes(searchQuery) || originalTitle.includes(searchQuery);
            const categoriesRaw = card.dataset.categories || card.dataset.category || '';
            const categoriesList = categoriesRaw.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
            const matchesCategory = activeCategory === 'all' || categoriesList.includes(activeCategory);
            
            if (matchesSearch && matchesCategory) {
                card.classList.remove('hidden');
                visibleCount++;
            } else {
                card.classList.add('hidden');
            }
        });
        if (visibleCount === 0) {
            if (noDocsMessage) noDocsMessage.style.display = 'block';
        } else {
            if (noDocsMessage) noDocsMessage.style.display = 'none';
        }
    }

    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            searchQuery = e.target.value.toLowerCase().trim();
            filterDocuments();
        });
    }

    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            filterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeCategory = btn.dataset.filter;
            filterDocuments();
        });
    });

    // 4. Scroll to Top Button
    const scrollTopBtn = document.getElementById('scrollTopBtn');
    window.addEventListener('scroll', () => {
        if (window.scrollY > 400) {
            scrollTopBtn.classList.add('visible');
        } else {
            scrollTopBtn.classList.remove('visible');
        }
    });
    if (scrollTopBtn) {
        scrollTopBtn.addEventListener('click', () => {
            window.scrollTo({
                top: 0,
                behavior: 'smooth'
            });
        });
    }



    // 6. Robust Visitor Counter Logic (Local Storage + Fast Cloud Sync)
    const BASELINE_VISITORS = 1485;
    const visitorCountEls = [
        document.getElementById('visitorCountValue'),
        document.getElementById('footerVisitorCountValue')
    ].filter(Boolean);

    function formatNumberForLang(num, lang, fallback = BASELINE_VISITORS) {
        const parsed = parseInt(num, 10);
        const val = !Number.isNaN(parsed) && parsed >= 0 ? parsed : fallback;
        const formatted = val.toLocaleString('en-IN');
        if (lang === 'mr') {
            const devanagariDigits = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
            return formatted.replace(/[0-9]/g, d => devanagariDigits[parseInt(d, 10)]);
        }
        return formatted;
    }

    window.ashianaFormatLocalizedNumber = formatNumberForLang;

    function updateVisitorCountersDisplay(lang) {
        const activeLang = lang || currentLang || localStorage.getItem('ashiana_lang') || 'en';
        const currentCount = parseInt(localStorage.getItem('ashiana_visitor_count'), 10) || BASELINE_VISITORS;
        const formatted = formatNumberForLang(currentCount, activeLang);
        visitorCountEls.forEach(el => {
            el.textContent = formatted;
        });
        const counterWrappers = document.querySelectorAll('#visitorCounter, #footerVisitorCounter');
        counterWrappers.forEach(wrap => {
            wrap.setAttribute('title', `Total Visitors: ${formatted}`);
        });
    }

    // Initialize or retrieve stored visitor count
    let localVisitorCount = parseInt(localStorage.getItem('ashiana_visitor_count'), 10);
    if (!localVisitorCount || isNaN(localVisitorCount) || localVisitorCount < BASELINE_VISITORS) {
        localVisitorCount = BASELINE_VISITORS;
    }

    // Increment count once per browser session
    if (!sessionStorage.getItem('ashiana_session_visited')) {
        localVisitorCount += 1;
        sessionStorage.setItem('ashiana_session_visited', 'true');
        localStorage.setItem('ashiana_visitor_count', localVisitorCount.toString());
    }

    // Immediately display the count
    updateVisitorCountersDisplay(currentLang);

    // Asynchronously sync with cloud counter API with fast timeout fallback
    (async function syncVisitorCounter() {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 3500); // 3.5s timeout
            const response = await fetch('https://countapi.mileshilliard.com/api/v1/hit/ashiana_society_portal_counter', {
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (response.ok) {
                const data = await response.json();
                if (data && typeof data.value === 'number') {
                    const syncedTotal = BASELINE_VISITORS + data.value;
                    const highest = Math.max(localVisitorCount, syncedTotal);
                    localStorage.setItem('ashiana_visitor_count', highest.toString());
                    updateVisitorCountersDisplay(currentLang);
                }
            }
        } catch (err) {
            // Adblocker or offline: gracefully preserve and display local counter
            console.info('Visitor counter local fallback active:', err.message);
        }
    })();

    // 7. Auto-hide SGBM Notice banner after 22 November 2026 (midnight going into 23 November 2026)
    const importantNotice = document.getElementById('importantNoticeSection');
    if (importantNotice) {
        const expiryDate = new Date('2026-11-23T00:00:00+05:30'); // Midnight of November 22, 2026 in local time (+05:30)
        const currentDate = new Date();
        if (currentDate >= expiryDate) {
            importantNotice.style.display = '';
        }
    }

    // 8. Document Availability Check
    const docCardsList = document.querySelectorAll('.doc-card');
    docCardsList.forEach(card => {
        const downloadBtn = card.querySelector('.btn-download');
        if (!downloadBtn) return;
        
        const fileUrl = downloadBtn.getAttribute('href');
        if (!fileUrl) return;

        // Perform a quick fetch HEAD request or GET request to verify file existence
        fetch(fileUrl, { method: 'HEAD' })
            .then(res => {
                if (res.ok) {
                    markDocumentAvailable(card, downloadBtn);
                } else {
                    markDocumentNotAvailable(card, downloadBtn);
                }
            })
            .catch(() => {
                markDocumentNotAvailable(card, downloadBtn);
            });
    });

    function markDocumentAvailable(card, btn) {
        card.classList.add('uploaded');
        card.classList.remove('missing');
        
        // Append status tag if not already present
        if (!card.querySelector('.doc-status-tag')) {
            const statusTag = document.createElement('span');
            statusTag.className = 'doc-status-tag';
            statusTag.setAttribute('data-i18n', 'status_available');
            
            // Translate immediately
            const lang = localStorage.getItem('ashiana_lang') || 'en';
            if (window.portalTranslations && window.portalTranslations[lang] && window.portalTranslations[lang]['status_available']) {
                statusTag.textContent = window.portalTranslations[lang]['status_available'];
            } else {
                statusTag.textContent = 'Available';
            }
            
            // Append right after the category tag
            const catTag = card.querySelector('.doc-category-tag');
            if (catTag) {
                catTag.parentNode.insertBefore(statusTag, catTag.nextSibling);
            }
        }
    }

    function markDocumentNotAvailable(card, btn) {
        card.classList.add('missing');
        card.classList.remove('uploaded');
        
        // Append status tag if not already present
        if (!card.querySelector('.doc-status-tag')) {
            const statusTag = document.createElement('span');
            statusTag.className = 'doc-status-tag';
            statusTag.setAttribute('data-i18n', 'status_not_available');
            
            // Translate immediately
            const lang = localStorage.getItem('ashiana_lang') || 'en';
            if (window.portalTranslations && window.portalTranslations[lang] && window.portalTranslations[lang]['status_not_available']) {
                statusTag.textContent = window.portalTranslations[lang]['status_not_available'];
            } else {
                statusTag.textContent = 'Not Uploaded';
            }
            
            // Append right after the category tag
            const catTag = card.querySelector('.doc-category-tag');
            if (catTag) {
                catTag.parentNode.insertBefore(statusTag, catTag.nextSibling);
            }
        }

        // Disable link
        btn.addEventListener('click', function(e) {
            e.preventDefault();
            const lang = localStorage.getItem('ashiana_lang') || 'en';
            let msg = 'This document is not uploaded yet. The management committee will upload it soon.';
            if (window.portalTranslations && window.portalTranslations[lang] && window.portalTranslations[lang]['alert_not_uploaded']) {
                msg = window.portalTranslations[lang]['alert_not_uploaded'];
            }
            alert(msg);
        });
    }

    // Update AGM dates dynamically based on current date
    const agmCutoffDate = new Date('2026-06-15T00:00:00+05:30'); // Midnight of June 14, 2026 going into June 15, 2026 in local time (+05:30)
    const currentDate = new Date();
    if (currentDate >= agmCutoffDate) {
        if (window.portalTranslations) {
            // English
            if (window.portalTranslations.en) {
                window.portalTranslations.en.stat_last_agm_val = "14 Jun 2026";
                window.portalTranslations.en.stat_next_agm_val = "To Be Updated";
            }
            // Hindi
            if (window.portalTranslations.hi) {
                window.portalTranslations.hi.stat_last_agm_val = "14 Jun 2026";
                window.portalTranslations.hi.stat_next_agm_val = "अपडेट किया जाएगा";
            }
            // Marathi
            if (window.portalTranslations.mr) {
                window.portalTranslations.mr.stat_last_agm_val = "14 Jun 2026";
                window.portalTranslations.mr.stat_next_agm_val = "अद्ययावत केली जाईल";
            }
        }
    }

    // Update SGBM dates dynamically based on current date
    const sgbmCutoffDate = new Date('2026-11-23T00:00:00+05:30'); // Midnight of Nov 22, 2026 in local time (+05:30)
    if (currentDate >= sgbmCutoffDate) {
        if (window.portalTranslations) {
            // English
            if (window.portalTranslations.en) {
                window.portalTranslations.en.stat_last_sgbm_val = "22 Nov 2026";
                window.portalTranslations.en.stat_next_sgbm_val = "To Be Updated";
                window.portalTranslations.en.stat_sgbm_count_val = "2";
                window.portalTranslations.en.val_pmc_status_val = "TriArch D.S";
            }
            // Hindi
            if (window.portalTranslations.hi) {
                window.portalTranslations.hi.stat_last_sgbm_val = "22 Nov 2026";
                window.portalTranslations.hi.stat_next_sgbm_val = "अपडेट किया जाएगा";
                window.portalTranslations.hi.stat_sgbm_count_val = "2";
            }
            // Marathi
            if (window.portalTranslations.mr) {
                window.portalTranslations.mr.stat_last_sgbm_val = "22 Nov 2026";
                window.portalTranslations.mr.stat_next_sgbm_val = "अद्ययावत केली जाईल";
                window.portalTranslations.mr.stat_sgbm_count_val = "२";
            }
        }
    }

    // Sync "Website Last Updated" with the deployed server Last-Modified timestamp (e.g. GitHub Pages push deploy time)
    (async function syncLastUpdatedFromServer() {
        const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        function formatIstShortDate(date) {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: 'numeric',
                day: '2-digit',
            }).formatToParts(date);
            const day = (parts.find((p) => p.type === 'day') || {}).value || '01';
            const monthIdx = Number(((parts.find((p) => p.type === 'month') || {}).value || '1')) - 1;
            const year = (parts.find((p) => p.type === 'year') || {}).value || '2026';
            return `${day} ${MONTHS[monthIdx] || 'Jan'} ${year}`;
        }

        function parseShortDateUtcMs(label) {
            const m = /^\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s*$/.exec(String(label || ''));
            if (!m) return NaN;
            const idx = MONTHS.findIndex((mon) => mon.toLowerCase() === m[2].toLowerCase());
            if (idx < 0) return NaN;
            return Date.UTC(Number(m[3]), idx, Number(m[1]));
        }

        if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
        try {
            const resp = await fetch(window.location.pathname || '/', { method: 'HEAD', cache: 'no-store' });
            const rawHeader = resp.headers.get('Last-Modified');
            if (!rawHeader) return;
            const deployedDate = new Date(rawHeader);
            if (Number.isNaN(deployedDate.getTime())) return;

            const deployedLabel = formatIstShortDate(deployedDate);
            const deployedDayMs = parseShortDateUtcMs(deployedLabel);
            const existingEl = document.querySelector('[data-i18n="stat_last_updated_val"]');
            const existingDayMs = parseShortDateUtcMs(existingEl ? existingEl.textContent : '');
            if (!Number.isNaN(existingDayMs) && deployedDayMs <= existingDayMs) return;

            if (window.portalTranslations) {
                ['en', 'hi', 'mr'].forEach((langKey) => {
                    if (window.portalTranslations[langKey]) {
                        window.portalTranslations[langKey].stat_last_updated_val = deployedLabel;
                    }
                });
            }
            document.querySelectorAll('[data-i18n="stat_last_updated_val"]').forEach((el) => {
                el.textContent = deployedLabel;
            });
        } catch {
            // Preserve static/pre-stamped date when offline or header unavailable
        }
    })();

    // 9. PMC Evaluation Chart Interactivity
    const tabBtnVisual = document.getElementById('tabBtnVisual');
    const tabBtnTable = document.getElementById('tabBtnTable');
    const visualView = document.getElementById('visualView');
    const tableView = document.getElementById('tableView');

    if (tabBtnVisual && tabBtnTable && visualView && tableView) {
        tabBtnVisual.addEventListener('click', () => {
            tabBtnVisual.classList.add('active');
            tabBtnTable.classList.remove('active');
            visualView.style.display = 'block';
            tableView.style.display = 'none';
        });

        tabBtnTable.addEventListener('click', () => {
            tabBtnTable.classList.add('active');
            tabBtnVisual.classList.remove('active');
            visualView.style.display = 'none';
            tableView.style.display = 'block';
        });
    }

    // Print button
    const btnPrintPmcChart = document.getElementById('btnPrintPmcChart');
    if (btnPrintPmcChart) {
        btnPrintPmcChart.addEventListener('click', () => {
            window.print();
        });
    }

    // Lightbox Modal Functionality
    const lightboxModal = document.getElementById('pmcLightboxModal');
    const lightboxClose = document.getElementById('lightboxClose');
    const lightboxOverlay = document.getElementById('lightboxOverlay');
    const btnChartFullscreen = document.getElementById('btnChartFullscreen');
    const pmcChartImage = document.getElementById('pmcChartImage');
    const lightboxImg = document.getElementById('lightboxImg');
    const lightboxZoomIn = document.getElementById('lightboxZoomIn');
    const lightboxZoomOut = document.getElementById('lightboxZoomOut');
    const lightboxZoomReset = document.getElementById('lightboxZoomReset');
    const lightboxBody = document.getElementById('lightboxBody');

    let currentZoom = 1;

    function openLightbox() {
        if (!lightboxModal) return;
        lightboxModal.classList.add('active');
        lightboxModal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        currentZoom = 1;
        updateZoom();
    }

    function closeLightbox() {
        if (!lightboxModal) return;
        lightboxModal.classList.remove('active');
        lightboxModal.setAttribute('aria-hidden', 'true');
        document.body.style.overflow = '';
        currentZoom = 1;
        updateZoom();
    }

    function updateZoom() {
        if (lightboxImg) {
            lightboxImg.style.transform = `scale(${currentZoom})`;
        }
    }

    if (btnChartFullscreen) btnChartFullscreen.addEventListener('click', openLightbox);
    if (pmcChartImage) pmcChartImage.addEventListener('click', openLightbox);
    if (lightboxClose) lightboxClose.addEventListener('click', closeLightbox);
    if (lightboxOverlay) lightboxOverlay.addEventListener('click', closeLightbox);

    if (lightboxZoomIn) {
        lightboxZoomIn.addEventListener('click', () => {
            if (currentZoom < 3) {
                currentZoom += 0.25;
                updateZoom();
            }
        });
    }

    if (lightboxZoomOut) {
        lightboxZoomOut.addEventListener('click', () => {
            if (currentZoom > 0.5) {
                currentZoom -= 0.25;
                updateZoom();
            }
        });
    }

    if (lightboxZoomReset) {
        lightboxZoomReset.addEventListener('click', () => {
            currentZoom = 1;
            updateZoom();
        });
    }

    // Escape key closes modal
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && lightboxModal && lightboxModal.classList.contains('active')) {
            closeLightbox();
        }
    });

    // Mouse wheel zoom inside lightbox body
    if (lightboxBody) {
        lightboxBody.addEventListener('wheel', (e) => {
            if (lightboxModal && lightboxModal.classList.contains('active')) {
                e.preventDefault();
                if (e.deltaY < 0 && currentZoom < 3) {
                    currentZoom += 0.15;
                } else if (e.deltaY > 0 && currentZoom > 0.5) {
                    currentZoom -= 0.15;
                }
                updateZoom();
            }
        }, { passive: false });
    }

    // Initialize Active Language
    applyLanguage(currentLang);
});


// 10. Committee Feedback Form (Get In Touch -> POST /api/feedback)
document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('committeeFeedbackForm');
    if (!form) return;

    const nameEl = document.getElementById('fbName');
    const flatEl = document.getElementById('fbFlat');
    const mobileEl = document.getElementById('fbMobile');
    const emailEl = document.getElementById('fbEmail');
    const subjectEl = document.getElementById('fbSubject');
    const messageEl = document.getElementById('fbMessage');
    const charCounterEl = document.getElementById('fbCharCounter');
    const consentEl = document.getElementById('fbConsent');
    const honeypotEl = document.getElementById('fbWebsiteUrl');
    const humanCheckEl = document.getElementById('fbHumanCheck');
    const turnstileWidgetEl = document.getElementById('fbTurnstileWidget');
    const captchaFallbackEl = document.getElementById('fbCaptchaFallback');
    const submitBtn = document.getElementById('fbSubmitBtn');
    const submitLabel = document.getElementById('fbSubmitLabel');
    const toastEl = document.getElementById('fbFormToast');
    const feedbackCountValueEl = document.getElementById('feedbackCountValue');
    const otpSendBtn = document.getElementById('fbOtpSendBtn');
    const otpGroupEl = document.getElementById('fbOtpGroup');
    const otpCodeEl = document.getElementById('fbOtpCode');
    const otpVerifyBtn = document.getElementById('fbOtpVerifyBtn');
    const otpVerifiedBadgeEl = document.getElementById('fbOtpVerifiedBadge');

    let turnstileToken = '';
    const siteKey = window.ASHIANA_TURNSTILE_SITE_KEY || '';
    const FEEDBACK_COUNT_KEY = 'ashiana_feedback_count';
    const FEEDBACK_COUNT_EPOCH_KEY = 'ashiana_feedback_count_epoch';
    const FEEDBACK_COUNT_RESET_EPOCH = '2026-12-06-1';
    if (localStorage.getItem(FEEDBACK_COUNT_EPOCH_KEY) !== FEEDBACK_COUNT_RESET_EPOCH) {
        localStorage.setItem(FEEDBACK_COUNT_KEY, '0');
        localStorage.setItem(FEEDBACK_COUNT_EPOCH_KEY, FEEDBACK_COUNT_RESET_EPOCH);
    }
    let currentFeedbackCount = Math.max(0, parseInt(localStorage.getItem(FEEDBACK_COUNT_KEY) || '0', 10) || 0);

    function renderFeedbackCounter(langOverride) {
        if (!feedbackCountValueEl) return;
        const lang = langOverride || localStorage.getItem('ashiana_lang') || 'en';
        const formatted = window.ashianaFormatLocalizedNumber
            ? window.ashianaFormatLocalizedNumber(currentFeedbackCount, lang, 0)
            : String(currentFeedbackCount);
        feedbackCountValueEl.textContent = formatted;
        const counterWrap = document.getElementById('feedbackCounter');
        if (counterWrap) {
            counterWrap.setAttribute('title', `Total Feedbacks Received: ${formatted}`);
        }
    }

    function setFeedbackCounterValue(nextVal, authoritative = false) {
        const num = parseInt(nextVal, 10);
        if (Number.isNaN(num) || num < 0) return;
        currentFeedbackCount = authoritative ? num : Math.max(currentFeedbackCount, num);
        localStorage.setItem(FEEDBACK_COUNT_KEY, String(currentFeedbackCount));
        renderFeedbackCounter();
    }

    renderFeedbackCounter();
    window.addEventListener('ashiana:langchange', (ev) => {
        renderFeedbackCounter(ev.detail && ev.detail.lang);
    });

    function getSheetsWebhookCandidates() {
        const rawUrl = (window.ASHIANA_SHEETS_WEBHOOK_URL || '').trim();
        if (!rawUrl) return [];
        const publicVariant = rawUrl.replace(
            /^https:\/\/script\.google\.com\/a\/macros\/[^/]+\/s\//i,
            'https://script.google.com/macros/s/'
        );
        return publicVariant !== rawUrl ? [publicVariant, rawUrl] : [rawUrl];
    }

    (async function syncFeedbackCounter() {
        const candidates = getSheetsWebhookCandidates();
        for (const candidateUrl of candidates) {
            try {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const tid = ctrl ? window.setTimeout(() => ctrl.abort(), 3500) : null;
                const resp = await fetch(candidateUrl, {
                    method: 'GET',
                    redirect: 'follow',
                    ...(ctrl ? { signal: ctrl.signal } : {}),
                });
                if (tid !== null) window.clearTimeout(tid);
                if (resp.ok) {
                    const data = await resp.json().catch(() => null);
                    if (data && typeof data.feedbackCount === 'number') {
                        setFeedbackCounterValue(data.feedbackCount, true);
                        return;
                    }
                }
            } catch {
                // Try next URL variant or fall back cleanly
            }
        }

        try {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const tid = ctrl ? window.setTimeout(() => ctrl.abort(), 3500) : null;
            const resp = await fetch('https://countapi.mileshilliard.com/api/v1/get/ashiana_society_feedback_counter', {
                ...(ctrl ? { signal: ctrl.signal } : {}),
            });
            if (tid !== null) window.clearTimeout(tid);
            if (resp.ok) {
                const data = await resp.json().catch(() => null);
                if (data && typeof data.value === 'number') {
                    setFeedbackCounterValue(data.value, true);
                }
            }
        } catch {
            // Preserve local fallback count gracefully
        }
    })();

    async function bumpCloudFeedbackCounter(knownCount) {
        if (typeof knownCount === 'number' && knownCount >= 0) {
            setFeedbackCounterValue(knownCount);
        } else {
            setFeedbackCounterValue(currentFeedbackCount + 1);
        }
        try {
            const resp = await fetch('https://countapi.mileshilliard.com/api/v1/hit/ashiana_society_feedback_counter');
            if (resp.ok) {
                const data = await resp.json().catch(() => null);
                if (data && typeof data.value === 'number') {
                    setFeedbackCounterValue(data.value);
                }
            }
        } catch {
            // Non-blocking telemetry sync
        }
    }

    function normalizeFeedbackMobile(raw) {
        const trimmed = String(raw || '').trim();
        const digits = trimmed.replace(/\D/g, '');
        if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
            return /^(\d)\1{9}$/.test(digits) ? null : `+91${digits}`;
        }
        if (digits.length === 11 && /^0[6-9]\d{9}$/.test(digits)) {
            const local = digits.slice(1);
            return /^(\d)\1{9}$/.test(local) ? null : `+91${local}`;
        }
        if (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits)) {
            const local = digits.slice(2);
            return /^(\d)\1{9}$/.test(local) ? null : `+${digits}`;
        }
        if ((trimmed.startsWith('+91') || digits.startsWith('91')) && digits.length === 12) {
            return null;
        }
        if (trimmed.startsWith('+') && digits.length >= 10 && digits.length <= 15 && /^[1-9]/.test(digits)) {
            return /^(\d)\1+$/.test(digits) ? null : `+${digits}`;
        }
        return null;
    }

    function isValidFeedbackEmail(raw) {
        const trimmed = String(raw || '').trim().toLowerCase();
        if (trimmed.length < 5 || trimmed.length > 160 || /\s/.test(trimmed)) return false;
        const parts = trimmed.split('@');
        if (parts.length !== 2) return false;
        const local = parts[0];
        const domain = parts[1];
        if (!local || !domain || local.length > 64 || domain.length > 253) return false;
        if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
        if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return false;
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain)) return false;
        const tld = domain.split('.').pop() || '';
        return /^[a-z]{2,24}$/i.test(tld);
    }

    const customFeedbackApi = (window.ASHIANA_FEEDBACK_API_URL || '').trim();
    const configuredOtpEndpoint = (
        window.ASHIANA_OTP_API_URL ||
        (customFeedbackApi ? `${customFeedbackApi.replace(/\/+$/, '')}/otp` : '')
    ).trim();
    let otpRequiredOnServer = false;
    let otpChallengeToken = '';
    let mobileVerificationToken = '';
    let verifiedPhoneNormalized = '';
    let otpCooldownTimer = null;

    function resetOtpVerificationState() {
        otpChallengeToken = '';
        mobileVerificationToken = '';
        verifiedPhoneNormalized = '';
        if (otpCodeEl) otpCodeEl.value = '';
        if (otpVerifiedBadgeEl) otpVerifiedBadgeEl.style.display = 'none';
    }

    if (mobileEl) {
        mobileEl.addEventListener('input', () => {
            const currentNorm = normalizeFeedbackMobile(mobileEl.value);
            if (verifiedPhoneNormalized && currentNorm !== verifiedPhoneNormalized) {
                resetOtpVerificationState();
                if (otpGroupEl) otpGroupEl.style.display = 'none';
            }
        });
    }

    if (configuredOtpEndpoint) {
        (async function checkOtpEndpointCapability() {
            try {
                const res = await fetch(configuredOtpEndpoint, { method: 'GET' });
                const data = await res.json().catch(() => null);
                if (res.ok && data && data.ok && data.otpRequired) {
                    otpRequiredOnServer = true;
                    if (otpSendBtn) otpSendBtn.style.display = 'inline-flex';
                }
            } catch {
                otpRequiredOnServer = false;
            }
        })();
    }

    if (otpSendBtn) {
        otpSendBtn.addEventListener('click', async () => {
            if (toastEl) toastEl.style.display = 'none';
            const normalizedPhone = normalizeFeedbackMobile(mobileEl?.value || '');
            if (!normalizedPhone) {
                showToast('error', 'Please enter a valid 10-digit Indian or E.164 mobile number before sending OTP.');
                mobileEl?.focus();
                return;
            }
            const resolvedCaptcha = siteKey
                ? turnstileToken
                : (humanCheckEl?.checked ? 'ashiana_turnstile_fallback_ok' : '');

            otpSendBtn.disabled = true;
            const prevLabel = otpSendBtn.textContent;
            otpSendBtn.textContent = 'Sending...';
            try {
                const res = await fetch(configuredOtpEndpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({
                        action: 'REQUEST',
                        mobile: normalizedPhone,
                        turnstileToken: resolvedCaptcha || 'ashiana_otp_precheck',
                        websiteUrl: honeypotEl?.value || '',
                    }),
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.ok || !data.challengeToken) {
                    showToast('error', data.error || 'Unable to send SMS OTP right now.');
                    otpSendBtn.disabled = false;
                    otpSendBtn.textContent = prevLabel;
                    return;
                }
                otpChallengeToken = String(data.challengeToken);
                if (otpGroupEl) otpGroupEl.style.display = 'flex';
                otpCodeEl?.focus();
                showToast('info', data.message || '6-digit SMS OTP sent to your mobile number.');

                let secondsLeft = 30;
                if (otpCooldownTimer) window.clearInterval(otpCooldownTimer);
                otpSendBtn.textContent = `Resend (${secondsLeft}s)`;
                otpCooldownTimer = window.setInterval(() => {
                    secondsLeft -= 1;
                    if (secondsLeft <= 0) {
                        window.clearInterval(otpCooldownTimer);
                        otpCooldownTimer = null;
                        otpSendBtn.disabled = false;
                        otpSendBtn.textContent = 'Resend OTP';
                    } else {
                        otpSendBtn.textContent = `Resend (${secondsLeft}s)`;
                    }
                }, 1000);
            } catch {
                showToast('error', 'Network error while requesting SMS OTP.');
                otpSendBtn.disabled = false;
                otpSendBtn.textContent = prevLabel;
            }
        });
    }

    if (otpVerifyBtn) {
        otpVerifyBtn.addEventListener('click', async () => {
            if (toastEl) toastEl.style.display = 'none';
            const normalizedPhone = normalizeFeedbackMobile(mobileEl?.value || '');
            const code = (otpCodeEl?.value || '').trim();
            if (!normalizedPhone || !otpChallengeToken) {
                showToast('error', 'Please click Send OTP first.');
                return;
            }
            if (!/^\d{6}$/.test(code)) {
                showToast('error', 'Please enter the 6-digit OTP sent to your phone.');
                otpCodeEl?.focus();
                return;
            }

            otpVerifyBtn.disabled = true;
            const prevLabel = otpVerifyBtn.textContent;
            otpVerifyBtn.textContent = 'Verifying...';
            try {
                const res = await fetch(configuredOtpEndpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({
                        action: 'VERIFY',
                        mobile: normalizedPhone,
                        code,
                        challengeToken: otpChallengeToken,
                    }),
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.ok || !data.mobileVerificationToken) {
                    showToast('error', data.error || 'Invalid OTP code. Please try again.');
                    return;
                }
                mobileVerificationToken = String(data.mobileVerificationToken);
                verifiedPhoneNormalized = normalizedPhone;
                if (otpGroupEl) otpGroupEl.style.display = 'none';
                if (otpVerifiedBadgeEl) otpVerifiedBadgeEl.style.display = 'inline-flex';
                showToast('success', 'Mobile number verified! You can now send your feedback.');
            } catch {
                showToast('error', 'Network error while verifying OTP.');
            } finally {
                otpVerifyBtn.disabled = false;
                otpVerifyBtn.textContent = prevLabel;
            }
        });
    }

    if (siteKey && turnstileWidgetEl) {
        if (captchaFallbackEl) captchaFallbackEl.style.display = 'none';
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = () => {
            if (window.turnstile) {
                window.turnstile.render(turnstileWidgetEl, {
                    sitekey: siteKey,
                    callback: (token) => { turnstileToken = token; },
                    'expired-callback': () => { turnstileToken = ''; },
                    'error-callback': () => {
                        turnstileToken = '';
                        showToast('error', 'Verification check encountered an error. Please refresh and try again.');
                    },
                });
            }
        };
        script.onerror = () => {
            if (captchaFallbackEl) captchaFallbackEl.style.display = 'flex';
            showToast('error', 'Could not load Cloudflare Turnstile verification. Please check your connection or use email committee@ashianasociety.com.');
        };
        document.head.appendChild(script);
    }

    if (messageEl && charCounterEl) {
        messageEl.addEventListener('input', () => {
            charCounterEl.textContent = `${messageEl.value.length} / 1000`;
        });
    }

    function showToast(kind, text, referenceNumber) {
        if (!toastEl) return;
        const kindClass =
            kind === 'success'
                ? 'alert-success'
                : kind === 'info'
                    ? 'alert-info'
                    : 'alert-error';
        toastEl.className = `alert-box ${kindClass}`;
        toastEl.textContent = '';

        const msgEl = document.createElement('p');
        msgEl.className = 'fb-toast-msg';
        msgEl.textContent = text;
        toastEl.appendChild(msgEl);

        if (kind === 'success' && referenceNumber) {
            const refBox = document.createElement('div');
            refBox.className = 'fb-ref-box';

            const refLeft = document.createElement('div');
            refLeft.style.display = 'flex';
            refLeft.style.flexWrap = 'wrap';
            refLeft.style.alignItems = 'center';
            refLeft.style.gap = '0.45rem';

            const refLabel = document.createElement('span');
            refLabel.className = 'fb-ref-label';
            refLabel.textContent = 'Reference Number:';

            const refCode = document.createElement('code');
            refCode.className = 'fb-ref-code';
            refCode.textContent = referenceNumber;

            refLeft.appendChild(refLabel);
            refLeft.appendChild(refCode);

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'fb-ref-copy-btn';
            copyBtn.textContent = 'Copy Ref No.';
            copyBtn.addEventListener('click', async () => {
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(referenceNumber);
                        copyBtn.textContent = 'Copied!';
                        window.setTimeout(() => {
                            copyBtn.textContent = 'Copy Ref No.';
                        }, 2000);
                    }
                } catch {
                    copyBtn.textContent = 'Select & Copy';
                }
            });

            refBox.appendChild(refLeft);
            refBox.appendChild(copyBtn);
            toastEl.appendChild(refBox);
        }

        toastEl.style.display = 'block';
    }

    function generateFallbackFeedbackNumber() {
        if (window.crypto && window.crypto.getRandomValues) {
            const arr = new Uint32Array(1);
            window.crypto.getRandomValues(arr);
            return String(1 + (arr[0] % 9999)).padStart(4, '0');
        }
        return String(Math.floor(1 + Math.random() * 9999)).padStart(4, '0');
    }

    function formatFeedbackReferenceNumber(seqDigits, buildingRoom) {
        const padded = String(seqDigits).replace(/[^\d]/g, '').padStart(4, '0') || '0001';
        const cleanUnit = buildingRoom.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
        return `FB-${padded} / ${cleanUnit}`;
    }

    function getIstTimestampString() {
        try {
            return new Intl.DateTimeFormat('en-IN', {
                timeZone: 'Asia/Kolkata',
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
            }).format(new Date());
        } catch {
            return new Date().toISOString();
        }
    }

    async function logFeedbackToGoogleSheet(entry) {
        const candidates = getSheetsWebhookCandidates();
        const fallbackSeq = generateFallbackFeedbackNumber();
        const fallbackRef = formatFeedbackReferenceNumber(fallbackSeq, entry.buildingRoom);
        if (!candidates.length) {
            return { feedbackNumber: fallbackSeq, referenceNumber: fallbackRef, logged: false };
        }

        for (const candidateUrl of candidates) {
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timerId = controller ? window.setTimeout(() => controller.abort(), 7000) : null;
            try {
                const res = await fetch(candidateUrl, {
                    method: 'POST',
                    redirect: 'follow',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify(entry),
                    ...(controller ? { signal: controller.signal } : {}),
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok && data.ok && data.referenceNumber && data.feedbackNumber) {
                    return {
                        feedbackNumber: String(data.feedbackNumber),
                        referenceNumber: String(data.referenceNumber),
                        logged: true,
                    };
                }
            } catch {
                // Try fallback URL or local sequence
            } finally {
                if (timerId !== null) window.clearTimeout(timerId);
            }
        }
        return { feedbackNumber: fallbackSeq, referenceNumber: fallbackRef, logged: false };
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (toastEl) toastEl.style.display = 'none';

        const name = (nameEl?.value || '').trim();
        const flat = (flatEl?.value || '').trim();
        const mobile = (mobileEl?.value || '').trim();
        const email = (emailEl?.value || '').trim();
        const subject = (subjectEl?.value || '').trim();
        const message = (messageEl?.value || '').trim();
        const consent = Boolean(consentEl?.checked);
        const websiteUrl = honeypotEl?.value || '';

        if (name.length < 2) {
            showToast('error', 'Please enter your full name (at least 2 characters).');
            nameEl?.focus();
            return;
        }
        if (flat.length < 2 || flat.length > 40) {
            showToast('error', 'Please enter your mandatory Building Number / Room Number (e.g. AL-6 / Bldg 2 - 204).');
            flatEl?.focus();
            return;
        }
        const normalizedMobile = normalizeFeedbackMobile(mobile);
        if (!normalizedMobile) {
            showToast('error', 'Please enter a valid mandatory 10-digit Indian or E.164 mobile number (e.g. +91 98XXXXXXXX).');
            mobileEl?.focus();
            return;
        }
        const normalizedEmail = email.toLowerCase();
        if (!isValidFeedbackEmail(normalizedEmail)) {
            showToast('error', 'Please enter a valid mandatory email address (e.g. name@example.com).');
            emailEl?.focus();
            return;
        }
        if (otpRequiredOnServer && (!mobileVerificationToken || verifiedPhoneNormalized !== normalizedMobile)) {
            showToast('error', 'Please verify your mobile number using the SMS OTP before submitting feedback.');
            if (otpSendBtn) otpSendBtn.focus();
            return;
        }
        if (subject.length < 3 || subject.length > 140) {
            showToast('error', 'Please enter a feedback subject (3 to 140 characters).');
            subjectEl?.focus();
            return;
        }
        if (message.length < 5 || message.length > 1000) {
            showToast('error', 'Please enter a message between 5 and 1000 characters.');
            messageEl?.focus();
            return;
        }
        if (!consent) {
            showToast('error', 'Please confirm the consent checkbox before submitting.');
            consentEl?.focus();
            return;
        }

        const resolvedCaptcha = siteKey
            ? turnstileToken
            : (humanCheckEl?.checked ? 'ashiana_turnstile_fallback_ok' : '');
        if (!resolvedCaptcha) {
            showToast('error', 'Please complete the human verification check.');
            return;
        }

        if (websiteUrl.trim().length > 0) {
            showToast('error', 'Unable to submit form. Please refresh and try again.');
            return;
        }

        const customApiUrl = (window.ASHIANA_FEEDBACK_API_URL || '').trim();
        const defaultEndpoint = 'https://formsubmit.co/ajax/committee@ashianasociety.com';
        const endpoint = customApiUrl || form.getAttribute('data-feedback-api') || defaultEndpoint;
        let isFormSubmit = false;
        try {
            const parsedHost = new URL(endpoint, window.location.origin).hostname.toLowerCase();
            isFormSubmit = parsedHost === 'formsubmit.co' || parsedHost.endsWith('.formsubmit.co');
        } catch {
            isFormSubmit = false;
        }
        const originalSubmitText = submitLabel ? submitLabel.textContent : 'Send Feedback to Committee';

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('is-sending');
        }
        if (submitLabel) submitLabel.textContent = 'Sending...';

        const timestampIst = getIstTimestampString();
        let sheetInfo = null;
        if (isFormSubmit) {
            sheetInfo = await logFeedbackToGoogleSheet({
                name,
                buildingRoom: flat,
                flat,
                mobile: normalizedMobile,
                email: normalizedEmail,
                subject,
                message,
                timestampIst,
                source: 'ashianasociety.com',
            });
        }

        const payload = isFormSubmit
            ? {
                  Reference_Number: sheetInfo.referenceNumber,
                  Feedback_Number: sheetInfo.feedbackNumber,
                  Name: name,
                  Building_Number_Room_Number: flat,
                  Mobile: normalizedMobile,
                  email: normalizedEmail,
                  _cc: normalizedEmail,
                  Subject: subject,
                  Submitted_IST: timestampIst,
                  Message: message,
                  _subject: `[${sheetInfo.referenceNumber}] ${subject}`,
                  _template: 'table',
                  _captcha: 'false',
                  _honey: websiteUrl,
              }
            : {
                  name,
                  flat,
                  mobile: normalizedMobile,
                  email: normalizedEmail,
                  subject,
                  message,
                  consent: true,
                  turnstileToken: resolvedCaptcha,
                  ...(mobileVerificationToken ? { mobileVerificationToken } : {}),
                  websiteUrl,
              };

        try {
            const resp = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify(payload),
            });

            const data = await resp.json().catch(() => ({}));
            const formSubmitSucceeded = isFormSubmit && (data.success === true || data.success === 'true');
            const apiSucceeded = !isFormSubmit && Boolean(data.ok);

            if (!resp.ok || (!formSubmitSucceeded && !apiSucceeded)) {
                const msg = typeof data.message === 'string' ? data.message : '';
                if (isFormSubmit && msg.toLowerCase().includes('activat')) {
                    showToast(
                        'info',
                        'One-time activation needed: FormSubmit has sent an activation email to committee@ashianasociety.com. Click "Activate Form" in that email once, then submit again.'
                    );
                    return;
                }
                showToast(
                    'error',
                    data.error || msg || 'Unable to send feedback right now. Please try again shortly.'
                );
                return;
            }

            const finalRefNumber = isFormSubmit
                ? sheetInfo.referenceNumber
                : (data.referenceNumber ||
                    formatFeedbackReferenceNumber(generateFallbackFeedbackNumber(), flat));

            const knownCount = isFormSubmit && sheetInfo && sheetInfo.logged
                ? parseInt(sheetInfo.feedbackNumber, 10)
                : (typeof data.feedbackCount === 'number' ? data.feedbackCount : undefined);
            bumpCloudFeedbackCounter(knownCount);

            showToast(
                'success',
                (!isFormSubmit && data.message
                    ? `${data.message}${data.senderCopySent ? ` A copy has been sent to ${normalizedEmail}.` : ''}`
                    : `Thank you! Your feedback has been sent to committee@ashianasociety.com and a copy has been sent to ${normalizedEmail}. Please save your reference number below.`),
                finalRefNumber
            );
            form.reset();
            resetOtpVerificationState();
            if (otpGroupEl) otpGroupEl.style.display = 'none';
            if (charCounterEl) charCounterEl.textContent = '0 / 1000';
            turnstileToken = '';
            if (siteKey && window.turnstile && turnstileWidgetEl) {
                window.turnstile.reset(turnstileWidgetEl);
            }
        } catch {
            showToast('error', 'Network error while sending feedback. Please check your connection and try again.');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.classList.remove('is-sending');
            }
            if (submitLabel) submitLabel.textContent = originalSubmitText;
        }
    });
});

// 11. Accessible Navigation Dropdown Toggle & Keyboard Escape Support
document.addEventListener('DOMContentLoaded', () => {
    const dropdowns = document.querySelectorAll('.nav-dropdown');
    dropdowns.forEach((dd) => {
        const toggle = dd.querySelector('.nav-dropdown-toggle');
        if (!toggle) return;
        toggle.addEventListener('click', (e) => {
            e.preventDefault();
            const isOpen = dd.classList.toggle('open');
            toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });
    });

    document.addEventListener('click', (e) => {
        dropdowns.forEach((dd) => {
            if (!dd.contains(e.target)) {
                dd.classList.remove('open');
                const toggle = dd.querySelector('.nav-dropdown-toggle');
                if (toggle) toggle.setAttribute('aria-expanded', 'false');
            }
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            dropdowns.forEach((dd) => {
                dd.classList.remove('open');
                const toggle = dd.querySelector('.nav-dropdown-toggle');
                if (toggle) toggle.setAttribute('aria-expanded', 'false');
            });
            const nav = document.getElementById('mainNav');
            if (nav && nav.classList.contains('active')) {
                nav.classList.remove('active');
                const btnIcon = document.querySelector('#mobileMenuBtn i');
                if (btnIcon) btnIcon.className = 'fas fa-bars';
            }
        }
    });
});

// 12. Fixed Watermarked Redevelopment Activity Tracker Toggle
document.addEventListener('DOMContentLoaded', () => {
    const dock = document.getElementById('floatingRedevTracker');
    const toggleBtn = document.getElementById('floatingTrackerToggle');
    if (!dock || !toggleBtn) return;

    toggleBtn.addEventListener('click', () => {
        const minimized = dock.classList.toggle('is-minimized');
        toggleBtn.setAttribute('aria-expanded', minimized ? 'false' : 'true');
        toggleBtn.setAttribute(
            'aria-label',
            minimized ? 'Expand Redevelopment Activity Tracker' : 'Minimize Redevelopment Activity Tracker'
        );
    });
});

// 13. Subtle Scroll Reveal Animations
document.addEventListener('DOMContentLoaded', () => {
    const prefersReducedMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || !('IntersectionObserver' in window)) return;

    const targets = Array.from(document.querySelectorAll(
        '.section-header, .progress-tracker, .sgbm2-photo-card, .society-info-card, .committee-card, .timeline-panel, #feedback-form'
    ));
    if (!targets.length) return;

    const viewportCutoff = window.innerHeight * 0.94;
    const deferredTargets = targets.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top > viewportCutoff;
    });
    if (!deferredTargets.length) return;

    const revealElement = (el, staggerIndex = 0) => {
        if (!el.classList.contains('reveal-pending')) return;
        const delayMs = Math.min(staggerIndex, 3) * 55;
        el.style.transitionDelay = `${delayMs}ms`;
        requestAnimationFrame(() => {
            el.classList.add('is-revealed');
        });
        window.setTimeout(() => {
            el.classList.remove('reveal-pending', 'is-revealed');
            el.style.transitionDelay = '';
        }, 700 + delayMs);
    };

    deferredTargets.forEach((el) => {
        el.classList.add('reveal-pending');
    });

    const observer = new IntersectionObserver((entries, obs) => {
        let batchIndex = 0;
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            revealElement(entry.target, batchIndex++);
            obs.unobserve(entry.target);
        });
    }, {
        rootMargin: '0px 0px -32px 0px',
        threshold: 0.05
    });

    deferredTargets.forEach((el) => observer.observe(el));
});
