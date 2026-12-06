# AGENTS.md

## Overview

SeekFeed Docker is a Bun + Hono.js + SQLite RSS monitoring and Telegram push notification system for the NodeSeek community forum. Single fullstack application (not a monorepo).

## Runtime

- **Bun** is the required runtime (not Node.js). All scripts use `bun run`.
- Bun must be installed separately: `curl -fsSL https://bun.sh/install | bash`
- Ensure `~/.bun/bin` is on PATH after installation.

## Build/Lint/Test Commands

| Command | Purpose |
|---------|---------|
| `bun install --frozen-lockfile` | Install dependencies strictly from `bun.lock` (use Bun, not npm) |
| `bun run dev` | Start dev server with hot reload on port 3010 |
| `bun run build` | Build standalone production bundle to `dist/` |
| `bun run scripts/verify-bundle.ts` | Verify offline standalone bundle without `node_modules` |
| `bun run start` | Run production build |
| `bun run db:migrate` | Run database migrations (idempotent) |
| `bun run db:reset` | Reset database (destructive) |
| `bun test` | Run all tests |
| `bun test src/utils/basic.test.ts` | Run single test file |

## Code Style Guidelines

### Imports
- Use ES modules (`"type": "module"` in package.json)
- Import order: 1) External deps, 2) Internal modules, 3) Types
- Use `import type { Foo } from '...'` for type-only imports
- Example: `import { Hono } from 'hono';` then `import { DatabaseService } from '../services/database';`

### Formatting
- No linter configured - rely on Bun/TypeScript toolchain
- Use 4 spaces for indentation
- Semicolons required
- Trailing commas in multi-line objects/arrays

### Types & Naming
- Use PascalCase for: interfaces, types, classes, enums
- Use camelCase for: variables, functions, methods, properties
- Use UPPER_SNAKE_CASE for: constants, environment variables
- Prefix interfaces with nothing (e.g., `Post`, `BaseConfig`)
- Suffix types with nothing (e.g., `ApiResponse<T>`)

### Error Handling
- Use try/catch with specific error messages
- Always log errors with `logger.error('context:', error)`
- Return structured error responses via `createErrorResponse(message)`
- Use Zod for input validation with `createValidationMiddleware(schema)`

### API Patterns
- Use Hono router with typed context variables
- Middleware pattern for auth: `sessionMiddleware`
- Response helpers: `createSuccessResponse(data, message?)`, `createErrorResponse(message)`
- HTTP status codes: 200 success, 201 created, 400 bad request, 401 unauthorized, 404 not found, 500 server error

### Database & Backend Performance
- SQLite via `bun:sqlite` with tuned PRAGMAs (`journal_mode=WAL`, `synchronous=NORMAL`, `temp_store=MEMORY`, `mmap_size=268435456`, `cache_size=-64000`, `busy_timeout=5000`, `foreign_keys=ON`) and covering/expression indexes in `021_performance_indexes.sql`
- Use `DatabaseService` with bounded query caching (60s TTL), transactions for batch writes, and `clearCacheByPattern()` after mutations
- Auth uses native `Bun.password` (bcrypt) and 120s in-memory session `last_accessed_at` write-throttling (`SessionService.clearTouchCache` on invalidation)
- Scheduled RSS polling uses bounded `ETag` / `Last-Modified` conditional requests (HTTP `304` zero-parse skip); manual updates bypass conditional headers
- `MatcherService` caches pre-compiled subscription rules; `AnalyticsService` / `KeywordAnalyticsService` use single-pass `.iterate()` streaming over `julianday(pub_date)` indexes

### UI Architecture & Visual System
- Restored `705f5d9` native Hono server-rendered JSX (`src/components/`) + vanilla JS/CSS/SVG (`public/`), zero client-side framework
- Apple Minimalist HIG surfaces (`#f5f5f7` / `#ffffff` light, `#161618` / `#1c1c1e` dark) with Indigo-Blurple accent (`#635bff` light, `#7a73ff` dark), frosted 10px rounded dropdowns (`controls.js`), and `.is-spinning` refresh animation

