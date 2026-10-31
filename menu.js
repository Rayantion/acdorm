// --- Cafeteria Menu ---
// Renders /data/menu.json (written daily by scripts/fetch_menu.py via GitHub Actions).
// Uses globals from app.js (loaded first): translations, currentLang, getTaiwanTime.
(() => {
    const MENU_URL = '/data/menu.json';
    const STORAGE_KEY = 'menuExpanded';
    const MEALS = ['lunch', 'dinner'];
    const REFRESH_MS = 60000;
    const REFETCH_AFTER_MS = 30 * 60000;
    const RETRY_AFTER_MS = 5 * 60000;
    const WEEKDAYS = {
        en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        zh: ['日', '一', '二', '三', '四', '五', '六']
    };
    const MEAL_STYLE = {
        lunch: {
            panel: 'border-amber-200/80 bg-amber-50/50 dark:border-amber-800/40 dark:bg-amber-900/10',
            heading: 'text-amber-700 dark:text-amber-300',
            tab: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-700/60 shadow-sm'
        },
        dinner: {
            panel: 'border-indigo-200/80 bg-indigo-50/50 dark:border-indigo-800/40 dark:bg-indigo-900/10',
            heading: 'text-indigo-700 dark:text-indigo-300',
            tab: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-900/40 dark:text-indigo-200 dark:border-indigo-700/60 shadow-sm'
        }
    };
    const TAB_IDLE = 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200';
    const CHIP_BASE = 'menu-day shrink-0 snap-start flex flex-col items-center min-w-[3.25rem] px-2.5 py-1.5 rounded-xl border text-center transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
    const CHIP_ACTIVE = 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/25 dark:bg-emerald-500 dark:text-gray-950';
    const CHIP_IDLE = 'bg-gray-100 border-gray-200 text-gray-600 hover:bg-gray-200 dark:bg-gray-800/60 dark:border-gray-700/50 dark:text-gray-300 dark:hover:bg-gray-700';

    const $ = (id) => document.getElementById(id);
    const toggleBtn = $('menuToggleBtn');
    const content = $('menuContent');
    const expandIcon = $('menuExpandIcon');
    const summary = $('menuSummary');
    const dateStrip = $('menuDateStrip');
    const mealTabs = $('menuMealTabs');
    const panels = $('menuPanels');
    const updatedNote = $('menuUpdated');
    const sourceLink = $('menuSourceLink');

    let menu = null;
    let loadFailed = false;
    let selectedDate = null;
    let selectedMeal = 'lunch';
    let userPicked = false;
    let isExpanded = readExpandedPreference();
    let lastRenderKey = '';
    let lastCenteredDate = null;
    let lastFetchAt = 0;

    const t = () => translations[currentLang];
    const pad = (n) => String(n).padStart(2, '0');
    const toMinutes = (hhmm) => {
        const [h, m] = hhmm.split(':').map(Number);
        return h * 60 + m;
    };

    function readExpandedPreference() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved !== null) return saved === '1';
        } catch { /* storage blocked: fall through to the default */ }
        return window.matchMedia('(min-width: 1024px)').matches;
    }

    function taiwanNow() {
        const d = getTaiwanTime();
        return {
            iso: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
            minutes: d.getHours() * 60 + d.getMinutes()
        };
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    function fill(template, values) {
        return template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '');
    }

    function dayLabel(iso) {
        const [y, m, d] = iso.split('-').map(Number);
        const weekday = WEEKDAYS[currentLang][new Date(y, m - 1, d).getDay()];
        return { weekday, date: `${m}/${d}` };
    }

    function dishName(dish) {
        const zh = dish.zh;
        const en = dish.en || zh;
        return currentLang === 'en' ? { primary: en, secondary: en === zh ? '' : zh } : { primary: zh, secondary: dish.en || '' };
    }

    // Which meal a student most likely wants right now: the one being served or
    // coming up today, otherwise the first meal of the next menu day.
    function pickFocus(days, now) {
        const today = days.find((d) => d.date === now.iso);
        if (today) {
            for (const meal of MEALS) {
                const time = menu.meals[meal];
                if (!today[meal] || !time || !time.end) continue;
                if (now.minutes < toMinutes(time.end)) {
                    const serving = now.minutes >= toMinutes(time.start);
                    return { date: today.date, meal, state: serving ? 'now' : 'later' };
                }
            }
        }
        const next = days.find((d) => d.date > now.iso);
        if (next) return { date: next.date, meal: next.lunch ? 'lunch' : 'dinner', state: 'next' };
        const last = days[days.length - 1];
        return last ? { date: last.date, meal: last.lunch ? 'lunch' : 'dinner', state: 'stale' } : null;
    }

    function mainDish(meal) {
        if (!meal || !meal.dishes.length) return null;
        return meal.dishes.find((d) => d.type === 'main') || meal.dishes.find((d) => d.type !== 'staple') || meal.dishes[0];
    }

    function statusText(focus) {
        const tr = t();
        const mealName = focus.meal === 'lunch' ? tr.menuLunch : tr.menuDinner;
        const time = menu.meals[focus.meal] || {};
        const { weekday, date } = dayLabel(focus.date);
        const templates = { now: tr.menuNow, later: tr.menuLater, next: tr.menuNext, stale: tr.menuStale };
        const text = fill(templates[focus.state], { meal: mealName, start: time.start, end: time.end, weekday, date });
        const dish = mainDish(menu.days.find((d) => d.date === focus.date)[focus.meal]);
        return dish && focus.state !== 'stale' ? `${text} · ${dishName(dish).primary}` : text;
    }

    function visibleDays(now) {
        const upcoming = menu.days.filter((d) => d.date >= now.iso);
        return upcoming.length ? upcoming : menu.days.slice(-5);
    }

    function renderDateStrip(days, now) {
        dateStrip.replaceChildren();
        dateStrip.setAttribute('aria-label', t().menuDays);
        for (const day of days) {
            const isActive = day.date === selectedDate;
            const { weekday, date } = dayLabel(day.date);
            const chip = el('button', `${CHIP_BASE} ${isActive ? CHIP_ACTIVE : CHIP_IDLE}`);
            chip.type = 'button';
            chip.dataset.date = day.date;
            chip.setAttribute('aria-pressed', String(isActive));
            const top = day.date === now.iso ? t().menuToday : weekday;
            chip.append(el('span', 'text-[10px] font-semibold uppercase tracking-wide opacity-80', top), el('span', 'text-xs sm:text-sm font-bold', date));
            dateStrip.append(chip);
        }
        // Re-centre only when the selection moves, so a student browsing the strip is not snapped back
        const active = dateStrip.querySelector('[aria-pressed="true"]');
        if (active && dateStrip.clientWidth && selectedDate !== lastCenteredDate) {
            dateStrip.scrollTo({ left: active.offsetLeft - dateStrip.clientWidth / 2 + active.clientWidth / 2 });
            lastCenteredDate = selectedDate;
        }
    }

    function renderMealTabs() {
        mealTabs.setAttribute('aria-label', t().menuMeals);
        mealTabs.querySelectorAll('[data-meal]').forEach((tab) => {
            const meal = tab.dataset.meal;
            const isActive = meal === selectedMeal;
            const time = menu.meals[meal] || {};
            tab.setAttribute('aria-pressed', String(isActive));
            tab.className = `flex flex-col items-center py-1.5 rounded-lg border text-xs font-bold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${isActive ? MEAL_STYLE[meal].tab : TAB_IDLE}`;
            tab.querySelector('.menu-meal-name').textContent = meal === 'lunch' ? t().menuLunch : t().menuDinner;
            tab.querySelector('.menu-meal-time').textContent = time.start ? `${time.start}–${time.end}` : '';
        });
    }

    function renderDishRow(dish) {
        const isMain = dish.type === 'main';
        const row = el('li', `flex gap-3 py-1.5 px-2 -mx-2 rounded-lg ${isMain ? 'bg-emerald-50 dark:bg-emerald-900/25' : ''}`);
        const typeLabel = currentLang === 'en' ? (t().dishTypes[dish.type] || dish.label) : dish.label;
        row.append(el('span', `w-11 sm:w-12 shrink-0 pt-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider ${isMain ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400 dark:text-gray-500'}`, typeLabel));
        const names = el('div', 'min-w-0');
        const { primary, secondary } = dishName(dish);
        names.append(el('p', 'text-sm font-semibold leading-snug text-gray-900 dark:text-white', primary));
        if (secondary) names.append(el('p', 'text-[11px] sm:text-xs leading-snug text-gray-500 dark:text-gray-400', secondary));
        row.append(names);
        return row;
    }

    function renderNutrition(meal) {
        const footer = el('div', 'mt-2.5 pt-2.5 border-t border-gray-200/70 dark:border-gray-700/50 flex flex-wrap items-center gap-x-3 gap-y-1.5');
        const kcal = el('p', 'flex items-baseline gap-1');
        kcal.append(el('span', 'text-xl font-black tracking-tight text-emerald-600 dark:text-emerald-400', String(meal.kcal)), el('span', 'text-[10px] font-semibold uppercase text-gray-500 dark:text-gray-400', 'kcal'));
        const pills = el('ul', 'flex flex-wrap gap-1');
        pills.setAttribute('aria-label', t().menuGroups);
        for (const group of meal.groups) {
            const name = currentLang === 'en' ? (t().foodGroups[group.key] || group.zh) : group.zh;
            pills.append(el('li', 'px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-white/80 text-gray-600 border border-gray-200 dark:bg-gray-800/80 dark:text-gray-300 dark:border-gray-700/60', `${name} ${group.servings}`));
        }
        footer.append(kcal, pills);
        return footer;
    }

    function renderPanel(day, mealKey, focus) {
        const meal = day[mealKey];
        const time = menu.meals[mealKey] || {};
        const panel = el('article', `rounded-xl sm:rounded-2xl border p-3 sm:p-4 ${MEAL_STYLE[mealKey].panel} ${mealKey === selectedMeal ? '' : 'hidden lg:block'}`);
        const header = el('header', 'hidden lg:flex items-center justify-between mb-2');
        header.append(el('h3', `text-sm font-bold ${MEAL_STYLE[mealKey].heading}`, mealKey === 'lunch' ? t().menuLunch : t().menuDinner));
        const isServing = focus && focus.state === 'now' && focus.date === day.date && focus.meal === mealKey;
        header.append(el('span', 'text-[11px] font-semibold text-gray-500 dark:text-gray-400', isServing ? `${t().menuServing} · ${time.start}–${time.end}` : `${time.start || ''}–${time.end || ''}`));
        panel.append(header);

        const isOnSite = meal && meal.kcal == null && meal.dishes.length === 1;
        if (!meal || isOnSite) {
            panel.append(el('p', 'py-3 text-sm text-gray-500 dark:text-gray-400', meal ? t().menuOnSite : t().menuNoMeal));
            return panel;
        }
        const list = el('ul', 'space-y-0.5');
        meal.dishes.forEach((dish) => list.append(renderDishRow(dish)));
        panel.append(list);
        if (meal.kcal != null) panel.append(renderNutrition(meal));
        return panel;
    }

    function renderMessage(text) {
        summary.textContent = text;
        panels.replaceChildren(el('p', 'py-4 text-center text-sm text-gray-500 dark:text-gray-400', text));
    }

    // Rebuilds the card only when something visible changed (the minute timer usually changes nothing),
    // and puts keyboard focus back on the same chip or meal button afterwards.
    function render(force = false) {
        if (!menu) {
            renderMessage(loadFailed ? t().menuError : t().menuLoading);
            lastRenderKey = '';
            return;
        }
        const now = taiwanNow();
        const focus = pickFocus(menu.days, now);
        if (!focus) {
            renderMessage(t().menuStale);
            lastRenderKey = '';
            return;
        }
        const days = visibleDays(now);
        if (userPicked && !days.some((d) => d.date === selectedDate)) userPicked = false; // a picked day has passed
        if (!userPicked) {
            selectedDate = focus.date;
            selectedMeal = focus.meal;
        }
        summary.textContent = statusText(focus);

        const key = [currentLang, now.iso, selectedDate, selectedMeal, focus.date, focus.meal, focus.state, menu.updated, days.length].join('|');
        if (!force && key === lastRenderKey) return;
        lastRenderKey = key;

        const focused = document.activeElement;
        const refocus = focused && (dateStrip.contains(focused) || mealTabs.contains(focused))
            ? (focused.dataset.date ? `[data-date="${focused.dataset.date}"]` : `[data-meal="${focused.dataset.meal}"]`)
            : null;
        const day = menu.days.find((d) => d.date === selectedDate) || menu.days.find((d) => d.date === focus.date);
        renderDateStrip(days, now);
        renderMealTabs();
        panels.replaceChildren(...MEALS.map((meal) => renderPanel(day, meal, focus)));
        const updated = menu.updated ? dayLabel(menu.updated).date : '';
        updatedNote.textContent = updated ? fill(t().menuUpdated, { date: updated }) : '';
        if (refocus) document.querySelector(`#menu ${refocus}`)?.focus({ preventScroll: true });
    }

    function setExpanded(expanded, remember) {
        isExpanded = expanded;
        content.classList.toggle('hidden', !expanded);
        expandIcon.classList.toggle('rotate-180', expanded);
        toggleBtn.setAttribute('aria-expanded', String(expanded));
        if (remember) {
            try { localStorage.setItem(STORAGE_KEY, expanded ? '1' : '0'); } catch { /* storage blocked */ }
        }
        if (expanded) render(true);
    }

    async function loadMenu() {
        lastFetchAt = Date.now();
        try {
            const response = await fetch(MENU_URL, { cache: 'no-cache' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            if (!Array.isArray(data.days) || !data.meals) throw new Error('unexpected menu format');
            menu = data;
            if (data.source) sourceLink.href = data.source;
        } catch (err) {
            loadFailed = !menu; // a failed refresh keeps the menu we already have
            console.error('Menu load failed:', err);
        }
        render(true);
    }

    // A tab left open for days picks up the daily refresh when the student comes back to it
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - lastFetchAt > REFETCH_AFTER_MS) loadMenu();
    });

    toggleBtn.addEventListener('click', () => setExpanded(!isExpanded, true));

    dateStrip.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-date]');
        if (!chip || !menu) return;
        userPicked = true;
        selectedDate = chip.dataset.date;
        const day = menu.days.find((d) => d.date === selectedDate);
        if (day && !day[selectedMeal]) selectedMeal = day.lunch ? 'lunch' : 'dinner';
        render();
    });

    mealTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-meal]');
        if (!tab || !menu) return;
        userPicked = true;
        selectedDate = selectedDate || pickFocus(menu.days, taiwanNow())?.date;
        selectedMeal = tab.dataset.meal;
        render();
    });

    // "Today's Menu" shortcut and #menu links: open the card before the browser scrolls to it
    function openFromHash() {
        if (window.location.hash === '#menu' && !isExpanded) setExpanded(true, false);
    }
    window.addEventListener('hashchange', openFromHash);
    document.querySelectorAll('a[href="#menu"]').forEach((link) => link.addEventListener('click', () => {
        if (!isExpanded) setExpanded(true, false);
    }));

    document.addEventListener('langchange', () => render(true));
    setExpanded(isExpanded, false);
    openFromHash();
    // Every minute: refresh the status line; every 30 minutes (or sooner after a failed load) re-fetch the data
    setInterval(() => {
        const due = Date.now() - lastFetchAt > (menu ? REFETCH_AFTER_MS : RETRY_AFTER_MS);
        if (due) loadMenu();
        else render();
    }, REFRESH_MS);
    loadMenu();
})();
