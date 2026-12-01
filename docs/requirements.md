# Dispatch Assistant – Requirements

## 1. Problem Statement

Dispatching multiple drivers involves many repetitive, tedious tasks: finding loads, communicating with brokers, relaying load information to drivers, organizing and storing driver information, and answering calls.

Calls often go unanswered because of workload or unavailability. The dispatcher may also not be fluent in the language the caller speaks.

## 2. Overview

Dispatch Assistant is a web application for small-fleet dispatchers and self-dispatching owner-operators. It turns rate confirmations into structured loads (extracted by AI and confirmed by the dispatcher), keeps loads, drivers, trucks, and their documents in one place, and makes everything searchable by keyword or meaning.

A built-in assistant answers questions about the operation, such as "Which drivers are free Monday?" or "What are the detention terms on load 48213?", using only data the requesting user can access.

**Phasing:** The MVP targets the dispatcher's desk workload: data entry, search, and load management. Missed calls and language barriers are addressed in a later phase through the phone agent and multilingual support.

## 3. Core Entities

- **Organizations:** Fleet or owner-operator businesses. Each user, driver, truck, and load belongs to one organization.
- **Users:** Individuals who access the system. Users may have the driver role, dispatcher role, or both.
- **Drivers:** Individuals responsible for transporting freight, including their availability, assignments, and driver-specific information.
- **Loads:** Freight shipments containing pickup and delivery details, schedules, rates, and assignment information.
- **Brokers:** Freight intermediaries associated with loads. Broker records are shared across organizations.
- **Trucks:** Vehicles used to transport freight and assigned to drivers or loads.

## 4. Scope

### MVP

The initial application focuses on the dispatcher view.

- Rate confirmation extraction with human review.
- Hybrid search (keyword and semantic).
- Read-only application agent that answers questions and drafts messages but takes no write actions.
- Load, driver, and truck management.
- Document management.
- Role-based access control.

### Later

- Call recording, transcripts, and RAG.
- Analytics dashboard.
- Agent write, send, and delete actions with human approval.
- Phone agent with restricted tools and message-taking capabilities.
- Multilingual voice support.

## 5. Functional Requirements

### 5.1 Rate Confirmation Extraction

- FR-1: Users with appropriate permissions can upload a rate confirmation PDF.
- FR-2: The system extracts fields (load number, broker, MC number, rate, stops, and dates) into a form.
- FR-3: Missing or suspicious fields are highlighted for review.
- Implemented with the OpenAI API (see 11): the uploaded rate confirmation is sent to OpenAI, which returns the fields in a fixed format. Fields that are missing, unreadable, or that the model marks as uncertain are highlighted. Rate confirmations contain business data (brokers, rates, addresses); OpenAI does not train on API data by default and may retain it for up to 30 days for abuse monitoring.
- FR-4: A load is not created until the user confirms the extracted information. The uploaded document may be stored and processed before confirmation.

### 5.2 Search

- FR-5: One search box supports keyword and semantic search.
  - Implemented as a search box in the header (Ctrl+K) with results grouped by loads, drivers, trucks, and documents, and a full results page. Records match by keyword. Documents match by title, by the words in their text (PostgreSQL full-text search), and by meaning (OpenAI embeddings stored with pgvector); the rankings are merged with reciprocal rank fusion. Text comes from the PDF text layer, or for scans and photos from transcription with the OpenAI API. Without an API key, search is keyword-only.
- FR-6: Users can send search results to the assistant for summarization.

### 5.3 Application Agent

- FR-7: The agent answers questions about loads, drivers, trucks, and brokers, such as "Which drivers are available Monday?"
- FR-8: The agent summarizes search results and load details.
- FR-9: The agent only reads data within the requesting user's access scope.
- FR-10: The agent can draft messages but cannot send them or modify operational records in the MVP.

### 5.4 Phone Agent (Later Phase)

- FR-11: The phone agent answers authorized questions about availability, lanes, hours, and policies.
- FR-12: The phone agent takes messages and generates summarized callback notes.

## 6. Access Control

Access is role-based. Users are assigned roles, roles grant permissions, and every request is limited to the records the requesting user is authorized to access.

- **Roles:** Dispatcher and driver, stored in `users`, `roles`, and `user_roles`. A user who selects both at registration receives both roles.

- **Registration:** At registration, a user selects dispatcher, driver, or both.
  - **Dispatcher or both:** A new organization is created, and the user becomes its dispatcher. This covers owner-operators who dispatch themselves and dispatchers who run a fleet. A user who selects both also gets their own driver record, linked to their account.
  - **Driver:** The user joins an existing organization with that organization's join code. The code is entered during registration, or arrives pre-filled through an invite link the dispatcher shares, since the link contains the code. Both paths behave the same.
  - **Approval:** A driver who registers with a join code is created in that organization with a pending status and cannot log in until a dispatcher approves the request. The dispatcher approves or rejects each request. On approval, the user is linked to an existing driver record or a new one is created. Rejecting a request deletes the pending account, so the person can register again with the correct code.
  - **Join codes:** Each organization has one join code. Dispatchers can view and regenerate it; regenerating makes the previous code and its invite links stop working. Organizations are not listed or searchable.
  - **Sessions:** Users stay signed in for 30 days since their last activity. Sessions can be ended on one device (logout) or on all devices.
  - **Later:** Personal single-use invitations and email verification.

