// Main page script: AC credit check, live stats, background canvas, language and bus schedule.
// --- Translations ---
const translations = {
    en: TRANSLATIONS_EN,
    zh: TRANSLATIONS_ZH
};

// --- State Variables ---
// Each language has its own URL so search engines index both: / (zh-TW) and /en/.
// ?lang= is still honoured for old links.
const LANG_PATHS = { zh: '/', en: '/en/' };
function langFromUrl() {
    const param = new URLSearchParams(window.location.search).get('lang');
    if (param === 'en' || param === 'zh') return param;
    return window.location.pathname.startsWith('/en') ? 'en' : 'zh';
}
let currentLang = langFromUrl();
let isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
let dormType = '1'; // '1' = Male, '0' = Female
let roomID = '';
let isValid = false;
let isLoading = false;
let stats = null;
let hasSearchedFemale = false;
let lastResultDormType = null;
let lastResultRoomID = null;

// --- Update Result Visibility ---
function updateResultVisibility() {
    // Hide result if on female dorm and hasn't searched female yet, unless we have a cached result for current inputs
    if (dormType === '0' && !hasSearchedFemale && !(lastResultDormType === dormType && lastResultRoomID === roomID)) {
        resultCard.classList.add('hidden');
    } else if (lastResultDormType === dormType && lastResultRoomID === roomID) {
        resultCard.classList.remove('hidden');
    }
}
const htmlRoot = document.documentElement;
const btnLang = document.getElementById('btn-lang');
const langText = document.getElementById('langText');
const btnContact = document.getElementById('btn-contact');
const contactText = document.getElementById('contactText');
const btnTheme = document.getElementById('btn-theme');
const iconSun = document.getElementById('icon-sun');
const iconMoon = document.getElementById('icon-moon');

// Form & Sliding elements
const form = document.getElementById('checkForm');
const inputRoom = document.getElementById('roomID');
const btnMale = document.getElementById('btn-male');
const btnFemale = document.getElementById('btn-female');
const sliderBg = document.getElementById('slider-bg');
const validationBadge = document.getElementById('validationBadge');
const badgeValid = document.getElementById('badgeValid');
const badgeInvalid = document.getElementById('badgeInvalid');
const btnSubmit = document.getElementById('btnSubmit');
const btnText = document.getElementById('btnText');
const loadingIcon = document.getElementById('loadingIcon');

// Feedback elements
const errorContainer = document.getElementById('errorContainer');
const errorMessage = document.getElementById('errorMessage');
const resultCard = document.getElementById('resultCard');
const resultCredits = document.getElementById('resultCredits');
const resultRoomInfo = document.getElementById('resultRoomInfo');

// Stats elements
const statToday = document.getElementById('statToday');
const statThisWeek = document.getElementById('statThisWeek');
const statMonthly = document.getElementById('statMonthly');
const statTotal = document.getElementById('statTotal');

// --- Language Switcher ---
function updateLanguage() {
    const t = translations[currentLang];
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (t[key]) {
            if (el.tagName === 'INPUT') el.placeholder = t[key];
            else el.textContent = t[key];
        }
    });
    inputRoom.placeholder = t.placeholder;
    langText.textContent = currentLang === 'en' ? 'EN' : '中';
    htmlRoot.lang = currentLang === 'en' ? 'en' : 'zh-TW';
    document.title = t.seoTitle;
    document.dispatchEvent(new Event('langchange'));

    // Update bus summary if bus elements exist
    if (busCountdown) renderBusSchedule();

    // Update button text contextually if loading
    if (isLoading) {
        btnText.textContent = t.btnConnecting;
    }
}

function setLanguageUrl(push) {
    const newUrl = new URL(window.location);
    newUrl.pathname = LANG_PATHS[currentLang];
    newUrl.searchParams.delete('lang');
    if (newUrl.href === window.location.href) return;
    if (push) window.history.pushState({}, '', newUrl);
    else window.history.replaceState({}, '', newUrl);
}

btnLang.addEventListener('click', () => {
    currentLang = currentLang === 'en' ? 'zh' : 'en';
    // Switch to the language's own URL so shareable links and reloads keep it
    setLanguageUrl(true);
    updateLanguage();
});

window.addEventListener('popstate', () => {
    const lang = langFromUrl();
    if (lang === currentLang) return;
    currentLang = lang;
    updateLanguage();
});

