/** Studio rules and privacy copy shared by the Mini App and the public /privacy page. */

export const STUDIO_RULES = {
  title: "Правила студії",
  sections: [
    {
      heading: "Запис",
      body: "Записатися можна на практику в студії, разово або онлайн, якщо напрям це дозволяє. Місце тримається після підтвердження запису. Якщо вільних місць немає, запис не створюється.",
    },
    {
      heading: "Скасування",
      body: "Скасувати запис можна в кабінеті. Якщо до початку практики більше 24 годин, місце звільняється і візит з абонемента не списується. Якщо до початку менше доби, скасування потребує підтвердження, і практика списується. Якщо заняття скасовує студія або не набирається мінімум учасників, візит не списується.",
    },
    {
      heading: "Абонемент",
      body: "Абонемент нового формату починає діяти з першого відвідування і триває 28 днів. Візит списується після відвідування або пізнього скасування. Безлімітний абонемент не зменшує залишок візитів. Заморозку можна використати один раз: до 7 днів для звичайного абонемента і до 12 днів для безліміту.",
    },
    {
      heading: "Оплата",
      body: "У кабінеті можна відкрити банківський переказ на повну суму пакета. Після оплати педагогиня підтвердить платіж. Абонемент сам не активується.",
    },
  ],
};

export const STUDIO_PRIVACY = {
  title: "Політика конфіденційності",
  sections: [
    {
      heading: "Які дані збираємо",
      body: "Для кабінету учениці студія зберігає Telegram id, ім’я, номер телефону і записи на практики. Якщо ти користуєшся ботом, ці ж дані потрібні, щоб показати розклад і твої записи.",
    },
    {
      heading: "Навіщо",
      body: "Дані потрібні, щоб зареєструвати тебе в студії, записати на практику, показати абонемент і надіслати службові повідомлення бота. Ми не продаємо ці дані і не використовуємо їх для сторонньої реклами.",
    },
    {
      heading: "Де зберігаємо",
      body: "Дані зберігаються в Supabase, у базі студії. Доступ мають лише сервер студії та адміністратори.",
    },
    {
      heading: "Контакт",
      body: "Питання щодо даних можна написати студії мозок.тіло.рух через сайт https://mozok-tilo-ruh.kyiv.ua/ або Telegram-бот @MozokTiloRuh_bot.",
    },
  ],
};

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function legalSectionsHtml(doc) {
  return (doc.sections || [])
    .map(
      (section) =>
        `<section class="legal-block"><h2>${escapeHtml(section.heading)}</h2><p>${escapeHtml(section.body)}</p></section>`,
    )
    .join("");
}

export function privacyPageHtml() {
  return `<!doctype html>
<html lang="uk">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Політика конфіденційності — mozok.tilo.ruh</title>
    <link rel="icon" type="image/png" href="/logo_bbm_circle.png" />
    <style>
      body { margin: 0; background: #fff1ea; color: #351d13; font-family: Georgia, serif; line-height: 1.5; }
      main { max-width: 680px; margin: 0 auto; padding: 32px 20px 64px; }
      h1 { font-size: 2rem; margin: 0 0 16px; }
      h2 { font-size: 1.15rem; margin: 24px 0 8px; }
      a { color: #70872c; }
    </style>
  </head>
  <body>
    <main>
      <p><a href="/">На головну</a></p>
      <h1>${escapeHtml(STUDIO_PRIVACY.title)}</h1>
      ${legalSectionsHtml(STUDIO_PRIVACY)}
    </main>
  </body>
</html>`;
}

export function mountStudioLegalPages(app) {
  const sendPrivacy = (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.type("html").send(privacyPageHtml());
  };
  app.get(["/privacy", "/privacy.html"], sendPrivacy);
}
