# Dispatch Assistant – Roadmap

Features by phase. See `docs/requirements.md` for the details of each feature.

## MVP

### Done

- [x] Database schema and migrations
- [x] Backend foundation (API, database, health checks, tests)
- [x] Local document storage (S3-compatible)
- [x] Accounts: registration, login, sessions, join codes, and join-request approval
- [x] Trucks and drivers
- [x] Loads and stops (status flow, assignment, facility-local appointment times)
- [x] Documents (uploads, attaching to loads, drivers, and trucks, filters)
- [x] New load from a rate confirmation or manual entry
- [x] Rate confirmation extraction with human review
- [x] Web app (Next.js) for dispatchers and drivers
- [x] In-place load assignment from the loads list and load page, with availability and truck-in-use warnings
- [x] Settings: name, password, sign out everywhere, and light/dark/system theme
- [x] Hybrid search (keyword and semantic) across loads, drivers, trucks, and documents

### Next

- [ ] Read-only assistant that answers questions and drafts messages
- [ ] Deployment (Docker, AWS)

## Later

- [ ] Call recording, transcripts, and search over calls
- [ ] Analytics dashboard
- [ ] Assistant actions (write, send, delete) with human approval
- [ ] Phone agent that answers questions and takes messages
- [ ] Multilingual voice support
