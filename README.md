# SyncDoc

**Collaborative Document Engine with AST Conflict Resolution**

> **Status:** Repository Initialized (Planning Phase — Team role allocation and final technical specifications are currently being finalized.)  
> **Duration:** 14 December 2026 – 14 January 2027 (4 Weeks)  
> **Organization:** Infotact Solutions — MERN Stack Development (Internship Project 02)

---

## Overview

**SyncDoc** is a real-time collaborative web application (similar to Google Docs) that allows multiple users to create, share, and edit the same structured document simultaneously without page refreshes.

Unlike plain-text editors that suffer from destructive overwrites during concurrent editing, SyncDoc models documents as an **Abstract Syntax Tree (AST)** of structural blocks (headings, paragraphs, lists, code blocks). By combining **AST-based conflict resolution rules** with **CRDT synchronization (Yjs)**, compatible concurrent edits are merged cleanly while conflicting structural changes are detected and handled without silently overwriting anyone's work.

### Problem Statement & Use Case

Multi-user editors frequently lose work when plain-text merging collides on complex structural documents.

- **Team Report Scenario:** Three teammates work on an internship report simultaneously—one edits the introduction, one writes the conclusion, and another updates the objectives. Updates appear live across all screens. If two teammates edit the same paragraph, compatible edits merge automatically while incompatible changes are flagged for resolution, with changes autosaved.
- **Technical Spec Scenario:** Two engineers edit a technical specification concurrently. Engineer A types a new paragraph while Engineer B adds a code block lower down the page. Live visual block-state indicators show who is editing which block, preventing layout-destructive overwrites in real time.

---

## Key Modules

1. **AST Database (`Express` & `Mongoose`)**
   - Nested MongoDB schemas representing structural document nodes (Abstract Syntax Trees) with recursive pre-save validation hooks to trace block relationships, plus user accounts, sharing permissions, and version history.
2. **Synchronization Engine (`Node.js`, `Yjs`, `WebSocket`)**
   - WebSocket routing layer (`y-websocket` / `Socket.io`) utilizing CRDT matrix architectures for document rooms, live cursors, online presence, operational block-locking, reconnection, and autosave.
3. **AST Conflict Resolution Layer (`ProseMirror` / `Tiptap` + `Yjs CRDT`)**
   - Stable node IDs, structural change tracking, AST-based merge rules, and conflict detection/flagging for incompatible concurrent edits.
4. **Custom Collaborative Editor UI (`React` + `TypeScript`)**
   - Block-based rich text editor that applies incoming AST node deltas without triggering full text-area rebuilds, displaying live visual block indicators and user presence.
5. **Transformation & Security Pipeline (`Node.js` & `DOMPurify`)**
   - Backend utilities to compile AST trees cleanly into HTML/PDF exports while sanitizing saved blocks with strict `DOMPurify` rules against XSS injection.

---

## Technology Stack

> *Note: The stack below reflects the project brief and proposed team overview; exact library choices (such as `Tiptap`/`ProseMirror`, `y-websocket`/`Socket.io`, and TypeScript strictness) will be locked during Week 1.*

| Area | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS | Responsive UI, dashboard, sharing controls, live block indicators |
| **Rich Text & AST** | Tiptap / ProseMirror | Block-level rich text editor and document AST model |
| **Backend** | Node.js, Express.js | REST APIs, business logic, AST transformation/export pipeline |
| **Database** | MongoDB, Mongoose | Users, nested AST documents, permissions, and version history |
| **Real-Time Sync** | Yjs, WebSocket (`y-websocket` / `Socket.io`) | CRDT synchronization, document rooms, presence, and live cursors |
| **Conflict Resolution** | AST-based rules + Yjs CRDT | Stable node IDs and structural conflict detection/merging |
| **Security & Auth** | JWT, DOMPurify | Authentication, access control, and XSS sanitization |
| **Tooling** | Git, GitHub, Postman | Version control, PR reviews, and API testing |

---

## Proposed Team Work Plan

> **Allocation Status:** `TBD` — Team member assignments are not yet finalized.

