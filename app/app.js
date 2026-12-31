const tg = window.Telegram?.WebApp;
const params = new URLSearchParams(location.search);
const demo = params.get("demo") === "1";
const forcedTheme = params.get("theme");
const startScreen = params.get("screen") || "home";
const demoRegistered = params.get("registered") !== "0";

const DIRECTION_COLORS = {
  gentle_flow: "#70872c",
  stretching: "#cdaa8e",
  awakening: "#8a5a32",
  mobilizing: "#a67c52",
  contemporary: "#d7b79a",
  training: "#5c6f24",
};

const state = {
  screen: startScreen === "schedule" ? "schedule" : startScreen,
  me: null,
  home: null,
  week: null,
  schedule: null,
  subscription: null,
  payment: null,
  settings: null,
  bank: "all",
  direction: "all",
  selectedDay: "",
  calMode: "week",
  cursorDay: "",
  error: "",
  registerError: "",
  sheet: null,
};

const titles = {
  home: "головна",
  week: "мої практики",
  schedule: "розклад",
  subscription: "абонемент",
  payment: "оплата",
  settings: "налаштування",
  register: "реєстрація",
};

function haptic(kind = "light") {
  try {
    if (kind === "success") tg?.HapticFeedback?.notificationOccurred("success");
    else if (kind === "warning") tg?.HapticFeedback?.notificationOccurred("warning");
    else tg?.HapticFeedback?.impactOccurred(kind);
  } catch {
    /* optional */
  }
}

function applyTheme() {
  const scheme =
    forcedTheme ||
    tg?.colorScheme ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const dark = scheme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const bg = dark ? "#24140E" : "#FFF1EA";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  try {
    tg?.setHeaderColor?.(bg);
    tg?.setBackgroundColor?.(bg);
  } catch {
    /* older clients */
  }
}

function apiUrl(path) {
  const url = new URL(path, location.origin);
  if (demo) {
    url.searchParams.set("demo", "1");
    if (!demoRegistered) url.searchParams.set("registered", "0");
  }
  if (path.startsWith("/api/app/schedule")) {
    if (state.bank !== "all") url.searchParams.set("bank", state.bank);
    if (state.direction !== "all") url.searchParams.set("direction", state.direction);
  }
  return url;
}

async function api(path, options = {}) {
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  if (!demo && tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;
  if (options.body) headers["Content-Type"] = "application/json";
  const res = await fetch(apiUrl(path), { ...options, headers });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function kyivParts(iso) {
  const date = new Date(iso);
  const weekday = new Intl.DateTimeFormat("uk-UA", { weekday: "short", timeZone: "Europe/Kyiv" })
    .format(date)
    .replace(".", "");
  const day = new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Europe/Kyiv",
  }).format(date);
  const time = new Intl.DateTimeFormat("uk-UA", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/Kyiv",
  }).format(date);
  const isoDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return { weekday, day, time, isoDay };
}

function todayIso() {
  return kyivParts(new Date().toISOString()).isoDay;
}

function addDays(isoDay, amount) {
  const date = new Date(`${isoDay}T12:00:00+02:00`);
  date.setDate(date.getDate() + amount);
  return kyivParts(date.toISOString()).isoDay;
}

function mondayOf(isoDay) {
  const date = new Date(`${isoDay}T12:00:00+02:00`);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Europe/Kyiv" }).format(date);
  const map = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  return addDays(isoDay, -(map[weekday] ?? 0));
}

function monthLabel(isoDay) {
  return new Intl.DateTimeFormat("uk-UA", { month: "long", year: "numeric", timeZone: "Europe/Kyiv" }).format(
    new Date(`${isoDay}T12:00:00+02:00`),
  );
}

function endTime(startsAt, minutes) {
  const end = new Date(new Date(startsAt).getTime() + (Number(minutes) || 60) * 60000);
  return kyivParts(end.toISOString()).time;
}

