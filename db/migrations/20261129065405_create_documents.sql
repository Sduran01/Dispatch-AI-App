-- migrate:up

-- Documents: soft-deleted via deleted_at. Soft-deleted documents and their
-- chunks must be excluded from application views, search, and retrieval.
CREATE TABLE documents (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id    bigint NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    uploaded_by        bigint NOT NULL,
    doc_type           text NOT NULL,
    title              text NOT NULL,
    original_filename  text NOT NULL,
    mime_type          text NOT NULL,
    size_bytes         bigint NOT NULL,
    storage_key        text NOT NULL UNIQUE,
    sha256             text NOT NULL,
    page_count         integer,
    status             text NOT NULL DEFAULT 'uploaded',
    processing_error   text,
    extracted_text     text,
    extracted_fields   jsonb,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    deleted_at         timestamptz,
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, uploaded_by)
        REFERENCES users (organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT documents_doc_type_check   CHECK (doc_type IN (
        'rate_confirmation', 'bol', 'pod', 'invoice', 'lumper_receipt',
        'w9', 'insurance', 'registration', 'cdl', 'other'
    )),
    CONSTRAINT documents_status_check     CHECK (status IN ('uploaded', 'processing', 'processed', 'failed')),
    CONSTRAINT documents_size_bytes_check CHECK (size_bytes >= 0),
    CONSTRAINT documents_page_count_check CHECK (page_count >= 0),
    CONSTRAINT documents_sha256_check     CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

CREATE INDEX documents_organization_id_uploaded_by_idx ON documents (organization_id, uploaded_by);
CREATE INDEX documents_organization_id_sha256_idx      ON documents (organization_id, sha256);

CREATE TRIGGER documents_set_updated_at
    BEFORE UPDATE ON documents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Document links: associate a document with exactly one load, driver, or truck
-- in the same organization. Documents with no links are organization-level.
CREATE TABLE document_links (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint NOT NULL,
    document_id      bigint NOT NULL,
    load_id          bigint,
    driver_id        bigint,
    truck_id         bigint,
    created_at       timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, document_id)
        REFERENCES documents (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, load_id)
        REFERENCES loads (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, driver_id)
        REFERENCES drivers (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, truck_id)
        REFERENCES trucks (organization_id, id) ON DELETE CASCADE,
    -- Exactly one target per link; combined with the check, this prevents
    -- duplicate document-to-entity associations.
    UNIQUE NULLS NOT DISTINCT (document_id, load_id, driver_id, truck_id),
    CONSTRAINT document_links_single_target_check
        CHECK (num_nonnulls(load_id, driver_id, truck_id) = 1)
);

CREATE INDEX document_links_load_id_idx   ON document_links (load_id)   WHERE load_id IS NOT NULL;
CREATE INDEX document_links_driver_id_idx ON document_links (driver_id) WHERE driver_id IS NOT NULL;
CREATE INDEX document_links_truck_id_idx  ON document_links (truck_id)  WHERE truck_id IS NOT NULL;

-- Document chunks: dependent records for keyword and semantic search.
-- GIN (tsv) and HNSW (embedding) indexes are deferred until search is implemented.
CREATE TABLE document_chunks (
    document_id      bigint NOT NULL,
    chunk_index      integer NOT NULL,
    organization_id  bigint NOT NULL,
    page_number      integer,
    content          text NOT NULL,
    tsv              tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, content)) STORED,
    embedding        vector(1536) NOT NULL,
    embedding_model  text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, chunk_index),
    FOREIGN KEY (organization_id, document_id)
        REFERENCES documents (organization_id, id) ON DELETE CASCADE,
    CONSTRAINT document_chunks_chunk_index_check CHECK (chunk_index >= 0),
    CONSTRAINT document_chunks_page_number_check CHECK (page_number > 0)
);

-- migrate:down

DROP TABLE document_chunks;
DROP TABLE document_links;
DROP TABLE documents;
