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
- Defer advanced indexes such as GIN and HNSW until the corresponding search functionality is implemented.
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