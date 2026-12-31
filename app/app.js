const tg = window.Telegram?.WebApp;
const params = new URLSearchParams(location.search);
const demo = params.get("demo") === "1";
const forcedTheme = params.get("theme");
const startScreen = params.get("screen") || "week";
const demoRegistered = params.get("registered") !== "0";

const state = {
  screen: startScreen,
  me: null,
  week: null,
  schedule: null,
  subscription: null,
  payment: null,
  settings: null,
  bank: "all",
  direction: "all",
  error: "",
  registerError: "",
  sheet: null,
};

const titles = {
  week: "мій тиждень",
  schedule: "розклад",
  subscription: "мій абонемент",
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
    /* Telegram haptics are optional outside the client. */
  }
}

function applyTheme() {
  const scheme =
    forcedTheme ||
    tg?.colorScheme ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const dark = scheme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const bg = dark ? "#351D13" : "#FFF1EA";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  try {
    tg?.setHeaderColor?.(bg);
    tg?.setBackgroundColor?.(bg);
  } catch {
    /* Older clients ignore custom chrome colors. */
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
    .replace(".", "")
    .toUpperCase();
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
  return { weekday, day, time, key: `${weekday} ${day}` };
}

function bankLabel(bank) {
  return bank === "left" ? "лівий берег" : "правий берег";
}

function formatLabel(format) {
  if (format === "subscription") return "абонемент";
  if (format === "online") return "онлайн";
  return "студія · разово";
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

function chevrons() {
  return `<span class="chev" aria-hidden="true"><i>&gt;</i><i>&gt;</i><i>&gt;</i><i>&gt;</i><i>&gt;</i></span>`;
}

function cta(label, attrs = "") {
  return `<button class="btn" type="button" ${attrs}><span>${label}</span>${chevrons()}</button>`;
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
  return [...document.querySelectorAll("#sheet-card button, #sheet-card a, #sheet-card input")];
}

function closeSheet() {
  const opener = state.sheet?.opener;
  document.getElementById("sheet").hidden = true;
  document.getElementById("app")?.removeAttribute("inert");
  state.sheet = null;
  setBack(false);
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

function renderTabs() {
  const tabs = document.getElementById("tabs");
  tabs.hidden = !state.me?.registered;
  for (const button of tabs.querySelectorAll("button")) {
    const on = button.dataset.screen === state.screen;
    button.classList.toggle("is-on", on);
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function render() {
  document.getElementById("screen-title").textContent = titles[state.screen] || "студія";
  const name = state.me?.student?.displayName || state.me?.telegram?.firstName || "";
  document.getElementById("hello").textContent = name ? `привіт, ${name}` : "";
  const root = document.getElementById("screen");
  if (state.error) {
    renderTabs();
    root.innerHTML = `<section class="quote reveal"><h2>не вийшло</h2><p class="body">${state.error}</p></section>`;
    return;
  }
  if (!state.me) {
    renderTabs();
    root.innerHTML = `<p class="meta reveal">завантажуємо студію…</p>`;
    return;
  }
  if (!state.me.registered) {
    state.screen = "register";
    document.getElementById("screen-title").textContent = titles.register;
    renderTabs();
    root.innerHTML = renderRegister();
    bindRegister();
    return;
  }
  renderTabs();
  if (state.screen === "week") root.innerHTML = renderWeek();
  if (state.screen === "schedule") root.innerHTML = renderSchedule();
  if (state.screen === "subscription") root.innerHTML = renderSubscription();
  if (state.screen === "payment") root.innerHTML = renderPayment();
  if (state.screen === "settings") root.innerHTML = renderSettings();
  bindScreen();
}

function renderRegister() {
  const botUrl = state.me?.botUrl || "https://t.me/MozokTiloRuh_bot";
  return `
    <section class="stack reveal">
      <div class="quote">
        <h2>спочатку познайомимось</h2>
        <p class="body">щоб бачити розклад і записи, залиш ім’я та телефон. можна також завершити реєстрацію в боті.</p>
      </div>
      <label class="field">ім’я
        <input id="reg-name" name="name" type="text" maxlength="80" autocomplete="name" value="${state.me?.telegram?.firstName || ""}" />
      </label>
      <label class="field">телефон
        <input id="reg-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0501234567…" />
      </label>
      ${state.registerError ? `<p class="form-error" id="reg-error" role="alert" tabindex="-1">${state.registerError}</p>` : ""}
      ${cta("зберегти", 'id="reg-save"')}
      <button class="btn btn--brown" id="reg-contact" type="button"><span>поділитися контактом</span>${chevrons()}</button>
      <a class="btn btn--white" href="${botUrl}" id="reg-bot"><span>повернутися в бот</span>${chevrons()}</a>
    </section>
  `;
}

function bookingCard(row, { next = false } = {}) {
  const when = kyivParts(row.startsAt);
  const left = row.bank === "left";
  return `
    <article class="${next ? "next" : `card${left ? " card--left" : ""}`} reveal">
      <p class="when">${when.weekday} ${when.day} · ${when.time}</p>
      <h2>${row.title}</h2>
      <p class="meta">${formatLabel(row.format)}${left ? " · лівий берег" : ""}</p>
      <button class="btn ${next ? "btn--cream" : ""}" data-cancel="${row.sessionId}" data-late="${row.lateCancel ? "1" : "0"}" type="button">
        <span>скасувати</span>${chevrons()}
      </button>
    </article>
  `;
}

function renderWeek() {
  const bookings = [...(state.week?.bookings || [])].sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
  if (!bookings.length) {
    return `
      <section class="quote reveal">
        <h2>поки тихо</h2>
        <p class="body">на найближчі практики ти ще не записана. відкрий розклад і обери зручний час.</p>
      </section>
      ${cta("дивитися розклад", 'data-go="schedule"')}
    `;
  }
  const [next, ...rest] = bookings;
  return `
    <p class="kicker reveal">далі для тебе</p>
    ${bookingCard(next, { next: true })}
    ${
      rest.length
        ? `<p class="kicker reveal">далі цього тижня</p>${rest.map((row) => bookingCard(row)).join("")}`
        : ""
    }
    ${cta("відкрити розклад", 'data-go="schedule"')}
  `;
}

function groupByDay(sessions) {
  const groups = [];
  for (const session of sessions) {
    const parts = kyivParts(session.startsAt);
    const last = groups.at(-1);
    if (!last || last.key !== parts.key) groups.push({ key: parts.key, items: [session] });
    else last.items.push(session);
  }
  return groups;
}

function renderSchedule() {
  const directions = state.schedule?.directions || [];
  const sessions = state.schedule?.sessions || [];
  const chips = `
    <div class="legend reveal">
      <span><i class="swatch swatch--right" aria-hidden="true"></i>правий</span>
      <span><i class="swatch swatch--left" aria-hidden="true"></i>лівий</span>
    </div>
    <div class="filters reveal">
      <button class="chip ${state.bank === "all" ? "is-on" : ""}" data-bank="all" type="button" aria-pressed="${state.bank === "all"}">обидва</button>
      <button class="chip ${state.bank === "right" ? "is-on" : ""}" data-bank="right" type="button" aria-pressed="${state.bank === "right"}">правий</button>
      <button class="chip ${state.bank === "left" ? "is-on" : ""}" data-bank="left" type="button" aria-pressed="${state.bank === "left"}">лівий</button>
    </div>
    <div class="filters reveal">
      <button class="chip ${state.direction === "all" ? "is-on" : ""}" data-direction="all" type="button" aria-pressed="${state.direction === "all"}">усі напрями</button>
      ${directions
        .map(
          (row) =>
            `<button class="chip ${state.direction === row.slug ? "is-on" : ""}" data-direction="${row.slug}" type="button" aria-pressed="${state.direction === row.slug}">${row.name}</button>`,
        )
        .join("")}
    </div>
  `;
  if (!sessions.length) {
    return `${chips}<section class="quote reveal"><p class="body">на ці фільтри найближчих практик немає. спробуй інший берег або напрям.</p></section>`;
  }
  const timeline = groupByDay(sessions)
    .map((group) => {
      const slots = group.items
        .map((row) => {
          const when = kyivParts(row.startsAt);
          const full = spotsCount(row.free) <= 0;
          const left = row.bank === "left";
          const disabled = full || row.alreadyBooked;
          return `
            <div class="slot reveal">
              <div class="slot__time">${when.time}</div>
              <article class="card${left ? " card--left" : ""}">
                <button class="card-hit" data-book="${row.id}" type="button" ${disabled ? "disabled" : ""}>
                  <h3>${row.directionName}</h3>
                  <p class="spots">${spotsLabel(row.free)}</p>
                  <p class="meta">${left ? "· лівий берег · " : ""}${row.address || row.placeName || ""}</p>
                  <p class="meta">${row.alreadyBooked ? "ти вже в списку" : full ? "місць немає" : "торкнись, щоб обрати формат"}</p>
                </button>
              </article>
            </div>
          `;
        })
        .join("");
      return `<p class="day">${group.key}</p>${slots}`;
    })
    .join("");
  return `${chips}<div class="timeline">${timeline}</div>`;
}

function renderSubscription() {
  const sub = state.subscription?.subscription;
  if (!sub) {
    return `<section class="quote reveal"><h2>абонемента немає</h2><p class="body">${state.subscription?.message || "можна записатися разово або онлайн."}</p></section>`;
  }
  const remain = sub.unlimited ? "∞" : String(sub.remaining ?? "—");
  return `
    <section class="reveal">
      <p class="kicker">${sub.title}</p>
      <div class="big-number">${remain}</div>
      <p class="body">${sub.unlimited ? "безліміт відвідувань" : `залишилось із ${sub.total ?? "—"}`}</p>
      <p class="meta">діє до ${sub.validUntil || "після першої практики"}</p>
      <p class="spots">${sub.expired ? "уже завершився" : "активний"}</p>
    </section>
  `;
}

function renderPayment() {
  const prices = state.payment?.prices || [];
  return `
    <section class="quote reveal">
      <h2>оплата скоро</h2>
      <p class="body">${state.payment?.message || "оплата скоро. поки що можна оплатити в студії."}</p>
    </section>
    <section class="reveal">
      ${prices.map((row) => `<div class="price-row"><span>${row.label}</span><strong>${row.amount}</strong></div>`).join("")}
    </section>
  `;
}

function renderSettings() {
  const settings = state.settings?.settings || { weeklyRequest: true, quietMode: false };
  return `
    <button class="toggle ${settings.weeklyRequest ? "is-on" : ""}" data-toggle="weeklyRequest" type="button" aria-pressed="${settings.weeklyRequest}">
      <span>недільний запит</span><span class="toggle__state">${settings.weeklyRequest ? "увімкнено" : "вимкнено"}</span>
    </button>
    <button class="toggle ${settings.quietMode ? "is-on" : ""}" data-toggle="quietMode" type="button" aria-pressed="${settings.quietMode}">
      <span>тихий режим</span><span class="toggle__state">${settings.quietMode ? "увімкнено" : "вимкнено"}</span>
    </button>
    <section class="quote reveal">
      <p class="body">сповіщення й далі приходять у telegram. тут лише вимикачі нагадувань.</p>
    </section>
  `;
}

function bindRegister() {
  document.getElementById("reg-save")?.addEventListener("click", submitRegister);
  document.getElementById("reg-contact")?.addEventListener("click", requestContact);
  setMainButton("Зберегти", submitRegister);
}

async function submitRegister() {
  haptic("medium");
  const save = document.getElementById("reg-save");
  const displayName = document.getElementById("reg-name")?.value || "";
  const phone = document.getElementById("reg-phone")?.value || "";
  if (save) save.disabled = true;
  const res = await api("/api/app/register", {
    method: "POST",
    body: JSON.stringify({ displayName, phone }),
  });
  if (res.status !== 200) {
    state.registerError = "перевір ім’я і телефон.";
    render();
    document.getElementById("reg-error")?.focus?.();
    document.getElementById("reg-name").value = displayName;
    document.getElementById("reg-phone").value = phone;
    return;
  }
  state.registerError = "";
  haptic("success");
  await boot();
}

function requestContact() {
  haptic("light");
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
        haptic("success");
        await boot();
        return;
      }
    }
    state.error = "контакт пішов у бот. якщо профіль ще не з’явився, заповни форму або відкрий бота.";
    render();
  });
}

function bindScreen() {
  document.querySelectorAll("[data-go]").forEach((button) => {
    button.addEventListener("click", () => go(button.dataset.go));
  });
  document.querySelectorAll("[data-bank]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.bank = button.dataset.bank;
      haptic("light");
      await loadSchedule();
    });
  });
  document.querySelectorAll("[data-direction]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.direction = button.dataset.direction;
      haptic("light");
      await loadSchedule();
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
  haptic("light");
  const labels = { subscription: "абонемент", single: "студія · разово", online: "онлайн" };
  const when = kyivParts(session.startsAt);
  state.sheet = { step: "format", sessionId };
  openSheet(`
    <h2 id="sheet-title">${session.directionName}</h2>
    <p class="when">${when.weekday} ${when.day} · ${when.time}</p>
    <p class="body">обери формат</p>
    <div class="stack">
      ${(session.formats || [])
        .map(
          (format) =>
            `<button class="btn" data-format="${format}" type="button"><span>${labels[format] || format}</span>${chevrons()}</button>`,
        )
        .join("")}
      <button class="btn btn--brown" id="sheet-close" type="button"><span>закрити</span>${chevrons()}</button>
    </div>
  `);
  document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
  document.querySelectorAll("[data-format]").forEach((button) => {
    button.addEventListener("click", () => openConfirmSheet(sessionId, button.dataset.format));
  });
}

