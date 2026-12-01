# Dispatch Assistant – Database Design

## 1. Implementation Principles

- PostgreSQL with pgvector.
- Raw SQL through Psycopg.
- Database migrations managed through dbmate.
- The latest ER diagram defines the entities, attributes, relationships, cardinalities, and nullability.
- Prioritize data integrity, security, simplicity, and maintainability.
- Avoid premature optimization.

## 2. Constraints and Invariants

### 2.1 Referential Integrity

- Enforce primary keys, foreign keys, uniqueness, and nullability according to the ER diagram.
- Enforce business invariants at the database level where practical. Otherwise, enforce them at the application service layer.
- Prevent duplicate associations and invalid domain values.

### 2.2 Tenant Consistency

- Relationships between organization-owned entities must remain within the same organization.
- Enforce tenant consistency using composite foreign keys containing `organization_id` and the referenced entity identifier.
- Retain the existing surrogate primary keys.
- Brokers and roles are global entities and are exempt from tenant consistency constraints.
- Child entities may inherit organization ownership through their parent when appropriate.
- Tenant consistency does not replace application-level authorization and tenant isolation.

### 2.3 Document Associations

- Enforce exactly one non-null entity reference per `document_links` record.
- Prevent duplicate document-to-entity associations.
- Enforce tenant consistency across all document associations.

### 2.4 Data Lifecycle

- Follow the deletion, deactivation, and archiving policies defined in the requirements document.
- Preserve historical operational records and their relationships.
- Use cascading deletion only for dependent records whose lifecycle is tied to their parent.
- Soft-deleted documents and their associated chunks must be excluded from search and retrieval.

## 3. Indexing Strategy

- Implement foundational B-tree indexes for foreign keys, tenant-scoped retrieval, and common lookup operations.
- Avoid redundant indexes, including those already created by primary keys and uniqueness constraints.
- Add advanced indexes such as GIN and HNSW together with the search functionality that uses them.
- Introduce additional indexes based on actual query patterns and performance measurements.

## 4. Migration Strategy

- All schema changes must be implemented through version-controlled dbmate migrations.
- Organize migrations into logical groups based on entity dependencies.
- Maintain reversible migrations.
- Preserve the existing pgvector migration.

## 5. Implementation Guidelines

- Technical implementation decisions are flexible provided they preserve the established business rules and architectural requirements.
- Identify inconsistencies, missing constraints, and potential improvements in the ER diagram.
- Document significant database design decisions and their rationale.
- Verify schema integrity and constraint behavior after applying migrations.

## 6. Design Decisions

Decisions made while implementing the initial schema (migrations `20261129065401`–`20261129065406`). Items marked *(deviation)* differ from the original v2 ER diagram. The Lucidchart diagram and its PNG export have since been updated to show the new table, columns, keys and nullability. CHECK constraints, such as the broker identifier rule, are recorded only in this document and the migrations.

### 6.1 Conventions

- Surrogate keys are `bigint GENERATED ALWAYS AS IDENTITY` (`smallint` for `roles`).
- `created_at` / `updated_at` default to `now()`. A shared `set_updated_at()` trigger maintains `updated_at` on every table that has it.
- Enumerated values use `text` with named `CHECK` constraints instead of PostgreSQL `ENUM` types, because the allowed values are easier to change in later migrations.
- `CHECK` constraints have explicit names so the API layer can map violations to errors. Single-column checks are named `<table>_<column>_check`; checks that span several columns use a descriptive name, such as `brokers_identifier_check`, `document_links_single_target_check`, and `load_stops_window_check`.
- `users.email` must be stored lowercase (`CHECK`), so `UNIQUE(email)` is effectively case-insensitive. The application normalizes emails before writing them.
- USDOT and MC numbers are stored as digits only, without prefixes such as `MC`.

### 6.2 Tenant Consistency

- Every org-owned table that other org-owned tables reference has `UNIQUE (organization_id, id)`: `users`, `drivers`, `trucks`, `loads`, `documents`.
- Child references use composite foreign keys, `(organization_id, <entity>_id)` → `<entity> (organization_id, id)`. Nullable references are checked only when they are non-null (`MATCH SIMPLE`).
- `load_stops` and `messages` inherit their organization through the parent row.

### 6.3 Deletion Policies

| Reference | On delete |
|---|---|
| `load_stops` → `loads`, `messages` → `conversations` | CASCADE |
| `document_links`, `document_chunks` → `documents` | CASCADE |
| `document_links` → `loads` / `drivers` / `trucks` | CASCADE (association rows; allows hard deletion of mistaken loads) |
| `user_roles`, `refresh_tokens` → `users` | CASCADE (association / credential rows) |
| All other references (organizations, users, drivers, trucks, brokers, roles) | RESTRICT |