// --- Contact Me: Copy Email ---
const EMAIL = 'aaron@jieren.my.id';
btnContact.addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(EMAIL);
    } catch {
        // Fallback for browsers without clipboard API
        const ta = document.createElement('textarea');
        ta.value = EMAIL;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    }
    // Show the email on the button so user knows what was copied
    const originalText = contactText.textContent;
    contactText.textContent = EMAIL;
    btnContact.classList.add('!bg-green-50', '!dark:bg-green-900/40', '!text-green-600', '!dark:!text-green-400', '!border-green-200', '!dark:!border-green-800');
    setTimeout(() => {
        contactText.textContent = originalText;
        btnContact.classList.remove('!bg-green-50', '!dark:bg-green-900/40', '!text-green-600', '!dark:!text-green-400', '!border-green-200', '!dark:!border-green-800');
    }, 2000);
});

// --- Theme Switcher ---
btnTheme.addEventListener('click', () => {
    isDark = !isDark;
    if (isDark) {
        htmlRoot.classList.add('dark');
        iconSun.classList.add('hidden');
        iconMoon.classList.remove('hidden');
    } else {
        htmlRoot.classList.remove('dark');
        iconSun.classList.remove('hidden');
        iconMoon.classList.add('hidden');
    }
});

// --- Sliding Dorm Type Selector ---
function setDormType(type) {
    dormType = type;
    if (dormType === '1') {
        sliderBg.classList.replace('translate-x-full', 'translate-x-0');
        btnMale.className = "relative flex-1 flex justify-center items-center py-1.5 sm:py-2.5 text-xs sm:text-sm font-medium z-10 rounded-md sm:rounded-lg transition-colors duration-300 text-blue-600 dark:text-blue-400";
        btnFemale.className = "relative flex-1 flex justify-center items-center py-1.5 sm:py-2.5 text-xs sm:text-sm font-medium z-10 rounded-md sm:rounded-lg transition-colors duration-300 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200";
    } else {
        sliderBg.classList.replace('translate-x-0', 'translate-x-full');
        btnMale.className = "relative flex-1 flex justify-center items-center py-1.5 sm:py-2.5 text-xs sm:text-sm font-medium z-10 rounded-md sm:rounded-lg transition-colors duration-300 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200";
        btnFemale.className = "relative flex-1 flex justify-center items-center py-1.5 sm:py-2.5 text-xs sm:text-sm font-medium z-10 rounded-md sm:rounded-lg transition-colors duration-300 text-pink-600 dark:text-pink-400";
    }
    updateResultVisibility();
}
btnMale.addEventListener('click', () => setDormType('1'));
btnFemale.addEventListener('click', () => setDormType('0'));

// --- Input Validation ---
inputRoom.addEventListener('input', (e) => {
    roomID = e.target.value.toUpperCase();
    e.target.value = roomID; // enforce uppercase visually

    const regex = /^[a-zA-Z]\d{3}$/;
    isValid = regex.test(roomID);

    // Update result visibility
    updateResultVisibility();

    if (roomID.length > 0) {
        validationBadge.classList.remove('hidden');
        if (isValid) {
            badgeValid.classList.remove('hidden');
            badgeInvalid.classList.add('hidden');
        } else {
            badgeValid.classList.add('hidden');
            badgeInvalid.classList.remove('hidden');
        }
    } else {
        validationBadge.classList.add('hidden');
    }
    btnSubmit.disabled = !isValid || isLoading;
});

// --- Form Submission & API Call ---
form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isValid) return;

    // Skip if already showing the same result
    if (lastResultDormType === dormType && lastResultRoomID === roomID) {
        return;
    }

    // Set Loading state
    isLoading = true;
    btnSubmit.disabled = true;
    btnText.textContent = translations[currentLang].btnConnecting;
    loadingIcon.classList.remove('hidden');
    errorContainer.classList.add('hidden');
    resultCard.classList.add('hidden');

    const formattedRoomID = roomID;
    const targetUrl = `http://203.72.75.10:808/Dormitory/GetRoomInfoByID?ID=${formattedRoomID}&SEX=${dormType}`;

    const proxyUrl = `https://ac-proxy.pres26aaron.workers.dev/?url=${encodeURIComponent(targetUrl)}`;

    let success = false;
    let textData = "";

    try {
        const response = await fetch(proxyUrl);
        if (response.ok) {
            textData = await response.text();
            if (textData && textData.includes('剩餘金額')) {
                success = true;
            } else if (textData && textData.includes('查無此房號')) {
                throw new Error(translations[currentLang].errNotFound);
            }
        }

        if (!success) throw new Error(translations[currentLang].errProxy);

        // Parse Result
        const match = textData.match(/[\d.]+/);
        const credits = match ? match[0] : '0.00';

        // Show Result
        resultCredits.textContent = credits;
        const dormName = dormType === '1' ? translations[currentLang].maleDorm : translations[currentLang].femaleDorm;
        resultRoomInfo.textContent = `${dormName} ${translations[currentLang].room} ${formattedRoomID}`;
        resultCard.classList.remove('hidden');

        // Update last result tracking
        lastResultDormType = dormType;
        lastResultRoomID = roomID;

        // Mark as searched for female if applicable
        if (dormType === '0') hasSearchedFemale = true;

    } catch (err) {
        // Promise.any() throws AggregateError when all proxies fail
        const msg = (err instanceof AggregateError || err.message === 'All promises were rejected')
            ? translations[currentLang].errProxy
            : (err.message || translations[currentLang].errFetch);
        errorMessage.textContent = msg;
        errorContainer.classList.remove('hidden');
    } finally {
        // Reset Loading state
        isLoading = false;
        btnSubmit.disabled = !isValid;
        btnText.textContent = translations[currentLang].btnCheck;
        loadingIcon.classList.add('hidden');
    }
});