function spotsCount(free) {
  return Math.max(0, Math.floor(Number(free) || 0));
}

function spotsLabel(free) {
  const n = spotsCount(free);
  if (n <= 0) return "немає місць";
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} місце`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} місця`;
  return `${n} місць`;
}

function formatLabel(format) {
  if (format === "subscription") return "абонемент";
  if (format === "online") return "онлайн";
  return "студія · разово";
}

function firstName() {
  const full = state.me?.student?.displayName || state.me?.telegram?.firstName || "";
  return String(full).trim().split(/\s+/)[0] || "";
}

function setMainButton(text, onClick) {
  if (!tg?.MainButton) return;
  tg.MainButton.offClick();
  if (!text) {
    tg.MainButton.hide();
    return;
  }
  tg.MainButton.setText(text);
  tg.MainButton.show();
  tg.MainButton.onClick(onClick);
}

function setBack(visible, onClick) {
  if (!tg?.BackButton) return;
  tg.BackButton.offClick();
  if (!visible) {
    tg.BackButton.hide();
    return;
  }
  tg.BackButton.show();
  tg.BackButton.onClick(onClick);
}

function sheetFocusables() {
  return [...document.querySelectorAll("#sheet-card button, #sheet-card a, #sheet-card input, #sheet-card select")];
}

function closeSheet() {
  const opener = state.sheet?.opener;
  document.getElementById("sheet").hidden = true;
  document.getElementById("app")?.removeAttribute("inert");
  state.sheet = null;
  setBack(state.screen !== "home" && state.screen !== "register", () => go("home"));
  setMainButton("");
  opener?.focus?.();
}

function openSheet(html) {
  const sheet = document.getElementById("sheet");
  const opener = document.activeElement;
  document.getElementById("sheet-card").innerHTML = html;
  sheet.hidden = false;
  document.getElementById("app")?.setAttribute("inert", "");
  state.sheet = { ...(state.sheet || {}), opener };
  setBack(true, closeSheet);
  sheetFocusables()[0]?.focus();
}

function renderHeader() {
  const top = document.getElementById("top");
  const home = state.screen === "home" || !state.me?.registered;
  if (home) {
    top.innerHTML = `
      <div class="top__left"><img class="logo" src="/app/logo.png" width="36" height="36" alt="mozok.tilo.ruh" /></div>
      <div class="top__right">
        ${
          state.me?.registered
            ? `<button class="icon-btn" id="open-settings" type="button" aria-label="Налаштування">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
              </button>`
            : ""
        }
      </div>`;
    document.getElementById("open-settings")?.addEventListener("click", () => go("settings"));
    return;
  }
  top.innerHTML = `
    <div class="top__left">
      <button class="icon-btn" id="go-back" type="button" aria-label="Назад">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg>
      </button>
      <p class="screen-title">${titles[state.screen] || "студія"}</p>
    </div>
    <div class="top__right"><img class="logo" src="/app/logo.png" width="32" height="32" alt="" /></div>`;
  document.getElementById("go-back")?.addEventListener("click", () => go("home"));
}