Users, drivers, and trucks are deactivated, not deleted, so RESTRICT preserves historical loads. The service layer enforces the hard-deletion rule for loads: a load with status `invoiced` or `paid` cannot be hard-deleted. Factoring is recorded through those statuses in the MVP.

### 6.4 Domain Values

- `loads.status`: `booked`, `dispatched`, `in_transit`, `delivered`, `invoiced`, `paid`, `cancelled` (default `booked`).
- `load_stops.stop_type`: `pickup`, `delivery`.
- `documents.doc_type`: `rate_confirmation`, `bol`, `pod`, `invoice`, `lumper_receipt`, `w9`, `insurance`, `registration`, `cdl`, `other`.
- `documents.status`: `uploaded`, `processing`, `processed`, `failed` (default `uploaded`).
- `messages.role`: `user`, `assistant`, `system`, `tool`.
- `roles.name`: `dispatcher`, `driver` (seeded by migration).
- `users.status`: `pending`, `active` (default `active`).
- `trucks.equipment_type` (nullable): `dry_van`, `reefer`, `flatbed`, `step_deck`, `power_only`, `box_truck`, `hotshot`, `other` (migration `20261129180000`, `trucks_equipment_type_check`). It was free text before; a fixed list lets search and the agent filter by equipment.
- `loads.equipment_type` (nullable): the same values as `trucks.equipment_type` (migration `20261130090000`, `loads_equipment_type_check`).
- `organizations.join_code`: 8 characters from `A–Z` and `2–9` without the look-alikes `O`, `0`, `I`, `1` (`CHECK (join_code ~ '^[A-HJ-NP-Z2-9]{8}$')`).

### 6.5 Additions and Changes to the ER Diagram

- *(deviation)* `refresh_tokens` table (`user_id`, unique `token_hash`, `expires_at`, `revoked_at`) supports JWT refresh-token rotation and revocation. Only a hash of each token is stored.
- *(deviation)* Every broker must have at least one identifier: `CHECK (num_nonnulls(mc_number, dot_number) >= 1)`. Each identifier is unique when present. A load whose broker cannot be identified keeps `broker_id` NULL.
- *(deviation)* `loads.created_by` is `NOT NULL`.
- *(deviation)* `trucks` has `UNIQUE (organization_id, unit_number)`.
- *(deviation)* `load_stops.timezone` (nullable IANA zone name) records the facility's local time zone for displaying appointment windows.
- `load_stops (load_id, stop_order)` is unique and `DEFERRABLE INITIALLY IMMEDIATE`, so stops can be reordered within a single transaction.
- `document_links` has `CHECK (num_nonnulls(load_id, driver_id, truck_id) = 1)` and `UNIQUE NULLS NOT DISTINCT (document_id, load_id, driver_id, truck_id)`, which together prevent duplicate associations.
- `document_chunks.tsv` is generated with `to_tsvector('english', content)`.
- *(deviation, migration `20261201090000`)* `document_chunks.embedding` and `embedding_model` are nullable, with `CHECK ((embedding IS NULL) = (embedding_model IS NULL))`. Without an embedding provider, passages are still stored for keyword search, and embeddings are added later. Searches by meaning only compare embeddings from the configured `embedding_model`.
- `loads.notes` (internal, dispatcher-only), `loads.driver_instructions` (written by dispatchers for the driver), and `loads.driver_notes` (written by the assigned driver) separate notes by audience (migration `20261202090000`). Who may read and write each is enforced in the API.
- `documents.index_status` (`pending`, `indexed`, `failed`; default `pending`, migration `20261201090000`) tracks indexing for search, separately from `status` (rate confirmation extraction). Existing documents start `pending`.

### 6.5.1 Registration and Membership (migration `20261129115305`)

- `organizations.join_code` (`NOT NULL`, unique) is the code drivers use to request to join. The application generates it, and regenerating overwrites it, so the old code and its invite links stop working.
- `users.status` is `pending` for drivers awaiting dispatcher approval and `active` otherwise. It is separate from `is_active` (deactivation). Signing in requires `status = 'active' AND is_active`.
- A partial index `users (organization_id) WHERE status = 'pending'` serves the dispatcher's list of join requests.
- **Deletion exception:** rejecting a join request deletes the pending `users` row; its `user_roles` rows go with it through CASCADE. This is the only case where users are deleted. A pending user cannot sign in, so they own no loads, documents, conversations, or sessions, and no RESTRICT foreign key can block the delete.

### 6.6 Intentionally Not Enforced in the Database