// --- Fetch Stats ---
function getStatValue(keyLower, keyUpper, keySpaced) {
    if (!stats) return '-';
    if (stats[keyLower] !== undefined && stats[keyLower] !== null) return stats[keyLower];
    if (stats[keyUpper] !== undefined && stats[keyUpper] !== null) return stats[keyUpper];
    if (keySpaced && stats[keySpaced] !== undefined && stats[keySpaced] !== null) return stats[keySpaced];
    return '-';
}

async function fetchStats() {
    const targetUrl = 'https://acdorm.pres26aaron.workers.dev/';
    const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`;

    // Get Stats (with credentials to avoid counting refresh as view)
    try {
        let res = await fetch(targetUrl, { method: 'GET', credentials: 'include' });
        if (!res.ok) throw new Error("Direct fetch blocked");
        stats = await res.json();
    } catch (err) {
        try {
            let proxyRes = await fetch(proxyUrl, { method: 'GET' });
            if (proxyRes.ok) stats = await proxyRes.json();
        } catch (proxyErr) {
            console.warn("Stats fetch skipped.");
        }
    }

    // Update UI Stats
    if (stats) {
        statToday.textContent = getStatValue('today', 'Today');
        statThisWeek.textContent = getStatValue('this_week', 'This Week');
        statMonthly.textContent = getStatValue('monthly', 'Monthly', 'This Month');
        statTotal.textContent = getStatValue('total', 'Total');
    }
}

// --- Background Canvas Animation ---
function initCanvas() {
    const canvas = document.getElementById('bg-canvas');
    const ctx = canvas.getContext('2d');
    let particlesArray = [];
    let explosionsArray = [];
    let mouse = { x: null, y: null, radius: 150 };

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    window.addEventListener('mousemove', (e) => { mouse.x = e.x; mouse.y = e.y; });
    window.addEventListener('click', (e) => {
        for (let i = 0; i < 20; i++) explosionsArray.push(new Explosion(e.x, e.y));
    });

    window.addEventListener('resize', () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        particlesArray = [];
        createParticles();
    });

    class Particle {
        constructor() {
            this.x = Math.random() * canvas.width;
            this.y = Math.random() * canvas.height;
            this.size = Math.random() * 2 + 1;
            this.speedX = Math.random() * 1 - 0.5;
            this.speedY = Math.random() * 1 - 0.5;
        }
        update() {
            this.x += this.speedX;
            this.y += this.speedY;
            if (this.x > canvas.width || this.x < 0) this.speedX = -this.speedX;
            if (this.y > canvas.height || this.y < 0) this.speedY = -this.speedY;

            let dx = mouse.x - this.x;
            let dy = mouse.y - this.y;
            let distance = Math.sqrt(dx * dx + dy * dy);

            if (distance < mouse.radius) {
                ctx.beginPath();
                ctx.strokeStyle = isDark
                    ? `rgba(147, 197, 253, ${(1 - distance / mouse.radius) * 0.5})`
                    : `rgba(15, 23, 42, ${(1 - distance / mouse.radius) * 0.4})`;
                ctx.lineWidth = 1;
                ctx.moveTo(this.x, this.y);
                ctx.lineTo(mouse.x, mouse.y);
                ctx.stroke();
            }
        }
        draw() {
            ctx.fillStyle = isDark ? 'rgba(147, 197, 253, 0.4)' : 'rgba(15, 23, 42, 0.3)';
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    class Explosion {
        constructor(x, y) {
            this.x = x;
            this.y = y;
            this.speedX = Math.random() * 6 - 3;
            this.speedY = Math.random() * 6 - 3;
            this.size = Math.random() * 5 + 2;
            const darkColors = ['#00f7ff', '#3b82f6', '#ffffff'];
            const lightColors = ['#0f172a', '#1e293b', '#334155'];
            const colors = isDark ? darkColors : lightColors;
            this.color = colors[Math.floor(Math.random() * colors.length)];
        }
        update() {
            this.x += this.speedX;
            this.y += this.speedY;
            if (this.size > 0.1) this.size -= 0.1;
        }
        draw() {
            ctx.fillStyle = this.color;
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function createParticles() {
        const isMobile = window.innerWidth < 768;
        const densityDivider = isMobile ? 25000 : 12000;
        const numberOfParticles = (canvas.height * canvas.width) / densityDivider;
        for (let i = 0; i < numberOfParticles; i++) {
            particlesArray.push(new Particle());
        }
    }

    function animate() {
        requestAnimationFrame(animate);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = 0; i < particlesArray.length; i++) {
            particlesArray[i].update();
            particlesArray[i].draw();

            for (let j = i; j < particlesArray.length; j++) {
                let dx = particlesArray[i].x - particlesArray[j].x;
                let dy = particlesArray[i].y - particlesArray[j].y;
                let distance = Math.sqrt(dx * dx + dy * dy);
                if (distance < 100) {
                    ctx.beginPath();
                    ctx.strokeStyle = isDark
                        ? `rgba(147, 197, 253, ${(1 - distance / 100) * 0.2})`
                        : `rgba(15, 23, 42, ${(1 - distance / 100) * 0.2})`;
                    ctx.lineWidth = 0.5;
                    ctx.moveTo(particlesArray[i].x, particlesArray[i].y);
                    ctx.lineTo(particlesArray[j].x, particlesArray[j].y);
                    ctx.stroke();
                }
            }
        }

        for (let i = 0; i < explosionsArray.length; i++) {
            explosionsArray[i].update();
            explosionsArray[i].draw();
            if (explosionsArray[i].size <= 0.2) {
                explosionsArray.splice(i, 1);
                i--;
            }
        }
    }

    createParticles();
    animate();
}

// --- Footer Expand Logic ---
const footerContent = document.getElementById('footerContent');
const footerExpandBtn = document.getElementById('footerExpandBtn');
const expandIcon = document.getElementById('expandIcon');
let isFooterExpanded = false;

function toggleFooter() {
    if (window.innerWidth >= 768) return; // Only apply on mobile
    isFooterExpanded = !isFooterExpanded;

    if (isFooterExpanded) {
        footerContent.classList.replace('max-h-[20px]', 'max-h-[300px]');
        footerContent.classList.replace('opacity-40', 'opacity-100');
        expandIcon.classList.add('rotate-180');
        footerExpandBtn.querySelector('span').textContent = currentLang === 'en' ? 'Show less' : '隱藏內容';
    } else {
        footerContent.classList.replace('max-h-[300px]', 'max-h-[20px]');
        footerContent.classList.replace('opacity-100', 'opacity-40');
        expandIcon.classList.remove('rotate-180');
        footerExpandBtn.querySelector('span').textContent = translations[currentLang].readMore;
    }
}

footerContent.addEventListener('click', toggleFooter);
footerExpandBtn.addEventListener('click', toggleFooter);

window.addEventListener('resize', () => {
    if (window.innerWidth >= 768) {
        // Ensure desktop shows all text
        footerContent.classList.remove('max-h-[20px]', 'max-h-[300px]');
        footerContent.classList.replace('opacity-100', 'opacity-40'); // reset baseline opacity
        isFooterExpanded = false;
        expandIcon.classList.remove('rotate-180');
    } else {
        // Reset to mobile default
        footerContent.classList.add(isFooterExpanded ? 'max-h-[300px]' : 'max-h-[20px]');
    }
});

// --- Bus Schedule ---
const CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSyxijKX2m27fSmnP5b1nEYvR3HU6lGeVbIEYbG_5bVew6rF-3VWWjYwxJbwaH8llF-msq8L20De_hJ/pub?output=csv';

const LOCATIONS = {
    main: { en: 'Main', zh: '中央' },
    jieren: { en: 'Jieren', zh: '介仁' },
    jianguo: { en: 'Jianguo', zh: '建國' }
};

let busSchedule = {
    'main-jieren': { from: 'main', to: 'jieren', times: [] },
    'jieren-main': { from: 'jieren', to: 'main', times: [] },
    'main-jianguo': { from: 'main', to: 'jianguo', times: [] },
    'jianguo-main': { from: 'jianguo', to: 'main', times: [] },
    'jieren-jianguo': { from: 'jieren', to: 'jianguo', times: [] },
    'jianguo-jieren': { from: 'jianguo', to: 'jieren', times: [] }
};
let busCsvLoaded = false;
let busCsvError = false;
let busScheduleDates = {};
let currentBusDate = '';

let currentBusRoute = 'main-jieren';
let busRefreshInterval = null;
let isBusExpanded = false;

const busToggleBtn = document.getElementById('busToggleBtn');
const busContent = document.getElementById('busContent');
const busExpandIcon = document.getElementById('busExpandIcon');
const busTabs = document.getElementById('busTabs');
const busCountdown = document.getElementById('busCountdown');
const busCountdownLabel = document.getElementById('busCountdownLabel');
const busCountdownBox = document.getElementById('busCountdownBox');
const busDepartures = document.getElementById('busDepartures');
const busDayTypeBadge = document.getElementById('busDayTypeBadge');
const busNextSummary = document.getElementById('busNextSummary');
const busCard = document.getElementById('busCard');
const busIcon = document.getElementById('busIcon');
const busNextLabel = document.getElementById('busNextLabel');
const busDateTabs = document.getElementById('busDateTabs');

function getTaiwanTime() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60 * 1000;
    return new Date(utcMs + 8 * 60 * 60 * 1000);
}

function getTodayDateString() {
    const t = getTaiwanTime();
    return `${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()}`;
}

function parseTime(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
}

function getLocationKey(colIndex) {
    const map = { 7: 'main', 8: 'jieren', 9: 'jianguo', 10: 'jieren', 11: 'main', 12: 'jieren', 13: 'jianguo' };
    return map[colIndex] || null;
}

async function fetchBusSchedule() {
    try {
        const response = await fetch(CSV_URL);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const csvText = await response.text();
        const lines = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

        busScheduleDates = {};
        const todayStr = getTodayDateString();

        for (let i = 1; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line) continue;
            const cols = line.split(',');
            if (cols.length < 16) continue;

            const dateStr = cols[2] ? cols[2].trim() : '';
            if (!dateStr) continue;

            // Initialize date entry
            if (!busScheduleDates[dateStr]) {
                busScheduleDates[dateStr] = {};
                for (const key in busSchedule) {
                    busScheduleDates[dateStr][key] = { from: busSchedule[key].from, to: busSchedule[key].to, times: [] };
                }
            }

            const company = cols[14] ? cols[14].trim() : '';
            const typeCode = cols[15] ? cols[15].trim() : '';
            const typeName = cols[16] ? cols[16].trim() : '';

            // Build trip sequence from columns H-N (indices 7-13)
            const stops = [];
            for (let c = 7; c <= 13; c++) {
                const timeVal = cols[c] ? cols[c].trim() : '';
                if (timeVal) {
                    const loc = getLocationKey(c);
                    if (loc) stops.push({ time: timeVal, location: loc });
                }
            }

            // Create directional entries from consecutive stops
            for (let s = 0; s < stops.length - 1; s++) {
                const from = stops[s].location;
                const to = stops[s + 1].location;
                if (from === to) continue;
                const routeKey = `${from}-${to}`;
                if (busScheduleDates[dateStr][routeKey]) {
                    busScheduleDates[dateStr][routeKey].times.push({
                        time: stops[s].time, company, typeCode, typeName, from, to
                    });
                }
            }

            // Add indirect routes: main-jianguo and jianguo-main
            const hasMain = stops.some(s => s.location === 'main');
            const hasJianguo = stops.some(s => s.location === 'jianguo');
            if (hasMain && hasJianguo) {
                for (const stop of stops) {
                    if (stop.location === 'main') {
                        busScheduleDates[dateStr]['main-jianguo'].times.push({
                            time: stop.time, company, typeCode, typeName, from: 'main', to: 'jianguo'
                        });
                    }
                    if (stop.location === 'jianguo') {
                        busScheduleDates[dateStr]['jianguo-main'].times.push({
                            time: stop.time, company, typeCode, typeName, from: 'jianguo', to: 'main'
                        });
                    }
                }
            }
        }

        // Sort all times per date
        for (const dateStr in busScheduleDates) {
            for (const key in busScheduleDates[dateStr]) {
                busScheduleDates[dateStr][key].times.sort((a, b) => parseTime(a.time) - parseTime(b.time));
            }
        }

        // Default to today if available, else first available date
        currentBusDate = busScheduleDates[todayStr] ? todayStr : Object.keys(busScheduleDates)[0] || '';
        setBusDate(currentBusDate, false);
        updateBusDateTabsUI();

        busCsvLoaded = true;
        busCsvError = false;
    } catch (err) {
        console.error('Bus schedule fetch failed:', err);
        busCsvError = true;
        busCsvLoaded = true;
    }
}

function setBusDate(dateStr, shouldRender = true) {
    currentBusDate = dateStr;
    if (busScheduleDates[dateStr]) {
        for (const key in busSchedule) {
            busSchedule[key].times = busScheduleDates[dateStr][key].times.slice();
        }
    }
    if (shouldRender) {
        renderBusSchedule();
        updateBusDateTabsUI();
    }
}

function getNextBus(routeKey) {
    const taiwanTime = getTaiwanTime();
    const currentMinutes = taiwanTime.getHours() * 60 + taiwanTime.getMinutes();
    const schedule = busSchedule[routeKey];
    const times = schedule.times;

    if (!times || times.length === 0) {
        return { next: null, nextMinutes: Infinity, currentMinutes, remaining: [] };
    }

    let nextEntry = null;
    let nextMinutes = Infinity;

    for (const entry of times) {
        const mins = parseTime(entry.time);
        if (mins > currentMinutes && mins < nextMinutes) {
            nextMinutes = mins;
            nextEntry = entry;
        }
    }

    const remaining = times.filter(entry => parseTime(entry.time) > currentMinutes);
    return { next: nextEntry, nextMinutes, currentMinutes, remaining };
}

function formatMinutesDiff(currentMinutes, nextMinutes) {
    if (nextMinutes === null || nextMinutes === Infinity) return null;
    let diff = nextMinutes - currentMinutes;
    if (diff < 0) diff += 24 * 60;
    return diff;
}

function getTypeColorClass(typeCode) {
    if (typeCode === 'S') return 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300';
    if (typeCode === 'T') return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
}

function getTypeLabel(typeCode, typeName) {
    if (typeCode === 'S') return translations[currentLang].busTypeSchool || 'School Bus';
    if (typeCode === 'T') return translations[currentLang].busTypeTaxi || 'Taxi';
    return translations[currentLang].busTypeShuttle || 'Shuttle';
}

function getCompanyLabel(company) {
    if (company === '大豐') return 'Taxi';
    if (company === '世通') return 'Large Bus';
    if (company === '慈大') return 'TzuChi Bus';
    return company;
}

function renderBusSchedule() {
    const route = busSchedule[currentBusRoute];
    const times = route.times;
    const isToday = currentBusDate === getTodayDateString();

    let next = null, nextMinutes = Infinity, currentMinutes = 0;
    if (isToday) {
        ({ next, nextMinutes, currentMinutes } = getNextBus(currentBusRoute));
    }

    const fromName = LOCATIONS[route.from][currentLang] || LOCATIONS[route.from].en;
    const toName = LOCATIONS[route.to][currentLang] || LOCATIONS[route.to].en;

    // Show selected date
    busDayTypeBadge.textContent = currentBusDate;

    const diff = isToday ? formatMinutesDiff(currentMinutes, nextMinutes) : null;
    const fromLabel = translations[currentLang].fromLabel || 'From';
    const toLabel = translations[currentLang].toLabel || 'To';

    // Countdown color logic
    const countdownBox = document.getElementById('busCountdownBox');
    if (isToday && diff !== null && next) {
        busCountdown.textContent = String(diff);
        busCountdownLabel.textContent = translations[currentLang].minutesUntil || 'min';
        const minText = translations[currentLang].minutesUntil || 'min';
        const typeLabel = getTypeLabel(next.typeCode, next.typeName);
        busNextSummary.textContent = `${fromLabel}: ${fromName} | ${toLabel}: ${toName} | ${translations[currentLang].nextBus || 'Next'}: ${next.time} (${diff}${minText}) · ${typeLabel} · ${next.company}`;

        countdownBox.className = 'rounded-xl sm:rounded-2xl p-3 sm:p-5 text-center border transition-colors duration-300 ' +
            (diff <= 2
                ? 'bg-red-50/80 dark:bg-red-900/20 border-red-200 dark:border-red-800/50'
                : diff <= 5
                ? 'bg-amber-50/80 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800/50'
                : 'bg-emerald-50/80 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800/50');
        busCountdown.className = 'text-2xl sm:text-4xl font-black tracking-tight transition-colors duration-300 ' +
            (diff <= 2
                ? 'text-red-700 dark:text-red-300'
                : diff <= 5
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-emerald-700 dark:text-emerald-300');
        busCountdownLabel.className = 'text-[10px] sm:text-xs mt-1 transition-colors duration-300 ' +
            (diff <= 2
                ? 'text-red-600 dark:text-red-400'
                : diff <= 5
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400');

        // Update bus card border, icon, and label colors
        busCard.style.borderColor = diff <= 2 ? '#ef4444' : diff <= 5 ? '#eab308' : '#10b981';
        busIcon.style.color = diff <= 2 ? '#f87171' : diff <= 5 ? '#facc15' : '#34d399';
        busNextLabel.style.color = diff <= 2 ? '#f87171' : diff <= 5 ? '#facc15' : '#34d399';
    } else {
        busCountdown.textContent = '--';
        const fallbackText = !isToday
            ? (translations[currentLang].scheduleForDate || 'Schedule') + ': ' + currentBusDate
            : busCsvError
            ? (translations[currentLang].busError || 'Failed to load schedule')
            : (translations[currentLang].noMoreBuses || 'No more buses today');
        busCountdownLabel.textContent = fallbackText;
        busNextSummary.textContent = `${fromLabel}: ${fromName} | ${toLabel}: ${toName} | ${fallbackText}`;
        countdownBox.className = 'bg-gray-50/80 dark:bg-gray-900/20 border border-gray-200 dark:border-gray-700/50 rounded-xl sm:rounded-2xl p-3 sm:p-5 text-center transition-colors duration-300';
        busCountdown.className = 'text-2xl sm:text-4xl font-black text-gray-700 dark:text-gray-300 tracking-tight transition-colors duration-300';
        busCountdownLabel.className = 'text-[10px] sm:text-xs text-gray-600 dark:text-gray-400 mt-1 transition-colors duration-300';
        busCard.style.borderColor = '';
        busIcon.style.color = '';
        busNextLabel.style.color = '';
    }

    while (busDepartures.firstChild) {
        busDepartures.removeChild(busDepartures.firstChild);
    }
    if (times && times.length > 0) {
        times.forEach(entry => {
            const tMins = parseTime(entry.time);
            const isPast = isToday && tMins <= currentMinutes;
            const isNext = isToday && next && entry.time === next.time && entry.company === next.company && entry.typeCode === next.typeCode;
            const el = document.createElement('div');
            el.className = `flex flex-col items-center justify-center px-1 py-1 sm:px-2 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-medium transition-colors gap-0.5
                ${isNext ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 font-bold' :
                isPast ? 'bg-gray-50 dark:bg-gray-800/30 text-gray-400 dark:text-gray-600 line-through opacity-60' :
                'bg-gray-100 dark:bg-gray-800/50 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700/50'}`;
            const typeColor = getTypeColorClass(entry.typeCode);
            const typeLabel = getTypeLabel(entry.typeCode, entry.typeName);
            const companyLabel = getCompanyLabel(entry.company);
            const timeSpan = document.createElement('span');
            timeSpan.className = 'font-bold text-xs sm:text-sm leading-tight';
            timeSpan.textContent = entry.time;

            const infoDiv = document.createElement('div');
            infoDiv.className = 'flex items-center gap-0.5 leading-tight';
            infoDiv.title = `${typeLabel} · ${entry.company}`;

            const typeBadge = document.createElement('span');
            typeBadge.className = `px-1 rounded text-[10px] sm:text-xs font-bold ${typeColor}`;
            typeBadge.textContent = entry.typeCode || '?';

            const companySpan = document.createElement('span');
            companySpan.className = 'text-[10px] sm:text-xs text-gray-500 dark:text-gray-400';
            companySpan.textContent = companyLabel;

            infoDiv.appendChild(typeBadge);
            infoDiv.appendChild(companySpan);
            el.appendChild(timeSpan);
            el.appendChild(infoDiv);
            busDepartures.appendChild(el);
        });
    } else {
        const emptyMsg = document.createElement('p');
        emptyMsg.className = 'col-span-full text-center text-[10px] sm:text-xs text-gray-400 dark:text-gray-500 py-2';
        const hasScheduleForDate = busScheduleDates[currentBusDate] !== undefined;
        if (busCsvError) {
            emptyMsg.textContent = translations[currentLang].busError || 'Failed to load schedule';
        } else if (!hasScheduleForDate) {
            emptyMsg.textContent = translations[currentLang].noBusSchedule || 'No bus schedule';
        } else if (busCsvLoaded) {
            emptyMsg.textContent = translations[currentLang].noMoreBuses || 'No service today';
        } else {
            emptyMsg.textContent = translations[currentLang].busLoading || 'Loading...';
        }
        busDepartures.appendChild(emptyMsg);
    }
}

function getDateStringFromOffset(daysOffset) {
    const t = getTaiwanTime();
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + daysOffset);
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function updateBusDateTabsUI() {
    const todayStr = getTodayDateString();
    const tomorrowStr = getDateStringFromOffset(1);
    const dayAfterStr = getDateStringFromOffset(2);

    // Build list of next 3 days that have schedule data
    const targetDates = [todayStr, tomorrowStr, dayAfterStr].filter(d => busScheduleDates[d]);
    const dateButtons = busDateTabs.querySelectorAll('.bus-date-tab');

    dateButtons.forEach((btn, index) => {
        const dateStr = targetDates[index];
        if (dateStr) {
            btn.style.display = '';
            let label;
            if (dateStr === todayStr) {
                label = translations[currentLang].today || 'Today';
            } else if (dateStr === tomorrowStr) {
                label = translations[currentLang].tomorrow || 'Tomorrow';
            } else {
                const parts = dateStr.split('/');
                label = parts.length >= 3 ? `${parts[1]}/${parts[2]}` : dateStr;
            }
            btn.textContent = label;
            btn.dataset.dateValue = dateStr;
            const isActive = dateStr === currentBusDate;
            btn.className = isActive
                ? 'bus-date-tab flex-1 px-2 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-semibold transition-all bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 focus:outline-none focus:ring-2 focus:ring-emerald-500'
                : 'bus-date-tab flex-1 px-2 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-semibold transition-all bg-gray-100 text-gray-600 dark:bg-gray-800/60 dark:text-gray-400 border border-gray-200 dark:border-gray-700/50 hover:bg-gray-200 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500';
        } else {
            btn.style.display = 'none';
        }
    });
}

function setBusRoute(routeKey) {
    currentBusRoute = routeKey;
    busTabs.querySelectorAll('.bus-tab').forEach(btn => {
        const isActive = btn.dataset.route === routeKey;
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        if (isActive) {
            btn.className = 'bus-tab flex-1 min-w-[80px] px-2 py-1.5 sm:px-3 sm:py-2 rounded-lg text-[10px] sm:text-xs font-semibold transition-all bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 focus:outline-none focus:ring-2 focus:ring-emerald-500';
        } else {
            btn.className = 'bus-tab flex-1 min-w-[80px] px-2 py-1.5 sm:px-3 sm:py-2 rounded-lg text-[10px] sm:text-xs font-semibold transition-all bg-gray-100 text-gray-600 dark:bg-gray-800/60 dark:text-gray-400 border border-gray-200 dark:border-gray-700/50 hover:bg-gray-200 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500';
        }
    });
    renderBusSchedule();
}

function toggleBus() {
    isBusExpanded = !isBusExpanded;
    if (isBusExpanded) {
        busContent.classList.remove('hidden');
        busExpandIcon.classList.add('rotate-180');
        if (!busRefreshInterval) {
            busRefreshInterval = setInterval(renderBusSchedule, 60000);
        }
        renderBusSchedule();
    } else {
        busContent.classList.add('hidden');
        busExpandIcon.classList.remove('rotate-180');
        if (busRefreshInterval) {
            clearInterval(busRefreshInterval);
            busRefreshInterval = null;
        }
    }
}

busToggleBtn.addEventListener('click', toggleBus);

busTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.bus-tab');
    if (!btn) return;
    setBusRoute(btn.dataset.route);
});

busDateTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.bus-date-tab');
    if (!btn) return;
    const dateStr = btn.dataset.dateValue;
    if (dateStr && dateStr !== currentBusDate) {
        setBusDate(dateStr);
    }
});

// --- Initialization ---
window.onload = async () => {
    if (isDark) {
        htmlRoot.classList.add('dark');
        iconSun.classList.add('hidden');
        iconMoon.classList.remove('hidden');
    } else {
        htmlRoot.classList.remove('dark');
        iconSun.classList.remove('hidden');
        iconMoon.classList.add('hidden');
    }
    setLanguageUrl(false);
    updateLanguage();
    fetchStats();
    initCanvas();
    await fetchBusSchedule();
    if (isBusExpanded) {
        renderBusSchedule();
    }
};
