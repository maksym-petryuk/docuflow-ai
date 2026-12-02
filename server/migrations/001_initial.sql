CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 password text NOT NULL, name text NOT NULL, language text NOT NULL DEFAULT 'eng+ukr' CHECK(language IN ('eng','ukr','eng+ukr')),
 theme text NOT NULL DEFAULT 'light' CHECK(theme IN ('light','dark','system')),
 export_format text NOT NULL DEFAULT 'csv' CHECK(export_format IN ('csv','xlsx','json'))
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 name text NOT NULL, storage_name uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(), mime text NOT NULL CHECK(mime IN ('application/pdf','image/jpeg','image/png')),
 original bytea NOT NULL CHECK(octet_length(original) BETWEEN 1 AND 15728640),
 status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED','PROCESSING','NEEDS_REVIEW','REVIEWED','FAILED')),
 type text NOT NULL DEFAULT 'Other Document' CHECK(type IN ('Invoice','Receipt','Delivery Note','Other Document')),
 language text NOT NULL, method text, confidence real CHECK(confidence BETWEEN 0 AND 100), error text,
 created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz, version integer NOT NULL DEFAULT 0
);
CREATE INDEX documents_owner_created ON documents(owner_id,created_at DESC,id);
CREATE INDEX documents_owner_status ON documents(owner_id,status);
CREATE TABLE document_pages (
 document_id uuid REFERENCES documents ON DELETE CASCADE, page integer CHECK(page BETWEEN 1 AND 20),
 raw_text text NOT NULL, method text NOT NULL, confidence real CHECK(confidence BETWEEN 0 AND 100), PRIMARY KEY(document_id,page)
);
CREATE TABLE extracted_fields (
 document_id uuid PRIMARY KEY REFERENCES documents ON DELETE CASCADE,
 initial jsonb NOT NULL, current_fields jsonb NOT NULL
);
CREATE TABLE document_items (
 document_id uuid REFERENCES documents ON DELETE CASCADE, position integer CHECK(position >= 0),
 data jsonb NOT NULL, PRIMARY KEY(document_id,position)
);
CREATE TABLE processing_jobs (
 document_id uuid PRIMARY KEY REFERENCES documents ON DELETE CASCADE,
 attempts integer NOT NULL DEFAULT 0, lease_until timestamptz, claim uuid, queued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX processing_jobs_ready ON processing_jobs(queued_at,lease_until);
CREATE TABLE activity_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 document_id uuid REFERENCES documents ON DELETE SET NULL, action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_user_time ON activity_logs(user_id,created_at DESC);
