import qrcode from "./qrcode.js";

const tg = window.Telegram?.WebApp;
function inTelegram() {
  const webApp = window.Telegram?.WebApp;
  if (webApp?.initData) return true;
  const platform = String(webApp?.platform || "").toLowerCase();
  return Boolean(platform && platform !== "unknown");
}
const params = new URLSearchParams(location.search);
const launchToken = params.get("launch") || sessionStorage.getItem("bbm_launch") || "";
if (params.get("launch")) {
  try {
    sessionStorage.setItem("bbm_launch", params.get("launch"));
  } catch {
    /* private mode */
  }
}
const demo = params.get("demo") === "1";
const requestedScreen = params.get("screen") || "home";
const startScreen = ["home", "week", "schedule", "subscription", "prices", "payment", "rules", "privacy"].includes(requestedScreen)
  ? requestedScreen === "payment"
    ? "prices"
    : requestedScreen
  : "home";
const demoRegistered = params.get("registered") !== "0";

const state = {
  screen: startScreen === "schedule" ? "schedule" : startScreen,
  me: null,
  home: null,
  week: null,
  schedule: null,
  subscription: null,
  prices: null,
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
  prices: "ціни",
  register: "реєстрація",
  rules: "правила",
  privacy: "приватність",
};

const LEGAL = {
  rules: {
    title: "Правила студії",
    sections: [
      ["Запис", "Записатися можна на практику в студії, разово або онлайн, якщо напрям це дозволяє. Місце тримається після підтвердження запису. Якщо вільних місць немає, запис не створюється."],
      ["Скасування", "Скасувати запис можна в кабінеті. Якщо до початку практики більше 24 годин, місце звільняється і візит з абонемента не списується. Якщо до початку менше доби, скасування потребує підтвердження, і практика списується. Якщо заняття скасовує студія або не набирається мінімум учасників, візит не списується."],
      ["Абонемент", "Абонемент нового формату починає діяти з першого відвідування і триває 28 днів. Візит списується після відвідування або пізнього скасування. Безлімітний абонемент не зменшує залишок візитів. Заморозку можна використати один раз: до 7 днів для звичайного абонемента і до 12 днів для безліміту."],
      ["Оплата", "У кабінеті можна відкрити банківський переказ на повну суму пакета. Після оплати педагогиня підтвердить платіж. Абонемент сам не активується."],
    ],
  },
  privacy: {
    title: "Політика конфіденційності",
    sections: [
      ["Які дані збираємо", "Для кабінету учениці студія зберігає Telegram id, ім’я, номер телефону і записи на практики. Якщо ти користуєшся ботом, ці ж дані потрібні, щоб показати розклад і твої записи."],
      ["Навіщо", "Дані потрібні, щоб зареєструвати тебе в студії, записати на практику, показати абонемент і надіслати службові повідомлення бота. Ми не продаємо ці дані і не використовуємо їх для сторонньої реклами."],
      ["Де зберігаємо", "Дані зберігаються в Supabase, у базі студії. Доступ мають лише сервер студії та адміністратори."],
      ["Контакт", "Питання щодо даних можна написати студії мозок.тіло.рух через сайт https://mozok-tilo-ruh.kyiv.ua/ або Telegram-бот @MozokTiloRuh_bot."],
    ],
  },
};

let navSeq = 0;

function tgAtLeast(version) {
  try {
    return Boolean(tg?.isVersionAtLeast?.(version));
  } catch {
    return false;
  }
}

function haptic(kind = "light") {
  if (!tgAtLeast("6.1")) return;
  try {
    if (kind === "success") tg?.HapticFeedback?.notificationOccurred("success");
    else if (kind === "warning") tg?.HapticFeedback?.notificationOccurred("warning");
    else tg?.HapticFeedback?.impactOccurred(kind);
  } catch {
    /* optional */
  }
}