function renderTabs() {
  const tabs = document.getElementById("tabs");
  const show = Boolean(state.me?.registered) && state.screen !== "home" && state.screen !== "register";
  tabs.hidden = !show;
  document.getElementById("app").classList.toggle("has-tabs", show);
  for (const button of tabs.querySelectorAll("button")) {
    const on = button.dataset.screen === state.screen;
    button.classList.toggle("is-on", on);
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function render() {
  renderHeader();
  const root = document.getElementById("screen");
  if (state.error) {
    renderTabs();
    root.innerHTML = `<section class="quote"><h2>не вийшло</h2><p class="body">${state.error}</p></section>`;
    return;
  }
  if (!state.me) {
    renderTabs();
    root.innerHTML = `<p class="meta">завантажуємо студію…</p>`;
    return;
  }
  if (!state.me.registered) {
    state.screen = "register";
    renderHeader();
    renderTabs();
    root.innerHTML = renderRegister();
    bindRegister();
    return;
  }
  renderTabs();
  if (state.screen === "home") root.innerHTML = renderHome();
  if (state.screen === "week") root.innerHTML = renderWeek();
  if (state.screen === "schedule") root.innerHTML = renderSchedule();
  if (state.screen === "subscription") root.innerHTML = renderSubscription();
  if (state.screen === "payment") root.innerHTML = renderPayment();
  if (state.screen === "settings") root.innerHTML = renderSettings();
  bindScreen();
}

function renderHome() {
  const count = Number(state.home?.upcomingCount || state.week?.bookings?.length || 0);
  const name = firstName();
  return `
    <section class="home">
      <h1 class="hello">Привіт, ${name || "друже"}</h1>
      <div class="tiles">
        <button class="tile" data-go="subscription" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M4 10h16"/></svg>
          <span>Абонемент</span>
        </button>
        <button class="tile" data-go="week" type="button">
          ${count ? `<i class="badge">${count}</i>` : ""}
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>
          <span>Мої практики</span>
        </button>
        <button class="tile" data-go="schedule" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>
          <span>Розклад</span>
        </button>
        <button class="tile" data-go="payment" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="11" rx="2"/><path d="M3 11h18"/></svg>
          <span>Оплата</span>
        </button>
      </div>
      <button class="book-pill" data-go="schedule" type="button">Записатися на практику</button>
    </section>`;
}

function renderRegister() {
  const botUrl = state.me?.botUrl || "https://t.me/MozokTiloRuh_bot";
  return `
    <section class="stack">
      <div class="quote">
        <h2>спочатку познайомимось</h2>
        <p class="body">щоб бачити розклад і записи, залиш ім’я та телефон.</p>
      </div>
      <label class="field">ім’я
        <input id="reg-name" name="name" type="text" maxlength="80" autocomplete="name" value="${state.me?.telegram?.firstName || ""}" />
      </label>
      <label class="field">телефон
        <input id="reg-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" />
      </label>
      ${state.registerError ? `<p class="form-error" id="reg-error" role="alert" tabindex="-1">${state.registerError}</p>` : ""}
      <button class="btn" id="reg-save" type="button">зберегти</button>
      <button class="btn btn--ghost" id="reg-contact" type="button">поділитися контактом</button>
      <a class="btn btn--ghost" href="${botUrl}">повернутися в бот</a>
    </section>`;
}

function sessionsForDay(isoDay) {
  return (state.schedule?.sessions || []).filter((row) => kyivParts(row.startsAt).isoDay === isoDay);
}

function practiceDays() {
  return new Set((state.schedule?.sessions || []).map((row) => kyivParts(row.startsAt).isoDay));
}

function renderCalendar() {
  const cursor = state.cursorDay || todayIso();
  const selected = state.selectedDay || todayIso();
  const busy = practiceDays();
  const labels = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
  let cells = [];
  if (state.calMode === "week") {
    const start = mondayOf(cursor);
    cells = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  } else {
    const first = `${cursor.slice(0, 8)}01`;
    const start = mondayOf(first);
    cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }
  return `
    <div class="cal-head">
      <div class="month-nav">
        <button type="button" id="cal-prev" aria-label="Попередній період">‹</button>
        <span class="month-label">${monthLabel(cursor)}</span>
        <button type="button" id="cal-next" aria-label="Наступний період">›</button>
      </div>
      <button class="mode-toggle" id="cal-mode" type="button">${state.calMode === "week" ? "місяць" : "тиждень"}</button>
    </div>
    <div class="weekdays">${labels.map((label) => `<span>${label}</span>`).join("")}</div>
    <div class="${state.calMode === "week" ? "week-row" : "month-grid"}">
      ${cells
        .map((iso) => {
          const inMonth = state.calMode === "week" || iso.slice(0, 7) === cursor.slice(0, 7);
          if (!inMonth) return `<span></span>`;
          const empty = !busy.has(iso);
          return `<button class="day-cell ${selected === iso ? "is-on" : ""} ${iso === todayIso() ? "is-today" : ""} ${empty ? "is-empty" : ""}" data-day="${iso}" type="button">${Number(iso.slice(8, 10))}</button>`;
        })
        .join("")}
    </div>`;
}

function renderSchedule() {
  if (!state.selectedDay) state.selectedDay = todayIso();
  if (!state.cursorDay) state.cursorDay = state.selectedDay;
  const bankLabel =
    state.bank === "right"
      ? "Правий берег (Кирилівська, 40Б)"
      : state.bank === "left"
        ? "Лівий берег (Мішуги 10)"
        : "Усі береги";
  const filterCount = state.direction === "all" ? 0 : 1;
  const rows = sessionsForDay(state.selectedDay);
  return `
    <label class="sr-only" for="bank-select">Берег</label>
    <select class="location" id="bank-select" aria-label="${bankLabel}">
      <option value="all" ${state.bank === "all" ? "selected" : ""}>Усі береги</option>
      <option value="right" ${state.bank === "right" ? "selected" : ""}>Правий берег (Кирилівська, 40Б)</option>
      <option value="left" ${state.bank === "left" ? "selected" : ""}>Лівий берег (Мішуги 10)</option>
    </select>
    <button class="filters-btn" id="open-filters" type="button">
      Фільтри ${filterCount ? `<i class="badge">${filterCount}</i>` : ""}
    </button>
    ${renderCalendar()}
    <div class="practice-list">
      ${
        rows.length
          ? rows
              .map((row) => {
                const start = kyivParts(row.startsAt).time;
                const end = endTime(row.startsAt, row.durationMinutes);
                const disabled = spotsCount(row.free) <= 0 || row.alreadyBooked;
                const color = DIRECTION_COLORS[row.directionSlug] || "#70872c";
                return `
                  <button class="practice" data-book="${row.id}" type="button" ${disabled ? "disabled" : ""} style="--dir:${color}">
                    <i class="bar" aria-hidden="true"></i>
                    <span>
                      <p class="practice__time">${start} – ${end} <span class="practice__place">${row.placeName || ""}</span></p>
                      <p class="practice__name">${row.directionName}</p>
                      <p class="practice__teacher">${row.teacherName || "педагогиня студії"}</p>
                      <p class="practice__meta">${spotsLabel(row.free)}${row.onlineAllowed ? " · онлайн" : ""}${row.alreadyBooked ? " · ти вже в списку" : ""}</p>
                    </span>
                    <span class="practice__side">
                      <span class="price">₴${row.priceUah || 550}</span>
                      <span class="row__go" aria-hidden="true">›</span>
                    </span>
                  </button>`;
              })
              .join("")
          : `<section class="quote"><p class="body">на цей день практик немає. обери іншу дату або берег.</p></section>`
      }
    </div>`;
}

function renderWeek() {
  const bookings = [...(state.week?.bookings || [])].sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
  if (!bookings.length) {
    return `<section class="quote"><h2>поки тихо</h2><p class="body">на найближчі практики ти ще не записана.</p></section>
      <button class="btn" data-go="schedule" type="button">дивитися розклад</button>`;
  }
  return bookings
    .map((row) => {
      const when = kyivParts(row.startsAt);
      return `<article class="card">
        <p class="when">${when.weekday} ${when.day} · ${when.time}</p>
        <h2>${row.title}</h2>
        <p class="meta">${formatLabel(row.format)}</p>
        <button class="btn btn--ghost" data-cancel="${row.sessionId}" data-late="${row.lateCancel ? "1" : "0"}" type="button">скасувати</button>
      </article>`;
    })
    .join("");
}

function renderSubscription() {
  const sub = state.subscription?.subscription;
  if (!sub) return `<section class="quote"><h2>абонемента немає</h2><p class="body">можна записатися разово або онлайн.</p></section>`;
  return `<section class="card">
    <p class="meta">${sub.title}</p>
    <div class="big-number">${sub.unlimited ? "∞" : String(sub.remaining ?? "—")}</div>
    <p class="body">${sub.unlimited ? "безліміт відвідувань" : `залишилось із ${sub.total ?? "—"}`}</p>
    <p class="meta">діє до ${sub.validUntil || "після першої практики"}</p>
  </section>`;
}

function renderPayment() {
  const prices = state.payment?.prices || [];
  return `<section class="quote"><h2>оплата скоро</h2><p class="body">${state.payment?.message || "оплата скоро. поки що можна оплатити в студії."}</p></section>
    <section>${prices.map((row) => `<div class="price-row"><span>${row.label}</span><strong>${row.amount}</strong></div>`).join("")}</section>`;
}

function renderSettings() {
  const settings = state.settings?.settings || { weeklyRequest: true, quietMode: false };
  const rules = state.home?.rulesUrl || "https://mozok-tilo-ruh.kyiv.ua/";
  const privacy = state.home?.privacyUrl || "https://mozok-tilo-ruh.kyiv.ua/privacy";
  return `
    <button class="toggle ${settings.weeklyRequest ? "is-on" : ""}" data-toggle="weeklyRequest" type="button" aria-pressed="${settings.weeklyRequest}">
      <span>недільний запит</span><span class="toggle__state">${settings.weeklyRequest ? "увімкнено" : "вимкнено"}</span>
    </button>
    <button class="toggle ${settings.quietMode ? "is-on" : ""}" data-toggle="quietMode" type="button" aria-pressed="${settings.quietMode}">
      <span>тихий режим</span><span class="toggle__state">${settings.quietMode ? "увімкнено" : "вимкнено"}</span>
    </button>
    <a class="settings-link" href="${rules}">Правила</a>
    <a class="settings-link" href="${privacy}">Приватність</a>`;
}

function bindRegister() {
  document.getElementById("reg-save")?.addEventListener("click", submitRegister);
  document.getElementById("reg-contact")?.addEventListener("click", requestContact);
}

async function submitRegister() {
  const displayName = document.getElementById("reg-name")?.value || "";
  const phone = document.getElementById("reg-phone")?.value || "";
  const res = await api("/api/app/register", { method: "POST", body: JSON.stringify({ displayName, phone }) });
  if (res.status !== 200) {
    state.registerError = "перевір ім’я і телефон.";
    render();
    return;
  }
  state.registerError = "";
  await boot();
}

function requestContact() {
  if (!tg?.requestContact) {
    state.error = "надішли телефон у формі або заверши реєстрацію в боті.";
    render();
    return;
  }
  tg.requestContact(async (shared) => {
    if (!shared) return;
    for (let i = 0; i < 8; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const me = await api("/api/app/me");
      if (me.json?.registered) {
        await boot();
        return;
      }
    }
    state.error = "контакт пішов у бот. якщо профіль ще не з’явився, заповни форму.";
    render();
  });
}

function openFilterSheet() {
  const directions = state.schedule?.directions || [];
  openSheet(`
    <h2 id="sheet-title">напрям</h2>
    <div class="stack">
      <button class="chip ${state.direction === "all" ? "is-on" : ""}" data-direction="all" type="button">усі напрями</button>
      ${directions
        .map(
          (row) =>
            `<button class="chip ${state.direction === row.slug ? "is-on" : ""}" data-direction="${row.slug}" type="button">${row.name}</button>`,
        )
        .join("")}
      <button class="btn" id="sheet-close" type="button">готово</button>
    </div>`);
  document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
  document.querySelectorAll("#sheet-card [data-direction]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.direction = button.dataset.direction;
      closeSheet();
      await loadSchedule();
    });
  });
}

