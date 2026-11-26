# Dispatch Assistant – Requirements

## 1. Problem Statement
Dispatching multiple drivers involves many repetitive, tedious tasks: finding loads, communicating with brokers, relaying load information to drivers, organizing and storing driver information, and answering calls.

Calls often go unanswered because of workload or unavailability. The dispatcher may also not be fluent in the language the caller speaks.

## 2. Overview
Dispatch Assistant is a web app for small-fleet dispatchers and self-dispatching
owner-operators. It turns rate confirmations into structured loads (extracted by AI,
confirmed by the dispatcher), keeps loads, drivers, trucks and their documents in one
place, and makes everything searchable by keyword or meaning. A built-in assistant
answers questions about the operation, like "Which drivers are free Monday?" or
"What are the detention terms on load 48213?", using only data the user can access.

Phasing: The MVP targets the dispatcher's desk workload: data entry, search and load management. Missed calls and language barriers are addressed in a later phase with the phone agent and multilingual support (section 6).

## 3.Core Entities
-organization: A fleet or owner-operator business. All drivers, trucks, loads and brokers belong to one organization. 

-Users: Individuals who access the system. Users may have driver role, dispatcher role, or both.

-Drivers: Individuals responsible for transporting freight, including their availability, assignments, and driver-specific information.

-Loads: Freight shipments containing pickup and delivery details, schedules, rates, and assignment information.

-Brokers: Freight intermediaries associated with loads and dispatch operations.

-Trucks: Vehicles used to transport freight and assigned to drivers or loads.

## 4. Scope
### MVP
(this is for the dispatch view)
- Rate con extraction with human review
- Hybrid search (keyword + semantic)
- App agent, read-only: answers questions and drafts messages but takes no write actions
- Load, driver and truck management.
- Role-based access control
### Later
- Call recording, transcripts and RAG
- Analytics dashboard
- Write/send/delete actions (with human approval)
- Phone agent (public tools + take message)

## 5 Functional Requirements

### 5.1 Rate Con Extraction
- FR-1: User can upload a rate con PDF.
- FR-2: System extracts fields (load #, broker, MC, rate, stops, dates) into a form.
- FR-3: Missing or suspicious fields are highlighted.
- FR-4: Nothing is saved until the user confirms.
### 5.2 Search
- FR-5: One search box supports keyword and semantic search.
- FR-6: User can send results to the assistant to summarize.
### 5.3 App Agent
-  FR-: Agent answers questions about loads, drivers, trucks and brokers, e.g. "Which drivers are available Monday?"
- FR-: Agent summarizes search results and load details.
- FR-: Agent only reads data within the user's access scope.
### 5.4 Phone Agent
- FR-x: Agent answers questions about availability, lanes, hours, and policies.
- FR-x: Agent takes messages and creates a callback note summarized.

## 6. Access Control
Access is role-based. Users get roles, roles grant actions, and every request is limited to the records the user may see.

- **Roles:** dispatcher and driver, stored in `users`, `roles` and `user_roles`. A user who picks "both" at registration gets both roles.
- **Permissions:** each role maps to named actions (e.g. `loads.create`, `loads.assign`, `documents.upload`), defined in code for now. Routes check actions, never role names, so permissions can later move to the database without route changes.
- **Combined roles:** driver permissions are a subset of dispatcher permissions. A user with both roles gets the union, which is effectively dispatcher access.
- **Data scope:**
  - **Dispatcher:** all data in their organization.
  - **Driver:** only data associated with them: loads assigned to them, their own driver record, documents linked to those, and documents they uploaded.
- **Loads:** only users with dispatcher permissions can create loads.
- **Brokers:** no direct UI. Brokers are created or matched by MC number during rate con extraction and are visible only through the loads that reference them.
- **Documents:** company folders are managed by dispatchers. only dispatchers can caret and amang folders for now..
- **Conversations:** agent conversations are private to the user who created them.
- **Agent:** the agent acts with the requesting user's permissions and data scope. Search and retrieval apply the same scope before results are ranked.
- **Organizations:** all data belongs to one organization, and every query is filtered by `organization_id`. The MVP supports one dispatcher per organization, but the schema supports multiple users per organization.

## 7.tech stack

-Frontend	Next.js, TypeScript, Tailwind	Voice UI

-Backend	FastAPI, Pydantic	Separate voice service if necessary
-Auth       JWT with refresh tokens, or a provider (Clerk / Auth0)
-Database	PostgreSQL, psycopg, Alembic migrations
-search	Postgres full-text (tsvector) + pgvector for hybrid search

-Agent	LangGraph

-LLM	OpenAI API	Model routing

-Voice AI	—	OpenAi Audio Api/Pipecat

-Telephony	—	Twilio

-Tool integration	Python functions	Internal/external MCP servers

-Evaluation	LangSmith, pytest, OpenEvals	Voice-specific evaluations

-Deployment	Docker, AWS	Independent service scaling



### 8 High-Level Architecture

![High-level architecture: Next.js frontend, FastAPI backend with LangGraph agent, PostgreSQL + pgvector, OpenAI, and future voice assistant](images/architecture.png)
