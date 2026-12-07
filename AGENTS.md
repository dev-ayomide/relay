# Relay

One repo, two services. npm workspaces; run everything from the root (`npm run dev`, `npm test`, `npm run typecheck`, `npm run lint`).

- `apps/web`: Next.js interface only, no server logic or secrets. `/api/*` is rewritten to the API. Read `apps/web/AGENTS.md` before writing Next.js code.
- `apps/api`: Express + TypeScript. Runs on Fly.io. Merging to `main` deploys it; `npm run deploy:api` does it by hand, only when asked.
- `packages/shared`: everything that crosses the network (Zod schemas, tool contract in `ui.ts`, error body). Must stay safe to import in a browser.

## API modules (`apps/api/src/modules/<name>/`)

`routes.ts` wiring and middleware · `controller.ts` reads validated input, calls the service, responds · `dto.ts` Zod schemas and types · `service.ts` rules · `repository.ts` every database query.

- Success bodies are the plain value; failures are `{ error: { code, message, retryable } }`.
- Errors: throw `AppError` and let it travel. Express 5 passes it to `errorHandler`, which logs it once; no pass-through `try/catch`. Use `optional()` for work a result can do without, `explain()` to give an unexpected failure a useful message.
- Checks that can refuse a request are middleware on the route (`src/middlewares`): guards, validators, `limitRuns`, then the controller.
- Outside calls go through `request`/`fetchOrThrow` (`src/integrations/request.ts`). Log with `logger`, never `console`; never log query strings, tokens or prompts.
- Comments only where the reason isn't obvious from the code.
- Third-party APIs live in `src/integrations`, models in `src/ai/models.ts`, environment in `src/config/env.ts`.
- `/health` must never touch the database: polling it would stop Neon scaling to zero.