function bindScreen() {
  document.querySelectorAll("[data-go]").forEach((button) => {
    button.addEventListener("click", () => go(button.dataset.go));
  });
  document.getElementById("bank-select")?.addEventListener("change", async (event) => {
    state.bank = event.target.value;
    await loadSchedule();
  });
  document.getElementById("open-filters")?.addEventListener("click", openFilterSheet);
  document.getElementById("cal-mode")?.addEventListener("click", () => {
    state.calMode = state.calMode === "week" ? "month" : "week";
    render();
  });
  document.getElementById("cal-prev")?.addEventListener("click", () => {
    state.cursorDay = addDays(state.cursorDay || todayIso(), state.calMode === "week" ? -7 : -28);
    render();
  });
  document.getElementById("cal-next")?.addEventListener("click", () => {
    state.cursorDay = addDays(state.cursorDay || todayIso(), state.calMode === "week" ? 7 : 28);
    render();
  });
  document.querySelectorAll("[data-day]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedDay = button.dataset.day;
      state.cursorDay = button.dataset.day;
      render();
    });
  });
  document.querySelectorAll("[data-book]").forEach((button) => {
    button.addEventListener("click", () => openFormatSheet(button.dataset.book));
  });
  document.querySelectorAll("[data-cancel]").forEach((button) => {
    button.addEventListener("click", () => cancelBooking(button.dataset.cancel, button.dataset.late === "1"));
  });
  document.querySelectorAll("[data-toggle]").forEach((button) => {
    button.addEventListener("click", () => toggleSetting(button.dataset.toggle));
  });
}