### Git Commit Convention
- Use **Chinese Conventional Commits**: `<type>(<scope>): <中文摘要>` (e.g. `feat(ui): ...`, `fix(rss): ...`, `perf(backend): ...`, `style(ui): ...`, `docs: ...`)
- Group commits logically by concern, run `bun install --frozen-lockfile`, `bun test`, `bun run build`, and `bun run scripts/verify-bundle.ts` before pushing, and never force-push `main`

### Logging
- Use `logger` utility with category methods:
  - `logger.info()`, `logger.warn()`, `logger.error()`, `logger.debug()`
  - `logger.rss()`, `logger.telegram()`, `logger.db()`, `logger.match()`
  - `logger.server()`, `logger.scheduler()`
- Set `LOG_LEVEL=debug` for verbose output

### Testing
- Use `bun:test` (Bun's built-in test runner)
- Import: `import { describe, it, expect } from 'bun:test'`
- Place tests alongside source files: `*.test.ts`

## Project Structure

```
src/
├── config/          # Configuration (env, database, server)
├── database/        # Migration scripts
├── routes/          # Hono API routes
├── services/        # Business logic (database, rss, telegram, auth, etc.)
├── components/      # Hono server-rendered JSX components
├── types/           # TypeScript type definitions
└── utils/           # Utilities (logger, validation, helpers)
```

## Key Files

- `src/seekfeed.ts` - Entry point, starts HTTP server and scheduler
- `src/index.ts` - App initialization
- `src/types/index.ts` - All TypeScript interfaces
- `src/utils/logger.ts` - Structured logging utility
- `src/utils/validation.ts` - Zod schemas and validation middleware
- `src/utils/helpers.ts` - Response helpers

## Environment Variables

Key variables in `.env`:
- `PORT=3010` - Server port
- `HOST=0.0.0.0` - Bind address
- `DATABASE_PATH=./data/seekfeed.db` - SQLite location
- `RSS_URL=https://rss.nodeseek.com/` - RSS source
- `TELEGRAM_BOT_TOKEN` - Optional bot token
- `LOG_LEVEL=info` - Logging verbosity

## Development Workflow

1. `bun install` - Install deps
2. `bun run db:migrate` - Setup database (idempotent)
3. `bun run dev` - Start dev server
4. Create admin account via UI or `POST /auth/register`
5. Access app at http://localhost:3010

## Caveats

- Keep the entire frontend and backend lightweight: native server-rendered Hono pages, vanilla JavaScript/SVG, bounded SQLite queries/caches, and visibility-aware polling. Do not add a heavyweight client framework, a background browser, overlapping jobs, or unbounded caches for routine features.
- Hot ranking is retired from main and archived on `codex/archive-hot-ranking`. Do not re-enable collectors, browser services or HOT_* settings without an explicit request. Migration 018 intentionally purges hot data and collected identities while preserving RSS/account/subscription/delivery records. Migration 019 removes the unused identity table and its frontend/backend consumers. Only tiny retired-URL/callback responses and migration compatibility remain. Legacy migration SQL is retained for upgrade compatibility; never replay it by deleting migration history.

- Production images contain standalone bundles, static assets and migration SQL only. Keep dependencies and source tooling in the builder; run `bun run scripts/verify-bundle.ts` after building to verify operation without node_modules.
- Always use `bun install` (not npm) - bun.lock is authoritative
- Database is SQLite at `./data/seekfeed.db`
- Restart dev server after `bun install` (hot reload doesn't catch new deps)
- RSS uses a non-overlapping scheduler; interval is read from database configuration
- Telegram Bot Token is optional for basic dev usage
- No ESLint/Biome - Bun build validates transpilation, not full TypeScript types
