# Architecture

```mermaid
flowchart LR
  Browser["React workspace"] -->|Same origin| Nginx
  Nginx -->|"/api"| Express
  Express -->|Parameterized SQL| PostgreSQL
  PostgreSQL <-->|"Claim, lease, result"| Worker["Backend queue loop"]
  Worker -->|Bytes over stdin| Child["Time-limited OCR subprocess"]
  Child --> Poppler
  Child --> Tesseract
  Child --> Rules["RuleBasedExtractionProvider"]
```

The backend hosts a single worker loop to keep local operation small. The database persists jobs across restarts. A transaction locks the document row with `FOR UPDATE SKIP LOCKED`, leases the job for three minutes, and records a unique claim. Another worker can recover an expired claim. Completion verifies the claim before writing pages, fields, line items and status in one transaction. After three interrupted claims the job fails. A user can requeue a failed job.

`LocalOcrProvider` is the text reader. Poppler probes the page count and extracts PDF text. Pages without usable text are rasterized and read with local Tesseract models. `DocumentExtractionProvider` accepts page text as data and returns a structured result. Its current implementation is `RuleBasedExtractionProvider`. An external provider would require explicit user consent and a validated output contract before accepting private text.

Original bytes are stored as PostgreSQL `bytea` with an independent random storage UUID. This lets upload and queue insertion commit together and makes deletion transactional. The file APIs resolve by document UUID and owner. A PDF preview is a raster image generated in a private temporary directory. The worker removes scratch files even when its OCR subprocess reaches the time limit. PostgreSQL deletion removes records and references. Physical erasure depends on storage, backups and operational retention.

## PostgreSQL schema

```mermaid
erDiagram
  users ||--o{ sessions : owns
  users ||--o{ documents : owns
  users ||--o{ activity_logs : acts
  documents o|--o{ activity_logs : references
  documents ||--o{ document_pages : contains
  documents ||--o| extracted_fields : extracts
  documents ||--o{ document_items : lists
  documents ||--o| processing_jobs : queues
```

| Table              | Role                                                                         |
| ------------------ | ---------------------------------------------------------------------------- |
| `users`            | UUID identity, unique email, salted scrypt password hash and preferences     |
| `sessions`         | Revocable server-side JWT session IDs and expiration                         |
| `documents`        | Owner, original, media type, pipeline state, method, confidence and revision |
| `document_pages`   | Original page text, source method and OCR page confidence                    |
| `extracted_fields` | Initial structured result for the current extraction and editable fields     |
| `document_items`   | Ordered, editable line items                                                 |
| `processing_jobs`  | One job per document, expiring lease, attempt counter and claim              |
| `activity_logs`    | Owner-scoped event metadata without document content                         |

The [initial migration](../server/migrations/001_initial.sql) defines foreign keys, status constraints and indexes. Document writes lock rows and compare edit revisions to prevent lost updates. Owner predicates are part of SQL routes for list, detail, file, preview, mutation, statistics and export. Deletion cascades to private data and jobs.

The frontend uses React Router and TanStack Query. Nginx forwards the API on the same origin. Session cookies are HttpOnly and SameSite Strict, with Secure in production. State-changing API requests require a custom header and reject an unexpected browser origin. Helmet, request limits, MIME/signature checks and bounded processing complement that scope.