function openFormatSheet(sessionId) {
  const session = (state.schedule?.sessions || []).find((row) => row.id === sessionId);
  if (!session) return;
  const labels = { subscription: "абонемент", single: "студія · разово", online: "онлайн" };
  const when = kyivParts(session.startsAt);
  state.sheet = { step: "format", sessionId };
  openSheet(`
    <h2 id="sheet-title">${session.directionName}</h2>
    <p class="when">${when.weekday} ${when.day} · ${when.time}</p>
    <div class="stack">
      ${(session.formats || []).map((format) => `<button class="btn" data-format="${format}" type="button">${labels[format] || format}</button>`).join("")}
      <button class="btn btn--ghost" id="sheet-close" type="button">закрити</button>
    </div>`);
  document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
  document.querySelectorAll("[data-format]").forEach((button) => {
    button.addEventListener("click", () => openConfirmSheet(sessionId, button.dataset.format));
  });
}

function openConfirmSheet(sessionId, format) {
  const session = (state.schedule?.sessions || []).find((row) => row.id === sessionId);
  if (!session) return;
  const when = kyivParts(session.startsAt);
  state.sheet = { step: "confirm", sessionId, format };
  openSheet(`
    <h2 id="sheet-title">підтвердити запис</h2>
    <p class="body">${session.directionName}</p>
    <p class="when">${when.weekday} ${when.day} · ${when.time}</p>
    <p class="meta">${formatLabel(format)} · ${spotsLabel(session.free)}</p>
    <button class="btn" id="confirm-book" type="button">так, записатися</button>
    <button class="btn btn--ghost" id="sheet-close" type="button">назад до формату</button>`);
  document.getElementById("confirm-book")?.addEventListener("click", () => bookSession(sessionId, format));
  document.getElementById("sheet-close")?.addEventListener("click", () => openFormatSheet(sessionId));
}