- **Permissions:** Each role maps to named actions (e.g., `loads.create`, `loads.assign`, `documents.upload`), defined in application code for now. Routes check permissions rather than role names, allowing permissions to move to the database later without requiring route changes.

- **Combined roles:** Driver permissions are a subset of dispatcher permissions. A user with both roles receives the union of their permissions, which is effectively dispatcher access.

- **Data scope:**
  - **Dispatcher:** Operational data within their organization, excluding other users' private agent conversations.
  - **Driver:** Only data associated with them: loads assigned to them (see Loads), their own driver record, the documents described under Documents, and nothing else in their organization.

- **Loads:** Only users with dispatcher permissions can create loads. Drivers see the loads assigned to them, read-only (except their driver notes), without the rate and without internal notes. Load notes are split by audience:

  | Note type | Dispatcher | Assigned driver |
  |---|---|---|
  | Internal notes | Read/write | No access |
  | Driver instructions | Read/write | Read only |
  | Driver notes | Read | Read/write |

  Internal notes are never returned to, searched by, or retrieved for driver-only accounts. Driver notes belong to the load, so after a reassignment the new driver sees them.

- **Brokers:** No dedicated management interface in the MVP. Brokers are created or matched by MC or DOT number when a load is entered or a rate confirmation is processed, and every broker record must have at least one of them. They are accessible through authorized loads that reference them. Broker records are shared across organizations. A load's broker is optional (see 10).

