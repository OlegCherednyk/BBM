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
};

const titles = {
  week: "Мій тиждень",
  schedule: "Розклад",
  subscription: "Мій абонемент",
  payment: "Оплата",
  settings: "Налаштування",
  register: "Реєстрація",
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
  document.documentElement.dataset.theme = scheme === "dark" ? "dark" : "light";
  const bg = scheme === "dark" ? "#1a120d" : "#fff2ec";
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

function formatWhen(iso) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("uk-UA", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Kyiv",
  }).format(date);
}

function bankLabel(bank) {
  return bank === "left" ? "лівий берег" : "правий берег";
}

function formatLabel(format) {
  if (format === "subscription") return "абонемент";
  if (format === "online") return "онлайн";
  return "разово";
}

function setMainButton(text, onClick) {
  if (!tg?.MainButton) return;
  if (!text) {
    tg.MainButton.hide();
    tg.MainButton.offClick();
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

function closeSheet() {
  document.getElementById("sheet").hidden = true;
  setBack(false);
  setMainButton("");
}

function openSheet(html) {
  const sheet = document.getElementById("sheet");
  document.getElementById("sheet-card").innerHTML = html;
  sheet.hidden = false;
  setBack(true, closeSheet);
}

function renderTabs() {
  const tabs = document.getElementById("tabs");
  const registered = Boolean(state.me?.registered);
  tabs.hidden = !registered;
  for (const button of tabs.querySelectorAll("button")) {
    button.classList.toggle("is-on", button.dataset.screen === state.screen);
  }
}

function render() {
  document.getElementById("screen-title").textContent = titles[state.screen] || "Студія";
  const name = state.me?.student?.displayName || state.me?.telegram?.firstName || "";
  document.getElementById("hello").textContent = name ? `Привіт, ${name}` : "";
  const root = document.getElementById("screen");
  if (state.error) {
    renderTabs();
    root.innerHTML = `<section class="card error"><h2>Не вийшло</h2><p class="meta">${state.error}</p></section>`;
    return;
  }
  if (!state.me) {
    renderTabs();
    root.innerHTML = `<section class="card"><p class="meta">Завантажуємо студію…</p></section>`;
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
    <section class="card stack">
      <h2>Спочатку познайомимось</h2>
      <p class="meta">Щоб бачити розклад і записи, залиш ім’я та телефон. Можна також завершити реєстрацію в боті.</p>
      <label class="field">Ім’я
        <input id="reg-name" type="text" maxlength="80" value="${state.me?.telegram?.firstName || ""}" />
      </label>
      <label class="field">Телефон
        <input id="reg-phone" type="tel" inputmode="tel" placeholder="0501234567" />
      </label>
      <button class="btn" id="reg-save" type="button">Зберегти</button>
      <button class="btn btn--ghost" id="reg-contact" type="button">Поділитися контактом Telegram</button>
      <a class="btn btn--ghost" href="${botUrl}" id="reg-bot">Повернутися в бот</a>
    </section>
  `;
}

function renderWeek() {
  const bookings = state.week?.bookings || [];
  if (!bookings.length) {
    return `<section class="card empty"><h2>Поки тихо</h2><p class="meta">На найближчі практики ти ще не записана. Відкрий розклад і обери зручний час.</p><button class="btn" data-go="schedule" type="button">Дивитися розклад</button></section>`;
  }
  return bookings
    .map(
      (row) => `
      <article class="card">
        <div class="row">
          <h2>${row.title}</h2>
          <span class="pill ${row.lateCancel ? "pill--warn" : "pill--ok"}">${formatLabel(row.format)}</span>
        </div>
        <p class="meta">${formatWhen(row.startsAt)} · ${bankLabel(row.bank)}<br>${row.placeName || ""}</p>
        <button class="btn btn--ghost" data-cancel="${row.sessionId}" data-late="${row.lateCancel ? "1" : "0"}" type="button">Скасувати</button>
      </article>`,
    )
    .join("");
}

function renderSchedule() {
  const directions = state.schedule?.directions || [];
  const sessions = state.schedule?.sessions || [];
  const chips = `
    <div class="filters">
      <button class="chip ${state.bank === "all" ? "is-on" : ""}" data-bank="all" type="button">Обидва береги</button>
      <button class="chip ${state.bank === "right" ? "is-on" : ""}" data-bank="right" type="button">Правий</button>
      <button class="chip ${state.bank === "left" ? "is-on" : ""}" data-bank="left" type="button">Лівий</button>
    </div>
    <div class="filters">
      <button class="chip ${state.direction === "all" ? "is-on" : ""}" data-direction="all" type="button">Усі напрями</button>
      ${directions
        .map(
          (row) =>
            `<button class="chip ${state.direction === row.slug ? "is-on" : ""}" data-direction="${row.slug}" type="button">${row.name}</button>`,
        )
        .join("")}
    </div>
  `;
  if (!sessions.length) {
    return `${chips}<section class="card empty"><p class="meta">На ці фільтри найближчих практик немає.</p></section>`;
  }
  return (
    chips +
    sessions
      .map((row) => {
        const full = Number(row.free) <= 0;
        return `
        <article class="card">
          <div class="row">
            <h2>${row.directionName}</h2>
            <span class="pill ${full ? "pill--full" : "pill--ok"}">${full ? "місць немає" : `вільно ${row.free}`}</span>
          </div>
          <p class="meta">${formatWhen(row.startsAt)} · ${bankLabel(row.bank)}<br>${row.address || row.placeName || ""}</p>
          <button class="btn" data-book="${row.id}" type="button" ${full || row.alreadyBooked ? "disabled" : ""}>
            ${row.alreadyBooked ? "Ти вже в списку" : full ? "Немає місць" : "Записатися"}
          </button>
        </article>`;
      })
      .join("")
  );
}

function renderSubscription() {
  const sub = state.subscription?.subscription;
  if (!sub) {
    return `<section class="card"><h2>Абонемента немає</h2><p class="meta">${state.subscription?.message || "Можна записатися разово або онлайн."}</p></section>`;
  }
  const remain = sub.unlimited ? "∞" : String(sub.remaining ?? "—");
  return `
    <section class="card">
      <p class="meta">${sub.title}</p>
      <div class="big-number">${remain}</div>
      <p class="meta">${sub.unlimited ? "Безліміт відвідувань" : `Залишилось із ${sub.total ?? "—"}`}</p>
      <p class="meta">Діє до: ${sub.validUntil || "після першої практики"}</p>
      ${sub.expired ? `<p class="pill pill--warn">Уже завершився</p>` : `<p class="pill pill--ok">Активний</p>`}
    </section>
  `;
}

function renderPayment() {
  const prices = state.payment?.prices || [];
  return `
    <section class="card stub">
      <h2>Оплата скоро</h2>
      <p class="meta">${state.payment?.message || "Оплата скоро. Поки що можна оплатити в студії."}</p>
    </section>
    <section class="card">
      ${prices.map((row) => `<div class="price-row"><span>${row.label}</span><strong>${row.amount}</strong></div>`).join("")}
    </section>
  `;
}

function renderSettings() {
  const settings = state.settings?.settings || { weeklyRequest: true, quietMode: false };
  return `
    <button class="toggle ${settings.weeklyRequest ? "is-on" : ""}" data-toggle="weeklyRequest" type="button">
      <span>Недільний запит на тиждень</span><span class="switch"></span>
    </button>
    <button class="toggle ${settings.quietMode ? "is-on" : ""}" data-toggle="quietMode" type="button">
      <span>Тихий режим</span><span class="switch"></span>
    </button>
    <section class="card">
      <p class="meta">Сповіщення й далі приходять у Telegram. Тут лише вимикачі нагадувань.</p>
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
  const displayName = document.getElementById("reg-name")?.value || "";
  const phone = document.getElementById("reg-phone")?.value || "";
  const res = await api("/api/app/register", {
    method: "POST",
    body: JSON.stringify({ displayName, phone }),
  });
  if (res.status !== 200) {
    state.error = "Перевір ім’я і телефон.";
    render();
    return;
  }
  haptic("success");
  await boot();
}

function requestContact() {
  haptic("light");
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
        haptic("success");
        await boot();
        return;
      }
    }
    state.error = "Контакт пішов у бот. Якщо профіль ще не з’явився, заповни форму або відкрий бота.";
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
  const labels = { subscription: "Абонемент", single: "Студія · разово", online: "Онлайн" };
  openSheet(`
    <h2>${session.directionName}</h2>
    <p class="meta">${formatWhen(session.startsAt)} · обери формат</p>
    <div class="stack">
      ${(session.formats || [])
        .map((format) => `<button class="btn" data-format="${format}" type="button">${labels[format] || format}</button>`)
        .join("")}
      <button class="btn btn--ghost" id="sheet-close" type="button">Закрити</button>
    </div>
  `);
  document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
  document.querySelectorAll("[data-format]").forEach((button) => {
    button.addEventListener("click", () => bookSession(sessionId, button.dataset.format));
  });
  const first = session.formats?.[0];
  if (first) setMainButton(labels[first] || "Записатися", () => bookSession(sessionId, first));
}

async function bookSession(sessionId, format) {
  haptic("medium");
  const res = await api("/api/app/book", {
    method: "POST",
    body: JSON.stringify({ sessionId, format }),
  });
  closeSheet();
  if (res.status !== 200) {
    state.error = res.json?.reason === "capacity" ? "Вільних місць уже немає." : "Не вдалося записатися.";
    render();
    return;
  }
  haptic("success");
  await go("week");
}

async function cancelBooking(sessionId, late) {
  haptic(late ? "warning" : "light");
  if (late) {
    openSheet(`
      <h2>Скасувати пізно?</h2>
      <p class="meta">До практики менше доби, вона спишеться. Підтвердити скасування?</p>
      <button class="btn btn--danger" id="confirm-late" type="button">Так, скасувати</button>
      <button class="btn btn--ghost" id="sheet-close" type="button">Залишити запис</button>
    `);
    document.getElementById("sheet-close")?.addEventListener("click", closeSheet);
    document.getElementById("confirm-late")?.addEventListener("click", () => sendCancel(sessionId, true));
    setMainButton("Так, скасувати", () => sendCancel(sessionId, true));
    return;
  }
  await sendCancel(sessionId, false);
}

async function sendCancel(sessionId, confirmLate) {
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
    state.error = "Не вдалося скасувати.";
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
  await go(state.screen === "register" ? "week" : state.screen);
}

document.getElementById("tabs").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-screen]");
  if (button) go(button.dataset.screen);
});
document.getElementById("sheet").addEventListener("click", (event) => {
  if (event.target.id === "sheet") closeSheet();
});
tg?.onEvent?.("themeChanged", applyTheme);

boot();
