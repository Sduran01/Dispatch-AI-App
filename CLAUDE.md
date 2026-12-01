# Dispatch Assistant — Engineering Guidelines

## 1. Project Context

Dispatch Assistant is an AI-powered dispatch management application for small trucking fleets and self-dispatching owner-operators.

The project prioritizes correctness, security, simplicity, maintainability, and reproducibility.

## 2. Project Documentation

Consult the relevant documentation before implementing or modifying functionality.

- `docs/requirements.md` — Business requirements, application behavior, access control, technology stack, and MVP scope.
- `docs/database-design.md` — Database implementation principles, constraints, invariants, and indexing strategy.
- `docs/images/architecture.png` — High-level system architecture.
- `docs/images/Dispatch AI App Database ER diagram (crow's foot) - v2 - Updated design.png` — Database entities, attributes, relationships, and cardinalities.
- [Lucidchart ER Diagram — Page 2, v2 Updated Design](https://lucid.app/lucidchart/1cb4505e-9785-4521-b31e-69e2f31e5e63/edit?page=SQOOXP.DW-5m) — Original database design.
- `docs/api-design.md` — API conventions, authentication, permissions, and endpoint overview.
- `docs/roadmap.md` — Features done and planned, by phase (MVP and later).
- `README.md` — Local development setup and project commands.

When modifying the database, review both the ER diagram and database design document.

Identify and report inconsistencies between documentation and implementation. Do not silently resolve significant architectural or business-rule conflicts.

## 3. Engineering Principles

- Follow the technology stack defined in `docs/requirements.md`.
- Prefer simple, maintainable solutions over unnecessary abstractions.
- Avoid premature optimization and overengineering.
- Follow existing project conventions.
- Keep responsibilities separated between application layers.
- Validate inputs at appropriate application boundaries.
- Use parameterized SQL queries.
- Avoid hardcoded credentials and secrets.
- Do not introduce unnecessary dependencies.
- Keep documentation consistent with significant implementation decisions.

## 4. Database Guidelines

- Manage all schema changes through version-controlled dbmate migrations.
- Preserve referential integrity and tenant consistency.
- Follow the constraints, invariants, and lifecycle policies in `docs/database-design.md`.
- Use transactions for operations requiring atomicity.
- Avoid redundant indexes and premature query optimization.
- Verify migrations and database constraints after implementation.
- Never perform destructive database operations without explicit approval.

## 5. Security and Authorization

- Enforce authorization on the backend.
- Check permissions rather than hardcoded role names.
- Enforce organization isolation and user-specific data scope.
- Agent tools must operate with the requesting user's permissions.
- Agent tools must not bypass application authorization.
- Search and retrieval must respect the requesting user's authorized data scope.
- The application agent's operational tools are read-only during the MVP.
- Never expose or commit credentials, API keys, or other secrets.

## 6. Development Workflow

- Inspect the relevant code and documentation before making changes.
- Identify dependencies and potential consequences of changes.
- Keep changes focused on the requested task.
- Test and verify implementations.
- Update relevant documentation when architectural decisions or setup instructions change.
- Maintain reproducibility across macOS and Windows WSL2.
- Do not commit or push changes without explicit authorization.
- When authorized to commit, commit directly on `main` unless a branch or pull request is requested.

## 7. Agent Autonomy

You have autonomy over technical implementation decisions within the established requirements and architectural boundaries.

Critically evaluate existing designs rather than blindly implementing them. Suggest improvements when they meaningfully improve correctness, security, performance, or maintainability.

Make routine engineering decisions independently.

Consult the developer before:

- Changing established business rules.
- Making significant architectural changes.
- Expanding the MVP scope.
- Introducing major dependencies.
- Performing destructive operations.

Explain significant technical decisions, assumptions, trade-offs, and unresolved issues.