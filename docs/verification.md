# Verification results

| Check                                               | Result                                                                                                          |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| TypeScript typecheck, ESLint, Vite production build | Passed                                                                                                          |
| Vitest with PostgreSQL 17                           | 27 tests passed across 3 test files                                                                             |
| Playwright against Docker Compose                   | 3 Chromium end-to-end scenarios passed                                                                          |
| Live backend restart with a queued document         | Passed. The job moved from `QUEUED` to `NEEDS_REVIEW` after the restart and restored the expected total of 7.56 |
| npm dependency audit                                | 0 vulnerabilities reported at verification time                                                                 |
| Publication candidate and frontend bundle scan      | No configured local secrets or recognized credential patterns found                                             |
| Git initialization                                  | Blocked by the read-only `.git` directory                                                                       |

Vitest verified all 12 reference transcripts independently of OCR, review warning logic, unauthorized access, CSRF, ownership, editing and revision conflicts, upload signature and MIME checks, acceptance at exactly five files and 15 MiB, rejection beyond the limits, PDF page and image pixel caps, and rollback of a mixed invalid batch. It also verified language-specific OCR, scanned PDF rasterization, per-owner dashboard statistics, and CSV, XLSX and JSON downloads. Mixed-owner export requests were rejected in all three formats. The spreadsheet tests opened the generated XLSX to check data and formula-like text.

The in-flight recovery test killed a real worker process after it acquired a PostgreSQL lease. A second worker could not claim the live lease. The test advanced the lease to expiration to avoid a three-minute delay, launched a new process, and observed the recovered extraction. A separate smoke check restarted the running Compose backend while a synthetic receipt photo was queued for reprocessing.

Chromium verified the landing demo, layout at 320 px, registration, upload and OCR, document review and editing, the missing-data and amount warnings, XLSX download, sign-out, dark theme, mobile viewer tabs, and group JSON export. The [five screenshots](screenshots/) were captured from the synthetic browser runs.

The publication scan evaluated the files allowed by `.gitignore` via ripgrep and inspected the production bundle. The local `.env` was excluded and its two configured secret values were absent from the candidates and bundle. The only PDFs and raster images in the candidate set were [synthetic fixtures](samples/audit/) and product screenshots. There is no staged Git index in this environment.

Production TLS, non-Chromium browsers, high-volume workloads and accuracy on an independent corpus were outside this local verification. See the [OCR audit](ocr-audit.md) for the measured synthetic corpus data.