- **Documents:** Dispatchers can manage documents within their organization. Drivers upload documents (such as BOLs, PODs, and lumper receipts) to loads assigned to them and to their own driver record (such as their CDL), and delete documents they uploaded. Folder management is outside the current MVP.
  - **Driver document access:** a driver can view a document only if they uploaded it themselves, or a dispatcher shared it with them by linking it to their driver record.
  - **Exception:** rate confirmations (they show the rate) are always dispatcher-only, however they are linked, and drivers cannot upload them.
  - Being assigned to a load or truck does not grant access to the documents linked to that load or truck. Everything else is dispatcher-only until shared.
  - **Sharing:** on a load with an assigned driver, the dispatcher chooses Share with driver (when uploading, or later from the document's menu), which adds a link to the driver's record; the document is not uploaded twice. Stop sharing removes that link. Sharing is with the person: if the load is reassigned, the first driver keeps what was shared with them and the new driver sees it only once shared.
  - The same rule applies to listing, viewing, and downloading documents, to their attachments, to full-text and semantic search, and to agent retrieval.

- **Conversations:** Agent conversations are private to the user who created them.

- **Agent:** The agent operates with the requesting user's permissions and data scope. Search and retrieval enforce the same access restrictions before results are ranked, using the same visibility rules as the API (one shared definition), so rates, internal notes, and dispatcher-only documents never reach a driver through search or the agent.

- **Organizations:** Organization-owned data must be isolated from other organizations. Ownership is determined either directly through `organization_id` or indirectly through parent relationships. Shared entities, such as brokers and role definitions, are not organization-owned. The MVP supports one dispatcher per organization, while the schema supports multiple users per organization.

- **Tenant consistency:** Relationships between organization-owned entities must not cross organizational boundaries.

## 7. Technology Stack

| Component | MVP | Future Extensions |
|---|---|---|
| Frontend | Next.js, TypeScript, Tailwind CSS | Voice UI |
| Backend | FastAPI, Pydantic | Separate voice service if necessary |
| Authentication | JWT access tokens with rotating refresh tokens (hashed refresh tokens stored in PostgreSQL) | |
| Database | PostgreSQL, Psycopg, dbmate | |
| Search | PostgreSQL full-text search (`tsvector`) and pgvector | |
| Document storage | Amazon S3 (RustFS as the S3-compatible store for local development) | |
| Agent | LangGraph | |
| LLM | OpenAI API | Model routing |
| Voice AI | — | OpenAI Audio API / Pipecat |
| Telephony | — | Twilio |
| Tool integration | Python functions | Internal/external MCP servers |
| Evaluation | LangSmith, pytest, OpenEvals | Voice-specific evaluations |
| Deployment | Docker, AWS | Independent service scaling |

## 8. High-Level Architecture

![High-level architecture: Next.js frontend, FastAPI backend with LangGraph agent, PostgreSQL + pgvector, OpenAI, and future voice assistant](images/architecture.png)

## 9. Deletion and Deactivation Rules

### 9.1 Deactivation

Use `is_active = false` rather than hard deletion.

- **Users:** Deactivated users cannot log in. Their historical records, including loads created, documents uploaded, and conversations, are preserved. Reactivate existing accounts instead of re-registering. Email addresses remain unique. Exception: a rejected join request is deleted, because a pending account never had access and owns no records.
- **Drivers:** Inactive drivers are hidden from assignment pickers and cannot receive new assignments but remain associated with historical loads. A driver on an active load (`booked`, `dispatched`, or `in_transit`) cannot be deactivated until the load is reassigned or completed. Deactivating a driver clears their current truck. If the driver's linked account holds only the driver role, the account is deactivated as well and signed out everywhere. Reactivating the driver restores it. Accounts that also hold the dispatcher role are not affected.
- **Trucks:** Inactive trucks are hidden from assignment pickers and cannot receive new assignments but remain associated with historical loads. A truck on an active load cannot be deactivated. Deactivating a truck unassigns it from any driver whose current truck it is. Unit numbers stay reserved by inactive trucks; reactivate the truck instead of creating a new one.

### 9.2 Soft Deletion and Archiving

- **Documents:** Setting `deleted_at` hides a document from normal application views and excludes it from search and RAG. Document and chunk retrieval must exclude records whose parent document has been soft-deleted.
- **Conversations:** Setting `archived_at` hides a conversation from the main conversation list without deleting its messages.

### 9.3 Load Cancellation

- Loads are normally preserved and cancelled using `status = 'cancelled'`.
- Hard deletion is permitted only for mistaken entries that have not been invoiced or factored, subject to applicable business rules. In the MVP, factoring is recorded through the `invoiced` and `paid` statuses, so loads with either status cannot be hard-deleted.

### 9.4 Dependent Records

Dependent records are physically deleted when their parent is physically deleted:

- `load_stops` with their load.
- `document_links` with their document.
- `document_chunks` with their document.
- `messages` with their conversation.

Association records are also physically deleted with either side of the association:

- `document_links` with their load, driver, or truck.
- `user_roles` and `refresh_tokens` with their user.

Soft deletion or archiving of a parent does not physically delete its dependent records.

### 9.5 Shared Entities

- **Brokers:** Shared across organizations and not deleted through normal application operations.

## 10. Load Rules

- **Status flow:** `booked` → `dispatched` → `in_transit` → `delivered` → `invoiced` → `paid`. A load moves one step forward, or one step back to correct a mistake. Loads can be cancelled while `booked`, `dispatched`, or `in_transit`, and a cancelled load can be restored to `booked`. Invoiced and paid loads cannot be cancelled.
- **Assignment:** `dispatched`, `in_transit`, and `delivered` loads must have a driver and a truck. Newly assigned drivers and trucks must be active. A driver or truck may be on several active loads (back-to-back bookings); the application warns instead of blocking. A driver's current truck is only their usual truck and the default when they are picked: any active truck can go on any load, and choosing another driver's usual truck warns instead of blocking. Conflicts are not checked against appointment times; the dispatcher decides.
- **Stops:** every load has at least one pickup and one delivery, in any order.
- **Editing:** loads can be edited at any status.
- **Load numbers:** not unique, because brokers number loads independently. The application warns when the same load number already exists, more strongly when the broker also matches, but never blocks saving.
- **Appointment times** are entered and shown in the facility's local time zone, which defaults from the stop's state and can be changed. A stop with an appointment window must have a time zone.
- **Brokers:** optional, to keep load entry quick. A broker is linked only when an MC or DOT number identifies it (matched, or created with its name); a name alone does not link one, and the load is saved without a broker, which can be added later. Matching never edits the shared broker record. Extraction never assumes the company that issued the document is the broker: shippers and customers also send load paperwork.

## 11. Document Rules

- **Files:** PDF, JPEG, or PNG, at most 25 MB. The file type is checked from the file's contents, not only its name.
- **Duplicates:** uploading a file already in the organization (same contents) shows a warning with the existing document. Uploading anyway is allowed.
- **Deletion:** soft delete (see 9.2), only from the Documents page, so users aren't confused about whether they are removing a document from a record or deleting it. Dispatchers can delete any document; drivers only their own uploads. Drivers have a Documents page with their own documents for this.
- **Attaching and detaching:** documents are attached to other loads, drivers, or trucks from the Documents page. On a load, driver, or truck, a document can only be detached from that record (and renamed or retyped by dispatchers); it stays in Documents. Drivers can detach their own uploads from their loads and driver record, like dispatchers.
- **New load from a rate confirmation:** a dispatcher chooses to upload the rate confirmation or enter the load manually. After upload, the load form is shown next to the document; saving creates the load and attaches the document (FR-4). Uploaded rate confirmations not yet turned into a load are listed so they can be resumed or discarded, with their reading status.
- **Automatic reading (5.1):** right after upload, the rate confirmation is read in the background. The review screen waits ("Reading your rate confirmation…"), then shows the form filled in with flagged fields highlighted; the dispatcher checks, corrects, and saves. If reading fails, the reason is shown with Try again and Enter manually instead. Documents that are not rate confirmations are reported as such. Extraction results include the rate, so only users who can see rates see them.

## 12. Document Linking Rules

- Each `document_links` record must associate a document with exactly one load, driver, or truck.
- A document with no associations is an organization-level document (e.g., a W-9).
- A document can have multiple associations through separate records (e.g., a settlement covering several loads).
- Duplicate document-to-entity associations are prohibited.
- Documents can only be associated with entities belonging to the same organization.