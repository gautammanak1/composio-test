# Commands 

Run everything from the project root: `cd /path/to/endpoint-tester`

## 0. One-time: Bun

```bash
curl -fsSL https://bun.sh/install | bash
```

Ensure `bun` is on your `PATH` (or use `~/.bun/bin/bun`).

---

## 1. Install dependencies

```bash
bun install
```

---

## 2. Composio API key

Get a key from [platform.composio.dev](https://platform.composio.dev).

Either export for the session:

```bash
export COMPOSIO_API_KEY="your_key_here"
```

Or create a `.env` file in the project root (Bun loads it automatically):

```bash
# .env
COMPOSIO_API_KEY=your_key_here
```

---

## 3. Auth configs (Gmail + Google Calendar toolkits)

```bash
bash scaffold.sh
```

This creates Composio auth configs and writes `GMAIL_AUTH_CONFIG_ID` / `GOOGLECALENDAR_AUTH_CONFIG_ID` into `.env` (with your `COMPOSIO_API_KEY`).

---

## 4. Connect Google accounts (OAuth)

```bash
bun src/connect.ts
```

Open the printed URLs in the browser, complete OAuth. This appends `GMAIL_CONNECTED_ACCOUNT_ID` and `GOOGLECALENDAR_CONNECTED_ACCOUNT_ID` to `.env`.

---

## 5. Full setup (optional: steps 1–4 + sanity check)

Does `bun install`, `scaffold.sh`, `connect.ts`, and a quick `proxyExecute` sanity check:

```bash
COMPOSIO_API_KEY="your_key" sh setup.sh
```

(Re-run `bun src/connect.ts` later if tokens expire.)

---

## 6. Run the agent (main “test”)

```bash
bun src/run.ts
```

- Runs `runAgent()` against all endpoints in `src/endpoints.json`
- Validates the report shape
- Writes **`report.json`** and **`report-by-app.json`**
- Prints a short summary in the terminal

Exit code **0** means the runner finished; check the printed `X/Y` line for all-pass.

---

## 7. Verify output (manual checks)

```bash
# Files exist
test -f report.json && test -f report-by-app.json && echo OK

# Pretty-print summary counts (needs jq)
jq '.summary' report.json
```

There is **no** separate `bun test` / unit-test suite in this repo; **`bun src/run.ts`** is the integration check.

---

## 8. Submit (assignment)

After `ARCHITECTURE.md` and Loom are ready:

```bash
sh upload.sh your@email.com https://www.loom.com/share/your-video
```

---

## Quick copy-paste (already have `.env`)

```bash
cd endpoint-tester
bun install
bun src/connect.ts    # if not yet connected or token issue
bun src/run.ts
```