async function bookSession(sessionId, format) {
  const confirm = document.getElementById("confirm-book");
  if (confirm) confirm.disabled = true;
  const res = await api("/api/app/book", { method: "POST", body: JSON.stringify({ sessionId, format }) });
  closeSheet();
  if (res.status !== 200) {
    state.error = res.json?.reason === "capacity" ? "вільних місць уже немає." : "не вдалося записатися.";
    render();
    return;
  }
  const status = document.getElementById("status");
  if (status) status.textContent = "запис підтверджено";
  await go("week");
}

async function cancelBooking(sessionId, late) {
  if (late) {
    openSheet(`
      <h2 id="sheet-title">скасувати пізно?</h2>
      <p class="body">до практики менше доби, вона спишеться. підтвердити скасування?</p>
      <button class="btn" id="confirm-late" type="button">так, скасувати</button>
      <button class="btn btn--ghost" id="sheet-close" type="button">залишити запис</button>`);
    document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
    document.getElementById("confirm-late")?.addEventListener("click", () => sendCancel(sessionId, true));
    return;
  }
  await sendCancel(sessionId, false);
}

async function sendCancel(sessionId, confirmLate) {
  const res = await api("/api/app/cancel", { method: "POST", body: JSON.stringify({ sessionId, confirmLate }) });
  if (res.status === 409 && res.json?.reason === "late_needs_confirm") {
    closeSheet();
    await cancelBooking(sessionId, true);
    return;
  }
  closeSheet();
  if (res.status !== 200) {
    state.error = "не вдалося скасувати.";
    render();
    return;
  }
  await loadWeek();
  await loadHome();
  render();
}