- Load numbers are not unique, because brokers assign them independently. The application warns about likely duplicates during rate-confirmation review.
- `drivers.current_truck_id` is not unique, because team drivers may share a truck.
- Each load having at least one pickup and one delivery stop is enforced by the service layer, with the load and its stops written in one transaction.
- Inactive drivers and trucks cannot receive assignments, an organization has one dispatcher in the MVP, and a driver's linked user must hold the driver role. All are enforced in the service layer.
- Deactivation side effects, enforced in the service layer:
  - A driver or truck on a `booked`, `dispatched`, or `in_transit` load cannot be deactivated.
  - Deactivating a truck clears `drivers.current_truck_id` wherever it points to that truck.
  - Deactivating a driver clears their `current_truck_id`.
  - Deactivating a driver deactivates the linked user (`users.is_active`) and revokes their refresh tokens when the user holds only the driver role. Reactivating restores it.
  - Deactivation locks the row `FOR UPDATE`, which conflicts with the `FOR KEY SHARE` lock that foreign-key inserts take and with the `FOR SHARE` lock used when assigning a truck. Concurrent assignments therefore wait for the deactivation. Load assignment (next slice) must also check `is_active` under a `FOR SHARE` lock.
- Load rules enforced in `services/loads.py`: the status transitions (`TRANSITIONS`), a driver and truck for `dispatched`, `in_transit`, and `delivered`, and no hard deletion of `invoiced` or `paid` loads. Status changes, edits, and deletes lock the load row `FOR UPDATE`; assigning a driver or truck locks it `FOR SHARE` and requires it to be active.
- Updating a load's stops replaces them all (delete, then insert in list order) in the load's transaction, so stop ids change. Nothing references stop ids.
- Brokers are matched by `mc_number` or `dot_number` and created only when neither matches; existing broker rows are never updated through loads. A concurrent insert of the same broker is resolved by matching again after the unique violation.
- Documents: `storage_key` is `orgs/{organization_id}/documents/{uuid}`. The service records a document only after reading the stored object and checking its size and file signature, and computes `sha256` itself. `documents (organization_id, sha256)` serves the duplicate warning, which never blocks an upload. `page_count` and `extracted_text` are filled in when the document is indexed for search.
- Rate confirmation extraction uses `documents.status`: `uploaded` → `processing` → `processed` or `failed` (with a user-facing `processing_error`). `extracted_fields` holds `{fields, flags, model, extracted_at}`. Starting a read is a conditional `UPDATE … WHERE status <> 'processing'`, so a read cannot start twice; a read still `processing` after 5 minutes (`updated_at`) is treated as failed and may restart. The model call runs after the request's transaction commits, with its own short transactions. Indexing for search uses `index_status` instead.
- Document visibility in the driver data scope (no `documents.view_all`): documents the user uploaded, and documents linked to their driver record (shared with them), except rate confirmations (`DISPATCHER_ONLY_DOC_TYPES`), which drivers can neither see nor upload. Links to a load or truck grant nothing. The rule is one SQL fragment (`VISIBLE` in `repositories/documents.py`) used by every document query, including search. Every document query also filters `deleted_at IS NULL`.
- VINs are format-checked by the API (17 characters, no `I`/`O`/`Q`, uppercase) but not unique.
- Driver availability is derived from active loads and stop windows. There is no availability table in the MVP.
- Broker rows are global. Org-facing flows only insert or match brokers and never edit shared broker data; per-load broker contacts are stored on `loads`.

### 6.7 Indexes

- Foreign keys are indexed unless an existing primary key or unique constraint already starts with the foreign key columns, such as `UNIQUE (organization_id, id)`, `PRIMARY KEY (user_id, role_id)`, or `PRIMARY KEY (document_id, chunk_index)`.
- Exception: `user_roles.role_id` is not indexed. Roles are global, are never deleted, and nothing queries user roles by role.
- Additional lookup indexes: `loads (organization_id, status)` and `loads (organization_id, load_number)`, `documents (organization_id, sha256)` for duplicate-upload detection, and `messages (conversation_id, id)` for ordered message retrieval.
- Search (migration `20261201090000`): GIN on `document_chunks.tsv` and HNSW (`vector_cosine_ops`) on `document_chunks.embedding`. Searches by meaning filter by organization and data scope after the HNSW scan, so they set `hnsw.iterative_scan = relaxed_order` (pgvector 0.8+) to keep scanning until enough rows pass the filter. Record search (loads, drivers, trucks) and title search use `ILIKE` without an index; that suits small fleets, and trigram indexes (`pg_trgm`) can be added if it gets slow.

### 6.8 Deferred

- A least-privilege application database role and row-level security as defense in depth.