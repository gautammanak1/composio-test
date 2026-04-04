# Composio Endpoint Tester

> Automated testing agent for Composio API endpoints — validates Gmail and Google Calendar integrations by executing real API calls and classifying endpoint health.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?style=for-the-badge&logo=bun&logoColor=white)
![Composio](https://img.shields.io/badge/Composio-5A67D8?style=for-the-badge&logoColor=white)

## Features

- **Endpoint Classification** — categorizes each endpoint as `valid`, `invalid_endpoint`, `insufficient_scopes`, or `error`
- **Multi-Phase Execution** — runs path-less endpoints in parallel, then path-dependent endpoints sequentially to respect resource ordering
- **Profile-First Strategy** — prioritizes `/profile` GET requests to populate shared resource pools before other tests
- **Rich Reporting** — generates detailed JSON reports (`report.json`, `report-by-app.json`) with per-endpoint HTTP status codes, response summaries, and scope analysis
- **Validation** — verifies report completeness and summary count consistency before finalizing
- **OAuth Account Linking** — interactive setup flow to connect Gmail and Google Calendar via Composio auth configs

## Tech Stack

| Layer       | Technology                |
|-------------|---------------------------|
| Runtime     | [Bun](https://bun.sh)     |
| Language    | TypeScript 5              |
| SDK         | `@composio/core` (latest) |
| CLI Output  | Chalk                     |

## Prerequisites

- [Bun](https://bun.sh) installed (`curl -fsSL https://bun.sh/install | bash`)
- A [Composio](https://composio.dev) API key
- Gmail and Google Calendar auth config IDs (created via `scaffold.sh`)

## Setup

```bash
# Clone the repository
git clone https://github.com/gautammanak1/composio-test.git
cd composio-test

# Install dependencies
bun install

# Scaffold auth configs (creates .env with auth config IDs)
COMPOSIO_API_KEY=<your-key> sh scaffold.sh

# Connect OAuth accounts (opens browser for Google OAuth)
bun run src/connect.ts
```

## Usage

```bash
# Run the endpoint tester agent
bun run src/run.ts
```

The agent will:

1. Load endpoint definitions from `src/endpoints.json`
2. Execute each endpoint against connected accounts
3. Classify results and generate reports
4. Output a rich terminal summary and write `report.json` / `report-by-app.json`

## Project Structure

```
├── src/
│   ├── agent.ts          # Core test orchestration logic
│   ├── connect.ts        # OAuth account linking flow
│   ├── run.ts            # CLI entry point and report validation
│   ├── types.ts          # TypeScript type definitions
│   ├── utils.ts          # Endpoint testing and reporting utilities
│   ├── endpoints.json    # Endpoint definitions to test
│   ├── gmail.ts          # Gmail-specific helpers
│   ├── calendar.ts       # Calendar-specific helpers
│   └── proxy-execute.ts  # Proxy execution layer
├── scaffold.sh           # Auth config bootstrapping script
├── setup.sh              # Environment setup script
├── package.json
└── tsconfig.json
```

## License

This project is provided as-is for testing and evaluation purposes.