function openConfirmSheet(sessionId, format) {
  const session = (state.schedule?.sessions || []).find((row) => row.id === sessionId);
  if (!session) return;
  haptic("light");
  const when = kyivParts(session.startsAt);
  state.sheet = { step: "confirm", sessionId, format };
  openSheet(`
    <h2 id="sheet-title">підтвердити запис</h2>
    <h3>${session.directionName}</h3>
    <p class="when">${when.weekday} ${when.day} · ${when.time}</p>
    <p class="meta">${formatLabel(format)} · ${spotsLabel(session.free)}</p>
    ${cta("так, записатися", 'id="confirm-book"')}
    <button class="btn btn--brown" id="sheet-close" type="button"><span>назад до формату</span>${chevrons()}</button>
  `);
  document.getElementById("confirm-book")?.addEventListener("click", () => bookSession(sessionId, format));
  document.getElementById("sheet-close")?.addEventListener("click", () => openFormatSheet(sessionId));
  setMainButton("Так, записатися", () => bookSession(sessionId, format));
}

async function bookSession(sessionId, format) {
  haptic("medium");
  const confirm = document.getElementById("confirm-book");
  if (confirm) confirm.disabled = true;
  const res = await api("/api/app/book", {
    method: "POST",
    body: JSON.stringify({ sessionId, format }),
  });
  closeSheet();
  if (res.status !== 200) {
    state.error = res.json?.reason === "capacity" ? "вільних місць уже немає." : "не вдалося записатися.";
    render();
    return;
  }
  haptic("success");
  const status = document.getElementById("status");
  if (status) status.textContent = "запис підтверджено";
  await go("week");
}

