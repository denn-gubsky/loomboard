# CLAUDE.md — loomboard project guide

This file is loaded by Claude Code on every session in this repo. Read it cold; act from it without re-discovery.

## Project context

**loomboard** is the user-facing application for the **loomcycle** (`../loomcycle` — runtime; `../loomcycle-internal` — internal docs/RFCs) high-load agentic runtime. Its job is to let people do intensive work *with* agents and agentic teams: chat with agents, manage workflows (Agent, AgentDef, Team, TeamDef), create and edit project documents (Path, Document), and visualize agentic processes on Kanban-like boards and other surfaces (team diagrams, architecture/connection graphs).

loomboard is a **React + Vite + TypeScript single-page app**. It is a *thin client*: it talks to a running loomcycle over its HTTP+SSE `/v1/*` wire, using the published **`@loomcycle/client`** SDK. There is **no loomboard backend** — loomcycle owns auth, persistence, and the agent loop. Conversations are loomcycle **sessions** (interactive runs); chat history is reloaded from loomcycle, not stored locally beyond a small `localStorage` index.

The surfaces built so far: a **rich chat interface** (Open WebUI-like), a **TeamDef canvas** (author, check, run and watch an agent team, as a graph or as JSON), and the app's Documents, Memory, Boards and Library views.

### What is in this repo

It is an npm **workspace** that holds the app and the packages published from it:

| Path | What | Published as |
|---|---|---|
| `src/chat/` | The chat component: self-contained, no app imports | `@loomboard/chat` (the repo root's `package.json`) |
| `src/` outside `chat/` | The app: `App.tsx`, `components/`, `hooks/`, `lib/`, `state/` | not published |
| `packages/workflow/` | The TeamDef canvas: presentational, plus one injected `WorkflowDataLayer` | `@loomboard/workflow` |
| `packages/board/` | The Kanban board: presentational, columns and cards with drag rules supplied by the host | `@loomboard/board` |
| `cli/` | Serves the built app | `@loomboard/app` |
| `extension/` | The Chrome extension | released as a zip |
| `src-tauri/` | The desktop app (Tauri v2) | released as installers |

The app consumes `@loomboard/workflow` and `@loomboard/board` from source through Vite aliases, so a change in `packages/workflow/` or `packages/board/` shows up in `npm run dev` without a build.

## Development workflow

This is the chain for every non-trivial change. The discipline is what keeps the code small and reviewable.

1. **Architect** — read code first. Understand the component layout, the existing patterns, the data flow for the area you're touching. If you can't name the seam where your change goes, you're not ready to plan.
2. **Plan** — for anything beyond a one-line fix, write a plan: critical files, the change, a verification step. Validate scope with the user when the change touches the wire contract (which loomcycle endpoints/SSE events we consume), auth handling, or how conversations persist.
3. **Feature branch** — `feature-<short-description>` off `main`. Never commit to `main` directly.
4. **Code** — small focused commits. Each commit reviewable in isolation. No "and also fixed this" omnibus commits.
5. **Tests** — `vitest` unit tests for new logic; a regression test for each fix. A regression test *fails on the unfixed code* — verify by reverting the fix and seeing it go red before you commit. Pure modules (the event reducer, metrics math) are the highest-value test targets; keep logic in pure functions so it stays testable without a DOM.
6. **Self-review** — read your own diff cold. Look for accidentally-committed secrets, dead code, stray `console.log`, TODOs without a follow-up.
7. **Typecheck + tests** — the repo is an npm **workspace**, so the root scripts are not the whole story. Run what CI runs:

   ```
   npm run typecheck                          # app
   npm run test
   npm run build:lib && npm run build:standalone
   npm -w @loomboard/workflow run typecheck   # the package — SEPARATE tsconfig
   npm -w @loomboard/workflow run test
   npm -w @loomboard/workflow run build:lib
   npm -w @loomboard/board run typecheck      # same for the board
   npm -w @loomboard/board run test
   npm -w @loomboard/board run build:lib
   ```

   A package's typecheck compiles its **test files** and the root one does not, so a type error in `packages/*/src/**/*.test.tsx` passes locally at the root and fails in CI. Must pass clean. Don't commit "with one known failure."
8. **Manual test** — `npm run dev`, point the connection settings at a local loomcycle (`../loomcycle`, default `http://127.0.0.1:8787`), and exercise the affected surface in the browser. For a production check, `npm run build` (runs `tsc --noEmit && vite build`) then `npm run preview`. Plain `tsc --noEmit` is only a typecheck — it produces no deployable bundle.
9. **PR** — one branch, one PR. Title says what the change does in one line. Body explains *why* (the user-visible problem), *what* (the technical change), and *what was tested* (test names + manual steps).
10. **Human review** — wait for the user. Do not self-merge. Address comments in additional commits on the same branch (don't force-push unless asked).
11. **Merge** — squash to `main` after approval, PR title as subject, PR body as body.
12. **CI** — keep CI green: typecheck, tests, and build must pass on every PR.

Skip the chain only for trivial fixes (typos, stale comments, obviously-correct one-liners). When in doubt, follow it.

## Karpathy guidelines (coding discipline)

From `andrej-karpathy-skills:karpathy-guidelines`. The gist:

- **Surgical changes.** Modify the minimum surface needed. Don't rewrite adjacent code "while you're there." Don't refactor and change behavior in the same commit. Smaller diff, easier review.
- **Surface assumptions.** Write down non-obvious choices in a comment or the PR body (e.g. "assumes the parked run is still live; falls back to getTranscript otherwise").
- **Verifiable success criteria.** Before coding, write how you'll know it works — a vitest case, a manual curl/browser step, an observable behavior. "It compiles" is not a criterion.
- **Avoid overcomplication.** Prefer the boring solution. A small stdlib/React-built-in beats a dependency. No speculative abstractions; no global-state library until a real need appears (React context + `useReducer` first).
- **Don't trust your first draft.** Re-read each function as if someone else wrote it. Most bugs are obvious on the second read.

## Security rules — non-negotiable

These apply to every interaction with this repo. Violations are bugs even without a visible failure.

1. **Never share secrets.** The loomcycle bearer token, API keys, OAuth tokens — never paste them into responses, tool output, logs, or commits. Reference by env-var name only (e.g. `LOOMCYCLE_AUTH_TOKEN`), never the value.
2. **Never open or edit `.env.local` / `.env*.local`.** These hold the bearer token and are git-ignored. Reading them surfaces secrets into context; editing them can clobber the user's config. **Exception:** the user explicitly asks you to edit a specific line. Otherwise, when asked to "set X", suggest the line to add manually (e.g. "add `VITE_FOO=bar` to `.env.local`").
3. **Ignore secrets you happen to see.** If a token appears in a log, stack trace, or diff — do not echo it, commit it, or reference its value. Reference by name only.
4. **Treat these name patterns as secrets:** anything matching `*_KEY`, `*_TOKEN`, `*_SECRET`, `*_AUTH`, `*_PASSWORD`, `*_CREDENTIAL`. The loomcycle bearer (`LOOMCYCLE_AUTH_TOKEN`) authorizes all `/v1/*` calls — never log or echo its value. In the browser the token lives in `localStorage`; never serialize it into a screenshot, error report, or telemetry payload.
5. **Targeted `git add`, never `git add .` / `-A`** when uncertain what's staged. `.env*`, `*.pem` can sweep in. Use explicit paths and check `git status --short` before commit.
6. **The token is the user's, scoped by loomcycle.** loomboard does not implement its own authz — it forwards the bearer and respects loomcycle's `whoami`/principal. Don't fabricate tenant/subject; don't widen scope client-side. loomcycle's principal is authoritative.
7. **Don't weaken input trust boundaries.** Agent/model output rendered as Markdown must stay sandboxed: no raw HTML injection that executes (`rehype-raw` with untrusted content is out unless deliberately sanitized), links open safely. Treat all agent/tool output as untrusted content to render, never as code to run.

## Code conventions

- **TypeScript:** `strict` on. No `any` that hides a real type — prefer `unknown` + narrowing. Type from the SDK (`@loomcycle/client`) rather than re-declaring wire shapes.
- **React:** function components + hooks. Keep side-effecting orchestration in hooks (`useChat`) and rendering logic in components; keep wire-event folding in **pure functions** (`lib/eventReducer.ts`, `lib/metrics.ts`) so it's unit-testable.
- **State:** React context + `useReducer` + hooks. No Redux/Zustand/etc. unless a concrete need is demonstrated.
- **Files:** the same layout in each of the four source trees (`src/` for the app, `src/chat/` for the chat package, `packages/workflow/src/` for the canvas, `packages/board/src/` for the board): components as `*.tsx` (PascalCase), hooks as `useX.ts`, pure libs in `lib/*.ts`. The app keeps its components in `src/components/` and its persisted state in `src/state/`. A package never imports from the app.
- **Test naming:** `describe("eventReducer")` / `it("accumulates streamed text into one assistant message")` — the behavior describes the postcondition asserted, not the input.
- **Formatting:** keep it consistent (2-space indent, double quotes, semicolons — match existing files). If a formatter/linter is added later, run it before commit.
- **Comments explain WHY, not WHAT.** The constraint, the surprising-but-correct invariant, the wire quirk (e.g. "compactRun 409s mid-turn, so the button is gated on awaiting_input"). Don't narrate the next line.
- **No dead shims.** Delete unused code; don't keep stubs or "deprecated, ignored" branches.

## Releases

Four npm packages are published from this repo by `.github/workflows/publish.yml`. Each is published at the version in its own `package.json`, and skipped when that version is already on npm.

| Package | Version lives in | Tag that publishes it |
|---|---|---|
| `@loomboard/chat` | `package.json` | `v<version>` |
| `@loomboard/app` | `cli/package.json` | `v<version>` |
| `@loomboard/workflow` | `packages/workflow/package.json` | `workflow-v<version>` |
| `@loomboard/board` | `packages/board/package.json` | `board-v<version>` |

- **A `v*` tag does more than publish:** it also runs `release.yml`, which builds the desktop installers and the extension zip and cuts a GitHub release. A `workflow-v*` or `board-v*` tag publishes that one package (the canvas or the board) and nothing else.
- **To release a package:** bump its version in a PR, merge, then push the matching tag on `main`. The workflow fails if the tag does not match the package's version.
- **Publishing cannot be taken back.** Never push a release tag or run the Publish workflow without the user asking for that release.

## Cross-repo notes

- **`@loomcycle/client`** is the wire contract. It's published from the loomcycle monorepo (`../loomcycle/adapters/ts`, npm `@loomcycle/client`). Depend on a **pinned version**; bump deliberately. If a feature needs a newer client method, land/publish it in loomcycle first, then bump here.
- **Wire changes** (new `/v1/*` shapes, new SSE event types) originate in loomcycle. loomboard consumes them; it never assumes a shape the published client doesn't expose. When unsure what an endpoint/event looks like, read `../loomcycle/adapters/ts/src/{client.ts,types.ts}` and `../loomcycle/internal/api/http/`.
- **RFCs** live in the loomcycle **document store** (user scope), read and written with the loomcycle MCP `document` tool: RFCs under `/loomcycle/rfcs/<slug>`, loomboard plans and requests to the loomcycle team under `/loomboard/plans/<slug>`. Keep design decisions reflected there, and update an RFC to what was built. The older RFCs in `../loomcycle-internal/doc-internal/rfcs/` (RFC AC, `developer-workflow-board.md`, among them) are the earlier record.
- **Requests to loomcycle** go in `/loomboard/plans/loomcycle-gaps-team-runs` as numbered gaps (`G<n>`), each with evidence at a release tag, what breaks, the ask and acceptance checks. Verify a fix on the deployed runtime and report back in the same document.

## When in doubt

- Look at recent commits on `main` (`git log --oneline -20`) for the style of recent changes.
- To learn an endpoint or SSE event, read the SDK source in `../loomcycle/adapters/ts/src/` — it's the source of truth for the wire.
- Ask the user. A 30-second clarification beats an hour of speculative work.
