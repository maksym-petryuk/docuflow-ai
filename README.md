# Docuflow AI

Docuflow AI is a self-hosted workspace for turning invoices, receipts and delivery notes into editable data. Upload a PDF or image, compare the extracted fields with the original, resolve discrepancies and export the result to CSV, XLSX or JSON. Poppler, Tesseract and English/Ukrainian extraction rules run on the application server.

[Українська інструкція](README.uk.md) · [OCR audit](docs/ocr-audit.md) · [Architecture](docs/architecture.md) · [REST API](docs/api.md)

![Docuflow AI landing page with the interactive invoice demo](docs/screenshots/landing.png)

## Run locally

Requires Docker Engine, Docker Compose v2 and OpenSSL. Run from the project root. An existing `.env` is preserved.

```sh
if [ ! -f .env ]; then
  (umask 077; printf 'DOCUFLOW_DB_PASSWORD=%s\nDOCUFLOW_JWT_SECRET=%s\n' \
    "$(openssl rand -hex 24)" "$(openssl rand -hex 48)" > .env)
fi
docker compose up --build -d
```

Open [http://127.0.0.1:8081](http://127.0.0.1:8081). Only Nginx binds to the host, on loopback. The API and PostgreSQL stay on the project network. For another port, update both `DOCUFLOW_PORT` and `DOCUFLOW_ORIGIN` in `.env`. `docker compose down` stops the services and preserves the PostgreSQL volume.

1. Create an account and upload the [text invoice](docs/samples/audit/01-us-invoice.pdf), [scanned Ukrainian receipt](docs/samples/audit/04-uk-receipt-scan.pdf), or [simulated receipt photo](docs/samples/audit/05-us-receipt-photo.jpg). The [full synthetic corpus](docs/samples/audit/) contains 12 files.
2. For a single-language scan, select that language in **Settings** before uploading. A file already uploaded can be processed again with the new preference.
3. Open **Needs review**. The viewer shows the original, local extraction method, raw page text and any missing data or amount differences. Correct fields and line items, then save and mark the document as reviewed.
4. Export from the viewer or select several documents in **Documents** for batch export.

## Screenshots

| Dashboard                                                               | Document viewer                                                                    |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ![Dashboard with processing statistics](docs/screenshots/dashboard.png) | ![Original document beside editable extracted fields](docs/screenshots/viewer.png) |

[Mobile document viewer](docs/screenshots/mobile.png) · [Dark dashboard](docs/screenshots/dark.png)

## Measured OCR and extraction

The audit compares each output to independently written reference fields and transcripts for 12 synthetic files. With a single-language profile selected per fixture, the parser matched **103 of 108 metadata values** and **11 of 12 item tables**. Tesseract produced **22 edits over 1,085 reference characters (2.03% CER)** over seven raster inputs. With the default bilingual profile the same raster inputs produced **51 edits (4.70% CER)**. The five embedded-text PDFs are excluded from OCR CER. See the [per-file results and baseline](docs/ocr-audit.md).

## Architecture

React, TypeScript, Vite and TanStack Query power the workspace. Express and PostgreSQL handle authentication, original files, extraction results and the durable job queue. The worker invokes Poppler and Tesseract in a time-limited subprocess. Owner-scoped API queries protect originals and exports. Spreadsheet exports neutralize formula-like text. [Architecture and data model](docs/architecture.md)

## Development and checks

Use Node.js 22.12+, PostgreSQL and the Poppler CLI tools `pdfinfo`, `pdftotext` and `pdftoppm`. The fixture generator uses DejaVu Sans. Outside Docker, run `npm run api` with `DATABASE_URL`, `JWT_SECRET` and `APP_ORIGIN=http://127.0.0.1:8081`, then `npm run dev` in a separate terminal. Vite forwards `/api` to the loopback API on port 8082.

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

The API suite creates and removes an isolated schema in the configured test database. It skips database tests when `TEST_DATABASE_URL` is absent. Playwright needs a running application. Set `E2E_BASE_URL` for a different origin and `SAVE_SCREENSHOTS=1` to refresh the portfolio images. [Verification results](docs/verification.md)

## Limits and release scope

- Five files per request, 15 MiB per file, 20 pages per PDF and 16 megapixels per image. A document has a two-minute processing budget.
- Printed text and simple item tables are the primary target. Handwriting, skew, damaged columns and mixed embedded/raster content may need manual edits. Ambiguous numeric dates and currency symbols can remain blank.
- OCR confidence comes from Tesseract. Document-level confidence is the mean across OCR pages. Reprocessing replaces editable fields and rows when successful.
- For public use, configure HTTPS and production cookies, account recovery, email verification, quotas, retention, backups and monitoring. Measure accuracy and throughput on representative independent documents before making product claims.

[Manual Git and GitHub commands](docs/git-publish.md)