async function toggleSetting(key) {
  const current = state.settings?.settings || {};
  const next = { ...current, [key]: !current[key] };
  const res = await api("/api/app/settings", {
    method: "PUT",
    body: JSON.stringify({ weeklyRequest: next.weeklyRequest, quietMode: next.quietMode }),
  });
  if (res.status === 200) state.settings = res.json;
  render();
}

async function loadHome() {
  const res = await api("/api/app/home");
  if (res.status === 200) state.home = res.json;
}

async function loadWeek() {
  const res = await api("/api/app/week");
  if (res.status === 200) state.week = res.json;
}

async function loadSchedule() {
  const res = await api("/api/app/schedule");
  if (res.status === 200) state.schedule = res.json;
  render();
}

async function go(screen) {
  state.screen = screen;
  state.error = "";
  haptic("light");
  if (screen === "home") {
    await loadHome();
    await loadWeek();
  }
  if (screen === "week") await loadWeek();
  if (screen === "schedule") await loadSchedule();
  if (screen === "subscription") {
    const res = await api("/api/app/subscription");
    if (res.status === 200) state.subscription = res.json;
  }
  if (screen === "payment") {
    const res = await api("/api/app/payment");
    if (res.status === 200) state.payment = res.json;
  }
  if (screen === "settings") {
    const res = await api("/api/app/settings");
    if (res.status === 200) state.settings = res.json;
    await loadHome();
  }
  setBack(screen !== "home", () => go("home"));
  render();
}

async function boot() {
  applyTheme();
  try {
    tg?.ready?.();
    tg?.expand?.();
  } catch {
    /* preview */
  }
  const me = await api("/api/app/me");
  if (me.status === 401) {
    state.error = "відкрий застосунок із telegram-бота студії.";
    render();
    return;
  }
  if (me.status === 403) {
    state.error = "застосунок поки доступний тестувальницям студії.";
    render();
    return;
  }
  if (me.status !== 200) {
    state.error = "не вдалося відкрити кабінет.";
    render();
    return;
  }
  state.me = me.json;
  if (!state.me.registered) {
    render();
    return;
  }
  await go(state.screen === "register" ? "home" : state.screen);
}

document.getElementById("tabs").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-screen]");
  if (button) go(button.dataset.screen);
});
document.getElementById("sheet").addEventListener("click", (event) => {
  if (event.target.id === "sheet") closeSheet();
});
document.addEventListener("keydown", (event) => {
  if (document.getElementById("sheet").hidden) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeSheet();
    return;
  }
  if (event.key !== "Tab") return;
  const items = sheetFocusables();
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
tg?.onEvent?.("themeChanged", applyTheme);

boot();
