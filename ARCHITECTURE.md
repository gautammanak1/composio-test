# Architecture

## 1. Design overview

The validator uses Composio `proxyExecute` in two phases:

1. **Profile (optional)** — If a `GET` path matches `/profile`, it runs once before other no-placeholder endpoints so `selfEmail` exists for send/draft bodies.
2. **Phase A** — All endpoints with **no** path placeholders run in parallel (`Promise.all`). Bodies and query params come from each definition’s `parameters`.
3. **Phase B** — Endpoints with `{messageId}` / `{eventId}` run **sequentially** in definition order so e.g. `GET …/events/{eventId}` runs before `DELETE` on the same id (parallel Phase B was racing DELETE ahead of GET).

Each call is `testSingleEndpoint` with a shared `ResourcePool`. Successful responses update the pool from the **raw** API payload (before redaction in the report).

Reporting merges Phase A + Phase B results and **reorders** output to match the input `endpoints` array so the runner’s validation stays deterministic.

## 2. Dependency resolution

Path templates use `{param}` markers. Placeholders are filled from the pool; substituted segments are `encodeURIComponent`’d. The pool is updated inside `testSingleEndpoint` when a call returns **valid**, using the real JSON body:

| Token | Source |
|--------|--------|
| `messageId` | First `messages[].id` from list messages |
| `eventId` (GET) | Prefer `id` from create-event, else first `items[].id` from list events |
| `eventId` (DELETE) | Prefer create-event `id`, else list |

If a placeholder cannot be resolved, Phase B records **`error`** with a short reason instead of guessing an id.

This is **data-driven** from `parameters.path` and the pool, not from hardcoded Gmail/Calendar-only branching beyond the small, explicit `eventId` delete vs read preference.

## 3. Avoiding false negatives

- **Profile priming** — Ensures send/draft raw messages target the authenticated mailbox.
- **Minimal but valid bodies** — Gmail `raw` is base64url-encoded RFC 2822; Calendar `create` uses ISO `start`/`end` with `timeZone: "UTC"` and a bounded future window.
- **Sensible optional query** — e.g. `maxResults` for list calls, `timeMin`/`timeMax` for events, `format: "minimal"` for `getMessage` to keep payloads small and stable.
- **Retries (readme)** — On `400` for **GET**, retry with **required** query params only; on `400` for **POST/PUT/PATCH**, retry once after stripping **optional** body fields from the schema. Calendar create uses only required fields first (no optional-only noise).
- **Classification** — `2xx` → `valid`; `404`/`405` → `invalid_endpoint`; `403` → `insufficient_scopes`; nested `status`/`statusCode` on `data` also read when top-level `status` is missing; payload text may hint “not found” when `status` is absent.

## 4. Classification logic

| HTTP | Status |
|------|--------|
| 2xx | `valid` |
| 404, 405 | `invalid_endpoint` |
| 403 | `insufficient_scopes` |
| Other / missing status (SDK failure) | `error` |

## 5. Tradeoffs and future work

**Tradeoffs**

- Two phases imply a **ordering constraint** between dependency classes; fully arbitrary order with zero coordination would need a dependency graph and reactive scheduling (heavier in a 90-minute scope).
- **Pool extraction** uses a few well-known JSON shapes (`messages`, `items`). For unknown apps, this could be generalized with JSON Schema / response hints or a second LLM pass to pick ids.
- **`available_scopes`** is left empty when not inferable from the wire (permitted by the type contract).

**Improvements with more time**

- Generic JSON Schema / OpenAPI-style body synthesis for `POST`/`PATCH`.
- Automatic dependency graph: match path param names to collection endpoints by heuristic or documentation embeddings.
- Retry/backoff on `429` and structured logging of Composio errors.
- Stronger redaction for `response_body` using field-level rules.

## 6. Architecture pattern

**Pattern:** **Parallel workers + shared resource pool** (staged by dependency).

**Why not one LLM loop?** The assignment requires real HTTP execution via `proxyExecute`, deterministic classification, and predictable cost; a pure LLM loop is harder to make reliable across unknown APIs.

**Why not one serial agent?** Violates the “one agent per endpoint / concurrent” spirit; parallel phases maximize throughput while keeping dependency correctness.

**Cons:** Requires staging; **Pros:** Simple to reason about, easy to extend with better pool extractors, maps cleanly to the submission’s `TestReport` structure.
