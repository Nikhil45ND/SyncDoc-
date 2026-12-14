# SyncDoc

**Collaborative Document Engine with AST Conflict Resolution**

> **Status:** Initialized — Architecture & documentation setup in progress.

---

## Overview

**SyncDoc** is a real-time collaborative web application that allows multiple users to create, share, and edit the same structured document simultaneously without page refreshes.

Unlike plain-text editors that suffer from destructive overwrites during concurrent editing, SyncDoc models documents as an **Abstract Syntax Tree (AST)** of structural blocks (headings, paragraphs, lists, code blocks). By combining **AST-based conflict resolution rules** with **CRDT synchronization (Yjs)**, compatible concurrent edits are merged cleanly while conflicting structural changes are detected and handled without silently overwriting anyone's work.

### Problem Statement & Use Case

Multi-user editors frequently lose work when plain-text merging collides on complex structural documents.

- **Collaborative Report Editing:** Multiple authors work on different sections of a shared document simultaneously—updates appear live across all screens. When two users edit the same paragraph, compatible changes merge automatically while incompatible structural edits are flagged for resolution, with changes autosaved.
- **Technical Specification Editing:** One user types a new paragraph while another concurrently inserts a code block elsewhere in the document. Live visual block-state indicators show who is editing each block, preventing layout-destructive overwrites in real time.

---

## Core Architecture & Modules

1. **AST Document Database (`Express` & `Mongoose`)**
   - Nested MongoDB schemas representing structural document nodes (Abstract Syntax Trees) with recursive pre-save validation hooks to preserve block hierarchy, alongside user accounts, role-based sharing permissions, and version history.
2. **Real-Time Synchronization Engine (`Node.js`, `Yjs`, `WebSocket`)**
   - WebSocket routing layer (`y-websocket` / `Socket.io`) built on CRDT matrix architectures for document rooms, live cursors, online presence, operational block-locking, automatic reconnection, and autosave.
3. **AST Conflict Resolution Layer (`ProseMirror` / `Tiptap` + `Yjs CRDT`)**
   - Stable node IDs, structural diff tracking, AST-based merge rules, and conflict detection/flagging for incompatible concurrent edits.
4. **Block-Based Collaborative Editor UI (`React` + `TypeScript`)**
   - Rich text editor that applies incoming AST node deltas incrementally without triggering full document re-renders, displaying live user presence and active block indicators.
5. **Transformation & Security Pipeline (`Node.js` & `DOMPurify`)**
   - Backend utilities to compile AST structures into clean HTML and PDF exports while enforcing strict `DOMPurify` sanitization against XSS payloads.

### Sync & Conflict Resolution Flow

```text
User Edit (Tiptap / ProseMirror)
        │
        ▼
Local AST Delta + Yjs CRDT Update ──► WebSocket Room Broadcast
                                              │
        ┌─────────────────────────────────────┴─────────────────────────────────────┐
        ▼                                                                           ▼
Compatible Structural Edits                                              Conflicting Node Edits
(Merged cleanly via CRDT + AST rules)                                    (Flagged for explicit resolution)
        │                                                                           │
        └─────────────────────────────────────┬─────────────────────────────────────┘
                                              ▼
                       Validated & Sanitized Persistence (MongoDB + DOMPurify)
```

---

## Technology Stack

| Area | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS | Responsive UI, dashboard, sharing controls, live block indicators |
| **Rich Text & AST** | Tiptap / ProseMirror | Block-level rich text editor and document AST model |
| **Backend** | Node.js, Express.js | REST APIs, business logic, AST transformation/export pipeline |
| **Database** | MongoDB, Mongoose | Users, nested AST documents, permissions, and version history |
| **Real-Time Sync** | Yjs, WebSocket (`y-websocket` / `Socket.io`) | CRDT synchronization, document rooms, presence, and live cursors |
| **Conflict Resolution** | AST-based rules + Yjs CRDT | Stable node IDs and structural conflict detection/merging |
| **Security & Auth** | JWT, DOMPurify | Authentication, access control, and XSS sanitization |
| **Tooling** | Git, GitHub, Postman | Version control and API testing |

---

## Engineering Standards

- **Modular Monorepo Architecture:** Clean separation across Express REST routes, WebSocket event handlers, React UI components, and Mongoose models.
- **Type Safety:** Strict TypeScript configurations (`zero any` overrides) across client and server codebases.
- **Asynchronous Non-Blocking I/O:** Consistent `async/await` patterns and structured JSON payloads for REST and WebSocket communication.
- **Configuration Management:** Environment secrets (database URIs, JWT keys, API credentials) isolated in `.env` files.
- **Performance & Reliability:** Designed for low-latency AST queries, smooth 60 FPS editor rendering, and zero-overwrite multi-client synchronization.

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

## Getting Started

1. Clone the repository:
   ```bash
   git clone https://github.com/Nikhil45ND/SyncDoc-.git
   cd SyncDoc-
   ```
2. Configure environment variables in `.env` (`.env.example` will be added alongside project scaffolding).
3. Install dependencies and start the client and server development servers once scaffolding is added.
