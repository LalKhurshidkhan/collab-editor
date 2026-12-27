# collab-editor

A real-time collaborative editor for plain text and code. Several people can type in the
same document at once and see each other's changes and cursors live.

> Work in progress. This README grows with the project.

## Run it

You need Docker.

```bash
cp .env.example .env
```

Open `.env` and choose your own database password, then:

```bash
docker compose up --build
```

Open <http://localhost:3000>.

## Develop

You need Node.js 26 and Docker (for the database only).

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

## Running the tests

The server tests use a real PostgreSQL. Each test file creates its own empty database and
deletes it afterwards, so your own data is never touched.

```bash
docker compose up --detach db
```

```bash
npm test
```
