# Tree GPT Local

A local-first GPT-like web app for tree-structured conversations.

The core idea is not a linear chat history. Each complete user/assistant turn is saved as a node in a conversation tree. You can continue from any historical node, create branches, expand a selected root-to-leaf path as a normal chat, and use that path as the active memory for the next model call.

## Features

- Conversation tree directory
- Per-tree workspace
- React Flow visual tree view
- Node detail panel
- Linear path chat view
- Continue from any node and create branches
- Path Summary as active memory
- Manual Daily Summary generation
- Append-only Daily Summary records
- Tree-level and global system prompts
- API key input from the directory page
- SQLite local persistence
- JSON export
- Mock mode when no OpenAI API key is configured

## Tech Stack

- Next.js
- TypeScript
- React
- React Flow
- Prisma
- SQLite

## Getting Started

Install dependencies:

```bash
pnpm install
```

Create the local database:

```bash
pnpm prisma:generate
pnpm prisma:push
```

Create `.env` from the example:

```bash
cp .env.example .env
```

Run the app:

```bash
pnpm dev
```

Open:

```text
http://127.0.0.1:3000
```

## OpenAI API Key

You can paste your API key in **Global Settings** on the directory page.

You can also set it in `.env`:

```text
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-4.1-mini
```

If no key is configured, the app runs in mock mode so the tree workflow can still be tested.

## Database

The default SQLite database is:

```text
prisma/dev.db
```

The database file is ignored by Git so each user keeps their own local data.

## Portable Windows Build

This repository contains the source code. A portable Windows ZIP can be built separately and published as a GitHub Release if needed.

## License

MIT