async function cancelBooking(sessionId, late) {
  haptic(late ? "warning" : "light");
  if (late) {
    openSheet(`
      <h2 id="sheet-title">скасувати пізно?</h2>
      <div class="quote"><p class="body">до практики менше доби, вона спишеться. підтвердити скасування?</p></div>
      <button class="btn btn--brown" id="confirm-late" type="button"><span>так, скасувати</span>${chevrons()}</button>
      <button class="btn" id="sheet-close" type="button"><span>залишити запис</span>${chevrons()}</button>
    `);
    document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
    document.getElementById("confirm-late")?.addEventListener("click", () => sendCancel(sessionId, true));
    setMainButton("Так, скасувати", () => sendCancel(sessionId, true));
    return;
  }
  await sendCancel(sessionId, false);
}

async function sendCancel(sessionId, confirmLate) {
  const lateBtn = document.getElementById("confirm-late");
  if (lateBtn) lateBtn.disabled = true;
  const res = await api("/api/app/cancel", {
    method: "POST",
    body: JSON.stringify({ sessionId, confirmLate }),
  });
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
  haptic("success");
  await loadWeek();
  render();
}

async function toggleSetting(key) {
  const current = state.settings?.settings || {};
  const next = { ...current, [key]: !current[key] };
  haptic("light");
  const res = await api("/api/app/settings", {
    method: "PUT",
    body: JSON.stringify({
      weeklyRequest: next.weeklyRequest,
      quietMode: next.quietMode,
    }),
  });
  if (res.status === 200) state.settings = res.json;
  render();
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
  }
  render();
}

async function boot() {
  applyTheme();
  try {
    tg?.ready?.();
    tg?.expand?.();
  } catch {
    /* Preview outside Telegram still works in demo mode. */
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
  await go(state.screen === "register" ? "week" : state.screen);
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