| Role | Focus Area | Core Stack | Primary Deliverable | Assignee |
| :--- | :--- | :--- | :--- | :--- |
| **Member 1** | Frontend Developer | React, TypeScript, Vite, Tailwind CSS, Tiptap | Login/registration, dashboard, block editor, sharing UI, responsive layout | *TBD* |
| **Member 2** | Backend & Database Developer | Node.js, Express.js, MongoDB, Mongoose, JWT, DOMPurify | Auth, document CRUD APIs, nested AST schemas, permissions, version history, export/sanitization | *TBD* |
| **Member 3** | Real-Time Collaboration Developer | Yjs, WebSocket (`y-websocket` / `Socket.io`) | Live editing, document rooms, online presence, live cursors, reconnection, autosave, permission checks | *TBD* |
| **Member 4** | AST Conflict Resolution Developer | TypeScript/JavaScript, ProseMirror, AST rules, Yjs CRDT | Stable node IDs, structural change tracking, merge rules, conflict flagging, concurrent-edit tests | *TBD* |

### Shared Responsibilities
- Use feature branches and pull requests with peer code reviews.
- Coordinate API contracts, editor AST schemas, and database persistence across modules.
- Contribute to automated tests, concurrent-edit stress tests, documentation, and weekly mentor progress updates.

---

## Development Roadmap (4-Week Agile Cadence)

| Milestone | Dates | Goals & Deliverables |
| :--- | :--- | :--- |
| **Week 1** | 14–20 Dec 2026 | Confirm AST requirements & merge rules with mentor, finalize GitHub workflow, design UI & nested MongoDB AST schemas, build auth (login/registration), scaffold React editor foundations, and prototype live editing. |
| **Week 2 & Mid-Project Review** | 21–27 Dec 2026 | Build dashboard, document CRUD, sharing permissions, and autosave. Integrate Yjs WebSocket rooms, presence indicators, and block-locking. **Mid-Project Review:** Markdown-to-JSON AST layout diagrams, delta tracking without corrupting local input, and 10-client concurrent conflict stress test. |
| **Week 3** | 28 Dec 2026 – 3 Jan 2027 | Implement full AST conflict resolution rules, atomic cursor/selection tracking per AST node, and backend PDF/HTML transformation utilities. Run synchronization and concurrent-edit tests. |
| **Week 4 & Final Review** | 4–10 Jan 2027 | Apply strict `DOMPurify` XSS hardening, finalize visual block state indicators and cursor sync, test permissions and conflict edge cases, optimize performance, and deploy. **Final Project Review:** Live multi-user structural editing demo. |
| **Final Wrap-Up** | 11–14 Jan 2027 | Finalize source code, documentation, project report, PPT, and final demonstration. |

---

## Engineering & Evaluation Standards

- **Monorepo & Clean Architecture:** Modular separation across Express REST routes, WebSocket handlers, React components, and Mongoose models.
- **Type Safety & Code Quality:** Strict TypeScript configurations (zero `any` overrides) and clean, well-documented code.
- **Asynchronous Non-Blocking I/O:** Proper `async/await` patterns and JSON serialization for REST and WebSocket payloads.
- **Configuration Management:** Secrets (MongoDB URIs, JWT secrets, API keys) managed via `.env` files (never committed).
- **Performance Benchmarks:** Target sub-5ms database query times, steady 60 FPS viewport responsiveness, and verified zero-overwrite replication across 10 concurrent clients.

---

## Planned Repository Structure

```text
SyncDoc/
├── client/          # React + TypeScript + Vite frontend & collaborative editor UI
├── server/          # Node.js + Express REST APIs, WebSocket/Yjs server, AST schemas & export pipeline
├── docs/            # Architecture diagrams, API contracts, and AST merge rule specifications
└── README.md
```

---

## Getting Started (Once Scaffolded)

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd SyncDoc
   ```
2. Configure environment variables in `.env` (see `.env.example` once added).
3. Install dependencies and run the client and server development servers (setup scripts to be added during Week 1).
