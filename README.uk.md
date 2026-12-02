# Docuflow AI

Docuflow AI перетворює рахунки, чеки й накладні на редаговані записи. У переглядачі можна звірити поля й товарні позиції з оригіналом, виправити розбіжності та експортувати один або кілька документів. Poppler, Tesseract і правила витягування працюють на сервері застосунку без платних API.

[English README](README.md) · [Аудит OCR](docs/ocr-audit.md) · [Архітектура](docs/architecture.md) · [REST API](docs/api.md)

## Швидкий запуск

Потрібні Docker Engine, Docker Compose v2 та OpenSSL. Виконайте команди в каталозі проєкту. Наявний `.env` збережеться.

```sh
if [ ! -f .env ]; then
  (umask 077; printf 'DOCUFLOW_DB_PASSWORD=%s\nDOCUFLOW_JWT_SECRET=%s\n' \
    "$(openssl rand -hex 24)" "$(openssl rand -hex 48)" > .env)
fi
docker compose up --build -d
```

Відкрийте [http://127.0.0.1:8081](http://127.0.0.1:8081). Для іншого порту змініть одночасно `DOCUFLOW_PORT` та `DOCUFLOW_ORIGIN` у `.env`. Команда `docker compose down` зупиняє сервіси й залишає том PostgreSQL.

## Перевірка основного сценарію

1. Створіть акаунт. У **Settings** виберіть українську для українських сканів або англійську для англійських.
2. Завантажте [текстовий рахунок](docs/samples/audit/01-us-invoice.pdf), [скан українського чека](docs/samples/audit/04-uk-receipt-scan.pdf) чи [імітацію фото чека](docs/samples/audit/05-us-receipt-photo.jpg). Усі [12 прикладів](docs/samples/audit/) синтетичні.
3. Дочекайтеся **Needs review**. Звірте оригінал із витягнутими полями, зверніть увагу на названі пропуски та розбіжності в сумах. Розпізнаний текст доступний у **Raw OCR / PDF text**.
4. Виправте поле чи позицію, натисніть **Save changes**, потім **Mark as reviewed**.
5. Експортуйте в CSV, XLSX або JSON. Для групового експорту виберіть документи у списку.

Повторна обробка використовує поточну мову в налаштуваннях. Після успішного повторного запуску попередні правки замінюються новим витягуванням.

[Лендинг](docs/screenshots/landing.png) · [Дашборд](docs/screenshots/dashboard.png) · [Переглядач](docs/screenshots/viewer.png) · [Мобільна версія](docs/screenshots/mobile.png) · [Темна тема](docs/screenshots/dark.png)

## Результати аудиту

На 12 синтетичних документах збіглися **103 зі 108 полів**, **11 із 12 таблиць позицій** і **8 із 12 документів повністю**, коли для кожного файла було вибрано його мову. На семи растрових документах символьна помилка OCR становила **2,03%** за вибраної мови та **4,70%** зі стандартним двомовним профілем. Показник описує цей набір. [Методика та порівняння по документах](docs/ocr-audit.md)

## Відтворення перевірок

Для розробки без Docker потрібні Node.js 22.12+, PostgreSQL і Poppler CLI. Для генерації зображень встановіть DejaVu Sans. Запустіть `npm run api` зі змінними `DATABASE_URL`, `JWT_SECRET`, `APP_ORIGIN=http://127.0.0.1:8081`. В іншому терміналі запустіть `npm run dev`.

```sh
npm ci
npm run typecheck
npm run lint
npm run build
TEST_DATABASE_URL='postgresql://user:password@127.0.0.1:5432/docuflow_test' npm test
npx playwright install chromium
npm run test:e2e
npm run audit:ocr
npm run audit:ocr -- --bilingual
```

API-тестам потрібна окрема база з правом створювати тимчасові схеми. Без `TEST_DATABASE_URL` ці тести пропускаються. Playwright потрібен запущений застосунок. [Звіт про перевірки](docs/verification.md)

## Відомі обмеження

Ліміти становлять п’ять файлів за раз, 15 МіБ на файл, 20 сторінок на PDF, 16 мегапікселів на зображення та дві хвилини обробки документа. Дрібний шрифт, рукопис, нахил, складні таблиці та змішаний растровий і вбудований текст можуть вимагати ручних правок. Неоднозначні дати й символи валют можуть залишатися порожніми. Confidence є оцінкою Tesseract.

Перед публічним запуском потрібні HTTPS, production cookies, відновлення акаунтів, моніторинг, квоти, резервне копіювання та перевірка на незалежному наборі документів. [Команди для Git та GitHub](docs/git-publish.md)
