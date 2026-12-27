# collab-editor

[![CI](https://github.com/LalKhurshidkhan/collab-editor/actions/workflows/ci.yml/badge.svg)](https://github.com/LalKhurshidkhan/collab-editor/actions/workflows/ci.yml)

A real-time collaborative editor for plain text and code. Several people type in the same
document at once, see each other's cursors, and can keep typing when their connection drops.

![Ana and Ben type in the same Python file. Ben loses the connection and keeps typing. When Ben is back, both texts merge.](docs/demo.gif)

**What it does**

- Accounts: sign up, log in, log out.
- Rooms: one document each, shared with an invite link. People are owner, editor or viewer.
- Live editing with everybody's name and coloured cursor. Highlighting for JavaScript, Python
  and C++.
- Offline typing: changes merge when the connection comes back.
- Version history: saved automatically and by name, with preview and restore. A restore adds
  a version and never removes one.

**Built with** TypeScript, React, Vite and CodeMirror 6 in the browser; Node.js, Fastify and
PostgreSQL on the server; Yjs for merging. The WebSocket server is written from scratch on top
of the Yjs protocol packages. That covers rooms, permissions, saving and reconnecting.

## Run it

You need Docker.

```bash
cp .env.example .env
```

Open `.env` and change `POSTGRES_PASSWORD`. Then:

```bash
docker compose up --build
```

Open <http://localhost:3000>. To see it working, open the invite link in a private window and
sign up as a second person.

## How it works

```mermaid
flowchart LR
  subgraph browser [Browser]
    react[React pages]
    editor[CodeMirror editor]
    client[RoomClient<br/>own copy of the document]
    editor <--> client
  end

  subgraph server [Node.js server]
    api[HTTP API<br/>accounts, rooms, history]
    gate[RealtimeServer<br/>checks Origin, login, role]
    room[LiveRoom<br/>one per open document]
    saver[DocumentSaver]
    gate --> room --> saver
    api -- restore, role changes --> room
  end

  db[(PostgreSQL)]
  react -- HTTP --> api
  client <-- WebSocket --> gate
  api --> db
  saver --> db
```

What happens when Ana presses a key:

```mermaid
sequenceDiagram
  participant Ana
  participant Server
  participant Ben
  participant DB as PostgreSQL
  Ana->>Ana: change own copy at once
  Ana->>Server: the change, a few bytes
  Server->>Server: may Ana edit? is it too large?
  Server->>Ben: the change
  Ben->>Ben: merge into own copy
  Note over Server,DB: after 2 quiet seconds, or 10 seconds at most
  Server->>DB: save the document
```

**Merging.** Yjs is a CRDT: every character has a permanent id and remembers its neighbour, so
"insert after character X" means the same thing on every computer. Copies that have received
the same changes are equal, in whatever order the changes arrived. No server has to decide who
was first, and that is also why offline typing works.

**Reconnecting.** Both sides send a short summary of what they already have, and answer with
only what the other one is missing.

**Roles.** The browser hides buttons that you may not use, but that is only for comfort. All
edits enter the server through one function, `#receiveEdit` in
[`LiveRoom.ts`](server/src/realtime/LiveRoom.ts), and it refuses edits from a viewer.

### Where to start reading

| File                                                                             | What it does                                                  |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [`server/src/realtime/RealtimeServer.ts`](server/src/realtime/RealtimeServer.ts) | Accepts or refuses WebSocket connections                      |
| [`server/src/realtime/LiveRoom.ts`](server/src/realtime/LiveRoom.ts)             | One open document: checks, applies and passes on edits        |
| [`server/src/realtime/DocumentSaver.ts`](server/src/realtime/DocumentSaver.ts)   | Decides when to write to the database                         |
| [`server/src/versions/restoreVersion.ts`](server/src/versions/restoreVersion.ts) | Restores without losing anything                              |
| [`shared/src/realtime/RoomClient.ts`](shared/src/realtime/RoomClient.ts)         | The browser's side: connection, offline changes, reconnecting |
| [`server/test/offline.test.ts`](server/test/offline.test.ts)                     | Proves that offline edits merge and nothing is lost           |

`shared` is code for both sides, `server` and `web` are the two programs, `e2e` has the browser
tests and `loadtest` the load test.

## Security

- Passwords are hashed with Argon2id. The session is in an HttpOnly cookie, and the database
  only stores a hash of it.
- Every WebSocket connection is checked for its Origin, login and room access before it opens,
  and open connections are checked again every 20 seconds. Changing a role or removing a person
  takes effect on their open connection at once.
- The server refuses edits from viewers, even from a modified browser.
- Limits: 5 wrong passwords per account and 30 per network address in 15 minutes, 20 new
  accounts per address in an hour, 1 MiB per WebSocket message, 4 MiB per stored document.
- A database trigger refuses to change or delete a saved version.

For a real deployment, put a reverse proxy with HTTPS in front and set `COOKIE_SECURE=true`,
`ALLOWED_ORIGINS` and `TRUSTED_PROXY` in `.env`.

## Measured results

The load test opens real WebSocket connections and lets everybody type 5 keys per second
without a break, sending what a browser sends. The delay is the time from pressing a key until
the character is in another person's document.

Everybody in one document:

| People typing | Keys/s | Typical delay | 95% within | 99% within | Lost | Server CPU |
| ------------: | -----: | ------------: | ---------: | ---------: | ---: | ---------: |
|            10 |     50 |        0.9 ms |     1.4 ms |     1.8 ms |    0 |         4% |
|            50 |    250 |        0.3 ms |     0.9 ms |     1.3 ms |    0 |        15% |
|           100 |    500 |        0.3 ms |     1.6 ms |     2.4 ms |    0 |        44% |
|           150 |    750 |      480.2 ms |  1410.0 ms |  2056.9 ms |    0 |       101% |
|           200 |   1000 |     5475.7 ms | 10225.9 ms | 10867.3 ms |    0 |       101% |

Groups of 5 people, each group with its own document:

| People typing | Keys/s | Typical delay | 95% within | 99% within | Lost | Server CPU |
| ------------: | -----: | ------------: | ---------: | ---------: | ---: | ---------: |
|           100 |    500 |        0.2 ms |     0.5 ms |     0.6 ms |    0 |        11% |
|           500 |   2498 |        0.4 ms |     1.4 ms |     2.0 ms |    0 |        36% |
|          1000 |   4998 |        0.5 ms |     1.8 ms |     3.6 ms |    0 |        61% |
|          1500 |   7499 |        2.0 ms |     7.3 ms |     9.2 ms |    0 |        94% |
|          2000 |   9993 |      250.0 ms |   550.9 ms |   594.5 ms |    0 |       110% |

- **One document:** 100 people can type at once with a typical delay below 1 ms. The limit is
  near 150, where one CPU core is full. The work grows with the square of the people, because
  every key goes to everybody.
- **Many documents:** about 1,500 people in groups of 5, and the typical delay is still 2 ms.
- **Nothing was lost** in any run, even far beyond the limit. Changes only arrived later.

Measured on one virtual machine with 4 Intel Xeon cores and Node.js 26. Server, database and
simulated people shared that machine, so **these delays contain no internet time**. In real use,
add the time of the network, often 20 to 100 ms. The simulated people do not run a browser, so
drawing the text on the screen is not included either. In the second table, 10 of the rooms are
checked for delay and lost characters. Results close to the limit change
from run to run: with 150 people in one document, three runs gave typical delays of 18, 91 and
480 ms.

## Development

You need Node.js 26 and Docker (for the database only). Create `.env` as above, and use the
same password in `DATABASE_URL`.

```bash
npm install
```

```bash
docker compose up --detach db
```

```bash
npm run dev
```

Open <http://localhost:5173>. Changes to the code show up straight away.

### Running the tests

The tests use a real PostgreSQL. They create their own empty databases and delete them
afterwards, so your own data is never touched.

Unit and server tests:

```bash
npm test
```

Browser tests. The first command downloads the browser and is needed only once:

```bash
npx playwright install chromium
```

```bash
npm run test:e2e
```

Load test, about 2 minutes. Close other programs first, because they change the result:

```bash
npm run loadtest
```

GitHub Actions runs the linter, the type checks, all tests except the load test, and
`docker compose up` on every push.

## Known limits

- **One server process.** All people in a room must be connected to the same process. Running
  several would need a message channel between them, such as Redis, or a load balancer that
  sends each room to one server.
- **Offline typing lives in the open tab.** It survives a lost connection, but not closing the
  tab. Storing it in the browser's IndexedDB would fix that.
- **A crash can lose the last seconds on the server,** 10 at most. Browsers that are still open
  send the missing part again when they reconnect.
- **No email.** Addresses are not verified, and a forgotten password cannot be reset.
- **History is never deleted.** Every version stores the full text, up to 300,000 characters,
  so the database grows.
- **Limits per network address** also count together for people who share one, such as an office.
  They live in memory and start again when the server restarts.
