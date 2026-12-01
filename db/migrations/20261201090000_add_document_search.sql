-- migrate:up

-- Hybrid search (FR-5): each document's text is split into chunks with a keyword
-- index (tsv) and, when an embedding provider is configured, a semantic one
-- (embedding).

-- Whether the document's text has been chunked for search. Separate from status,
-- which tracks rate confirmation extraction. 'pending' documents (new uploads, and
-- every document that existed before this migration) are picked up by indexing.
ALTER TABLE documents
    ADD COLUMN index_status text NOT NULL DEFAULT 'pending',
    ADD CONSTRAINT documents_index_status_check
        CHECK (index_status IN ('pending', 'indexed', 'failed'));

-- Without an embedding provider, chunks are still stored for keyword search; their
-- embedding is filled in once a provider is configured.
ALTER TABLE document_chunks
    ALTER COLUMN embedding DROP NOT NULL,
    ALTER COLUMN embedding_model DROP NOT NULL,
    ADD CONSTRAINT document_chunks_embedding_model_check
        CHECK ((embedding IS NULL) = (embedding_model IS NULL));

CREATE INDEX document_chunks_tsv_idx ON document_chunks USING gin (tsv);
CREATE INDEX document_chunks_embedding_idx
    ON document_chunks USING hnsw (embedding vector_cosine_ops);

-- migrate:down

DROP INDEX document_chunks_embedding_idx;
DROP INDEX document_chunks_tsv_idx;
DELETE FROM document_chunks WHERE embedding IS NULL;
ALTER TABLE document_chunks
    DROP CONSTRAINT document_chunks_embedding_model_check,
    ALTER COLUMN embedding SET NOT NULL,
    ALTER COLUMN embedding_model SET NOT NULL;
ALTER TABLE documents
    DROP CONSTRAINT documents_index_status_check,
    DROP COLUMN index_status;
