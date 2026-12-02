# REST API

All routes use the `/api` prefix. Sign-in and registration set a session cookie. Every state-changing request sends `X-Docuflow-Request: 1`. Browser requests with an `Origin` header must match `APP_ORIGIN`. JSON bodies use `Content-Type: application/json`. Errors return an `error` string and may include validation issues. A missing or foreign document returns 404.

| Method and path                  | Contract                                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /health`                    | Database readiness, 200 or 503                                                                                 |
| `POST /auth/register`            | `{name,email,password}` → 201 and profile                                                                      |
| `POST /auth/login`               | `{email,password}` → profile                                                                                   |
| `POST /auth/logout`              | Revoke the current server session → 204                                                                        |
| `GET /auth/me`                   | Current profile                                                                                                |
| `PATCH /auth/me`                 | `{name,language,theme,export_format}` → updated profile                                                        |
| `GET /dashboard`                 | Counts, seven UTC days of activity, recent documents and type distribution                                     |
| `GET /documents`                 | Optional `q,status,type,sort,page`. Sort is `newest`, `oldest`, `name` or `total`. Returns `{rows,total,page}` |
| `POST /documents`                | Multipart `files`, up to five PDF/JPEG/PNG files → 202 and queued IDs                                          |
| `GET /documents/:id`             | Document metadata, current fields/items, initial extraction and page text                                      |
| `GET /documents/:id/status`      | Status, extraction method, OCR confidence and failure reason                                                   |
| `GET /documents/:id/file`        | Original file attachment                                                                                       |
| `GET /documents/:id/pages/:page` | Preview image with `X-Page-Count`. Pages start at 1                                                            |
| `PATCH /documents/:id`           | `{version,type,fields,items,reviewed?}` → 204                                                                  |
| `PATCH /documents/:id/fields`    | `{version,fields}` → 204                                                                                       |
| `PUT /documents/:id/items`       | `{version,items}` → 204                                                                                        |
| `POST /documents/:id/reprocess`  | Queue another processing run → 202                                                                             |
| `DELETE /documents/:id`          | Delete the document and its data → 204                                                                         |
| `POST /export`                   | `{ids,format}`, up to 50 IDs, `csv`, `xlsx` or `json` → attachment                                             |

The `fields` object contains `number,date,supplier,customer,currency,subtotal,tax,total`. Empty values are `null`. Dates use ISO date format. Each item has `description,quantity,unitPrice,lineTotal`. Send the latest `version` when editing. A concurrent change or an incompatible processing state returns 409.

Document states are `QUEUED`, `PROCESSING`, `NEEDS_REVIEW`, `REVIEWED`, and `FAILED`. OCR preferences are `eng`, `ukr`, and `eng+ukr`. Themes are `light`, `dark`, and `system`. CSV and XLSX flatten line items to rows and neutralize formula-like strings. JSON keeps the original structured data.