function applyTheme() {
  const bg = "#FFF1EA";
  document.documentElement.style.setProperty("color-scheme", "light");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  if (!tgAtLeast("6.1")) return;
  try {
    tg?.setHeaderColor?.(bg);
    tg?.setBackgroundColor?.(bg);
    if (tgAtLeast("7.10")) tg?.setBottomBarColor?.(bg);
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
  else if (!demo && launchToken) headers["X-App-Launch-Token"] = launchToken;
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
  const date = new Date(`${isoDay}T12:00:00+02:00`);
  const month = new Intl.DateTimeFormat("uk-UA", { month: "long", timeZone: "Europe/Kyiv" }).format(date);
  const year = new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Europe/Kyiv" }).format(date);
  return `${month} ${year}`;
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

function intensityLevel(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 3) return 0;
  return n;
}

function intensityDots(value) {
  const n = intensityLevel(value);
  if (!n) return "";
  const dots = [1, 2, 3]
    .map((step) => `<i class="dot${step <= n ? " is-on" : ""}" aria-hidden="true"></i>`)
    .join("");
  return `<span class="intensity intensity--${n}" role="img" aria-label="Складність ${n} з 3">${dots}</span>`;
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
  if (!tgAtLeast("6.1") || !tg?.BackButton) return;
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
      <div class="top__left"><img class="logo" src="/app/logo.png" width="36" height="36" alt="mozok.tilo.ruh" /></div>`;
    setBack(false);
    return;
  }
  const fallbackBack = inTelegram()
    ? ""
    : `<button class="icon-btn" id="go-back" type="button" aria-label="Назад">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg>
      </button>`;
  top.innerHTML = `
    <div class="top__left">
      ${fallbackBack}
      <p class="screen-title">${titles[state.screen] || "студія"}</p>
    </div>
    <div class="top__right"><img class="logo" src="/app/logo.png" width="32" height="32" alt="" /></div>`;
  document.getElementById("go-back")?.addEventListener("click", () => go("home"));
  setBack(true, () => go("home"));
}

function renderTabs() {
  const tabs = document.getElementById("tabs");
  const app = document.getElementById("app");
  const show = Boolean(state.me?.registered) && state.screen !== "home" && state.screen !== "register";
  tabs.hidden = !show;
  app.classList.toggle("has-tabs", show);
  if (show) app.style.setProperty("--tabs-pad", `${tabs.offsetHeight + 36}px`);
  else app.style.removeProperty("--tabs-pad");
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
    root.innerHTML = `<section class="quote"><h2>Не вийшло</h2><p class="body">${state.error}</p><button class="btn" id="retry-boot" type="button">Спробувати ще раз</button></section>`;
    document.getElementById("retry-boot")?.addEventListener("click", () => {
      state.error = "";
      state.me = null;
      boot();
    });
    return;
  }
  if (!state.me) {
    renderTabs();
    root.innerHTML = `<p class="meta">Завантажуємо студію…</p>`;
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
  if (state.screen === "prices") root.innerHTML = renderPrices();
  if (state.screen === "rules") root.innerHTML = renderLegal("rules");
  if (state.screen === "privacy") root.innerHTML = renderLegal("privacy");
  bindScreen();
}

function renderHome() {
  const count = Number(state.home?.upcomingCount || state.week?.bookings?.length || 0);
  const name = firstName();
  return `
    <section class="home">
      <div class="home__body">
        <h1 class="hello">Привіт, ${name || "друже"}</h1>
        <div class="tiles">
          <button class="tile" data-go="subscription" type="button">
            <svg data-icon="pass" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h11A2.5 2.5 0 0 1 20 8.5V10a2 2 0 0 0 0 4v1.5A2.5 2.5 0 0 1 17.5 18h-11A2.5 2.5 0 0 1 4 15.5V14a2 2 0 0 0 0-4V8.5z"/><path d="M12 8v8"/></svg>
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
          <button class="tile" data-go="prices" type="button">
            <svg data-icon="prices" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H14l6 6v6.5A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="9" cy="10" r="1.2"/><path d="M12.5 14.5h4"/></svg>
            <span>Ціни</span>
          </button>
        </div>
        <button class="book-pill" data-go="schedule" type="button">Записатися на практику</button>
      </div>
      <footer class="home-foot">
        <button class="home-foot__link" data-go="rules" type="button">Правила</button>
        <button class="home-foot__link" data-go="privacy" type="button">Приватність</button>
      </footer>
    </section>`;
}

function renderRegister() {
  const botUrl = state.me?.botUrl || "https://t.me/MozokTiloRuh_bot";
  return `
    <section class="stack">
      <div class="quote">
        <h2>Спочатку познайомимось</h2>
        <p class="body">Щоб бачити розклад і записи, залиш ім’я та телефон.</p>
      </div>
      <label class="field">ім’я
        <input id="reg-name" name="name" type="text" maxlength="80" autocomplete="name" value="${state.me?.telegram?.firstName || ""}" />
      </label>
      <label class="field">телефон
        <input id="reg-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" />
      </label>
      ${state.registerError ? `<p class="form-error" id="reg-error" role="alert" tabindex="-1">${state.registerError}</p>` : ""}
      <button class="btn" id="reg-save" type="button">Зберегти</button>
      <button class="btn btn--ghost" id="reg-contact" type="button">Поділитися контактом</button>
      <a class="btn btn--ghost" href="${botUrl}">Повернутися в бот</a>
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
                const level = intensityLevel(row.intensity);
                return `
                  <button class="practice${level ? ` intensity--${level}` : ""}" data-book="${row.id}" type="button" ${disabled ? "disabled" : ""}>
                    <i class="bar" aria-hidden="true"></i>
                    <span>
                      <p class="practice__time">${start} – ${end} ${intensityDots(row.intensity)} <span class="practice__place">${row.placeName || ""}</span></p>
                      <p class="practice__name">${row.directionName}</p>
                      <p class="practice__teacher">${row.teacherName || "педагогиня студії"}</p>
                      <p class="practice__meta">${spotsLabel(row.free)}${row.onlineAllowed ? " · онлайн" : ""}${row.alreadyBooked ? " · Ти вже в списку" : ""}</p>
                    </span>
                    <span class="practice__side">
                      <span class="price">₴${row.priceUah || 550}</span>
                      <span class="row__go" aria-hidden="true">›</span>
                    </span>
                  </button>`;
              })
              .join("")
          : `<section class="quote"><p class="body">На цей день практик немає. Обери іншу дату або берег.</p></section>`
      }
    </div>`;
}

function renderWeek() {
  const bookings = [...(state.week?.bookings || [])].sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
  if (!bookings.length) {
    return `<section class="quote"><h2>Поки тихо</h2><p class="body">На найближчі практики ти ще не записана.</p></section>
      <button class="btn" data-go="schedule" type="button">Дивитися розклад</button>`;
  }
  return bookings
    .map((row) => {
      const when = kyivParts(row.startsAt);
      return `<article class="card">
        <p class="when">${when.weekday} ${when.day} · ${when.time} ${intensityDots(row.intensity)}</p>
        <h2>${row.title}</h2>
        <p class="meta">${formatLabel(row.format)}</p>
        <button class="btn btn--ghost" data-cancel="${row.sessionId}" data-late="${row.lateCancel ? "1" : "0"}" type="button">Скасувати</button>
      </article>`;
    })
    .join("");
}

function renderSubscription() {
  const sub = state.subscription?.subscription;
  if (!sub) return `<section class="quote"><h2>Абонемента немає</h2><p class="body">Можна записатися разово або онлайн.</p></section>`;
  return `<section class="card">
    <p class="meta">${sub.title}</p>
    <div class="big-number">${sub.unlimited ? "∞" : String(sub.remaining ?? "—")}</div>
    <p class="body">${sub.unlimited ? "Безліміт відвідувань." : `Залишилось із ${sub.total ?? "—"}.`}</p>
    <p class="meta">Діє до ${sub.validUntil || "після першої практики"}.</p>
  </section>`;
}

function formatUah(amount) {
  return `${Number(amount).toLocaleString("uk-UA")} грн`;
}

function renderPriceOffer(row, detail) {
  const price = formatUah(row.amount);
  return `<li>
    <button type="button" class="price-pack${row.bestValue ? " is-best" : ""}" data-buy="${row.id}" aria-label="Купити: ${row.title}, ${price}">
      ${row.bestValue ? `<span class="price-best-tag">Найвигідніше</span>` : ""}
      <span class="price-pack__title">${row.title}</span>
      <span class="price-pack__meta">${detail}</span>
      <span class="price-pack__buycol">
        <strong>${price}</strong>
        <span class="price-buy">Купити</span>
      </span>
    </button>
  </li>`;
}

function findPriceItem(packageId) {
  const catalog = state.prices || {};
  return [...(catalog.singles || []), ...(catalog.packages || [])].find((row) => row.id === packageId) || null;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function paymentPlatform() {
  const platform = String(tg?.platform || "").toLowerCase();
  if (platform === "ios") return "ios";
  if (platform.startsWith("android")) return "android";
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent || "")) return "ios";
  if (/Android/i.test(navigator.userAgent || "")) return "android";
  return "web";
}

function paymentQrSvg(url) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function paymentCopyRow(label, value, key) {
  return `<div class="payment-copy">
    <div>
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>
    <button type="button" class="payment-copy__btn" data-copy="${escapeHtml(value)}" data-copy-key="${key}">Скопіювати</button>
  </div>`;
}

async function copyPaymentValue(button) {
  const value = button.getAttribute("data-copy") || "";
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = "Скопійовано";
  } catch {
    button.textContent = "Не вдалося";
  }
}

function startPurchase(packageId) {
  const item = findPriceItem(packageId);
  if (!item) return;
  const amount = item.paymentAmount ?? item.amount;
  const purpose = item.paymentPurpose || `Оплата: ${item.title}`;
  const canPay = Boolean(item.paymentUrl && item.paymentIban);
  const platform = paymentPlatform();
  const banks = (item.paymentBanks || [])
    .map((bank) => {
      const href = platform === "android" ? bank.androidUrl : platform === "ios" ? bank.iosUrl : "";
      if (href) {
        return `<a class="payment-bank" href="${escapeHtml(href)}">${escapeHtml(bank.name)}</a>`;
      }
      return `<button type="button" class="payment-bank" data-bank-fallback="${escapeHtml(bank.name)}">${escapeHtml(bank.name)}</button>`;
    })
    .join("");
  openSheet(`
    <h2 id="sheet-title">${escapeHtml(item.title)}</h2>
    <p class="purchase-sheet__price">${formatUah(amount)}</p>
    <p class="purchase-sheet__purpose">${escapeHtml(purpose)}</p>
    <p class="body">${
      canPay
        ? "Це банківський переказ на повну суму пакета. Після оплати педагогиня підтвердить платіж. Абонемент сам не активується."
        : "Реквізити для переказу ще не підключені. Поки що можна оплатити в студії перед практикою."
    }</p>
    ${
      canPay
        ? `<section class="payment-banks" aria-label="Банки">
            <p class="payment-lead">Оберіть банк, щоб відкрити переказ із уже заповненими реквізитами.</p>
            <div class="payment-banks__grid">${banks}</div>
          </section>
          <figure class="payment-qr" id="payment-qr">${paymentQrSvg(item.paymentQrUrl || item.paymentUrl)}<figcaption>QR можна відсканувати з іншого телефона.</figcaption></figure>
          <section class="payment-details" aria-label="Реквізити">
            ${paymentCopyRow("Отримувач", item.paymentRecipient, "recipient")}
            ${paymentCopyRow("IBAN", item.paymentIban, "iban")}
            ${paymentCopyRow("ЄДРПОУ / РНОКПП", item.paymentTaxId, "tax")}
            ${paymentCopyRow("Сума", String(amount), "amount")}
            ${paymentCopyRow("Призначення", purpose, "purpose")}
          </section>`
        : ""
    }
    <button class="btn btn--ghost" id="sheet-close" type="button">Закрити</button>`);
  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", () => copyPaymentValue(button));
  });
  document.querySelectorAll("[data-bank-fallback]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelector(".payment-details")?.scrollIntoView({ block: "nearest" });
    });
  });
  document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
}

function renderPrices() {
  const catalog = state.prices || {};
  const singles = catalog.singles || [];
  const packages = catalog.packages || [];
  const terms = catalog.terms || [];
  const directions = catalog.directions || [];
  return `
    <section class="price-card">
      <p class="price-card__eyebrow">Вартість</p>
      <h2>Разові практики</h2>
      <p class="price-card__lead">Оплата за одне заняття.</p>
      <ul class="price-pack-list">
        ${singles
          .map((row) => renderPriceOffer(row, `<span class="price-pack__note">${row.included}</span>`))
          .join("")}
      </ul>
    </section>
    <section class="price-card">
      <h2>Абонементи</h2>
      <p class="price-card__lead">На всі напрями.</p>
      <ul class="price-pack-list">
        ${packages
          .map((row) => {
            const per = row.perPractice != null ? `<span class="price-pack__per">${formatUah(row.perPractice)} / практика</span>` : "";
            const discount = row.discountPct != null ? `<span class="price-pill">−${row.discountPct}%</span>` : "";
            const note = row.included ? `<span class="price-pack__note">${row.included}</span>` : "";
            return renderPriceOffer(row, `${per}${discount}${note}`);
          })
          .join("")}
      </ul>
    </section>
    <section class="price-card price-card--terms">
      <h2>Умови</h2>
      <ul class="price-terms">${terms.map((line) => `<li>${line}</li>`).join("")}</ul>
      ${catalog.contemporaryNote ? `<p class="price-card__lead">${catalog.contemporaryNote}</p>` : ""}
      ${
        directions.length
          ? `<div class="price-chips">${directions.map((name) => `<span>${name}</span>`).join("")}</div>`
          : ""
      }
      <p class="price-card__lead">${catalog.note || "Оплата поки що в студії."}</p>
    </section>`;
}

function renderLegal(kind) {
  const doc = LEGAL[kind];
  if (!doc) return "";
  return `<article class="legal">
    <h2>${doc.title}</h2>
    ${doc.sections.map(([heading, body]) => `<section class="legal-block"><h3>${heading}</h3><p class="body">${body}</p></section>`).join("")}
  </article>`;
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
    state.registerError = "Перевір ім’я і телефон.";
    render();
    return;
  }
  state.registerError = "";
  await boot();
}

function requestContact() {
  if (!tg?.requestContact) {
    state.error = "Надішли телефон у формі або заверши реєстрацію в боті.";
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
    state.error = "Контакт пішов у бот. Якщо профіль ще не з’явився, заповни форму.";
    render();
  });
}

function openFilterSheet() {
  const directions = state.schedule?.directions || [];
  openSheet(`
    <h2 id="sheet-title">Напрям</h2>
    <div class="stack">
      <button class="chip ${state.direction === "all" ? "is-on" : ""}" data-direction="all" type="button">усі напрями</button>
      ${directions
        .map(
          (row) =>
            `<button class="chip ${state.direction === row.slug ? "is-on" : ""}" data-direction="${row.slug}" type="button">${row.name}</button>`,
        )
        .join("")}
      <button class="btn" id="sheet-close" type="button">Готово</button>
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
  document.querySelectorAll("[data-buy]").forEach((button) => {
    button.addEventListener("click", () => startPurchase(button.dataset.buy));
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
}

function openFormatSheet(sessionId) {
  const session = (state.schedule?.sessions || []).find((row) => row.id === sessionId);
  if (!session) return;
  const labels = { subscription: "абонемент", single: "студія · разово", online: "онлайн" };
  const when = kyivParts(session.startsAt);
  state.sheet = { step: "format", sessionId };
  openSheet(`
    <h2 id="sheet-title">${session.directionName}</h2>
    <p class="when">${when.weekday} ${when.day} · ${when.time} ${intensityDots(session.intensity)}</p>
    <div class="stack">
      ${(session.formats || []).map((format) => `<button class="btn" data-format="${format}" type="button">${labels[format] || format}</button>`).join("")}
      <button class="btn btn--ghost" id="sheet-close" type="button">Закрити</button>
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
    <h2 id="sheet-title">Підтвердити запис</h2>
    <p class="body">${session.directionName}</p>
    <p class="when">${when.weekday} ${when.day} · ${when.time} ${intensityDots(session.intensity)}</p>
    <p class="meta">${formatLabel(format)} · ${spotsLabel(session.free)}</p>
    <button class="btn" id="confirm-book" type="button">Так, записатися</button>
    <button class="btn btn--ghost" id="sheet-close" type="button">Назад до формату</button>`);
  document.getElementById("confirm-book")?.addEventListener("click", () => bookSession(sessionId, format));
  document.getElementById("sheet-close")?.addEventListener("click", () => openFormatSheet(sessionId));
}

async function bookSession(sessionId, format) {
  const confirm = document.getElementById("confirm-book");
  if (confirm) confirm.disabled = true;
  const res = await api("/api/app/book", { method: "POST", body: JSON.stringify({ sessionId, format }) });
  closeSheet();
  if (res.status !== 200) {
    state.error = res.json?.reason === "capacity" ? "Вільних місць уже немає." : "Не вдалося записатися.";
    render();
    return;
  }
  const status = document.getElementById("status");
  if (status) status.textContent = "Запис підтверджено.";
  await go("week");
}

async function cancelBooking(sessionId, late) {
  if (late) {
    openSheet(`
      <h2 id="sheet-title">Скасувати пізно?</h2>
      <p class="body">До практики менше доби, вона спишеться. Підтвердити скасування?</p>
      <button class="btn" id="confirm-late" type="button">Так, скасувати</button>
      <button class="btn btn--ghost" id="sheet-close" type="button">Залишити запис</button>`);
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
    state.error = "Не вдалося скасувати.";
    render();
    return;
  }
  await loadWeek();
  await loadHome();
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
  const seq = ++navSeq;
  if (state.sheet) closeSheet();
  state.screen = screen;
  state.error = "";
  haptic("light");
  setBack(screen !== "home", () => go("home"));
  render();
  try {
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
    if (screen === "prices") {
      const res = await api("/api/app/payment");
      if (res.status === 200) state.prices = res.json;
    }
  } catch {
    if (seq === navSeq) state.error = "Не вдалося завантажити. Спробуй ще раз.";
  }
  if (seq !== navSeq) return;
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
    state.error = "Відкрий застосунок із Telegram-бота студії.";
    render();
    return;
  }
  if (me.status === 403) {
    state.error = "Застосунок поки доступний тестувальницям студії.";
    render();
    return;
  }
  if (me.status !== 200) {
    state.error = "Не вдалося відкрити кабінет.";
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
boot();
