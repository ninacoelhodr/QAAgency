# QAAgency

> An AI-powered multi-agent system that explores any website and generates a complete, ready-to-run test suite — E2E, API, accessibility, and performance tests.

You give it a URL. It figures out the rest.

---

## How It Works

1. **Explores** the site autonomously using Playwright (headless Chrome)
2. **Detects** the site type (e-commerce, SaaS, blog, etc.) and all its features
3. **Scrapes documentation** — if the site has a `/test_cases`, `/api_list`, or `/swagger` page, it reads and uses them
4. **Intercepts network requests** via CDP to discover real API endpoints
5. **Handles authentication** — detects login pages, prompts for credentials or accepts them inline
6. **Generates a complete test suite** with smoke tests, regression tests, and API tests
7. **Writes a ready-to-run project** with `package.json`, `playwright.config.ts`, and all spec files

---

## Installation

> **Prerequisite:** Node.js 18+

```bash
# Clone and install
git clone https://github.com/your-user/QAAgency.git
cd QAAgency
npm install
npm run build
npm link        # makes `qa-agency` available globally
```

---

## Quick Start

```bash
# First run — will prompt you to configure your LLM provider and API key
qa-agency test https://example.com

# Pass credentials inline (for protected sites)
qa-agency test https://app.example.com --username admin@company.com --password mypassword

# Also works as positional arguments (when username doesn't start with -)
qa-agency test https://app.example.com admin@company.com mypassword

# Preview the test plan without generating files
qa-agency test https://example.com --dry-run

# Include optional test types
qa-agency test https://example.com --include-a11y --include-perf

# Run browser in visible mode (useful for debugging)
qa-agency test https://example.com --headed

# Override the model for a single run
qa-agency test https://example.com --model gpt-5.5
```

---

## Generated Output

Tests are written to `./tests/` inside your current working directory:

```
./tests/
├── e2e/
│   ├── register-user.spec.ts           @smoke
│   ├── login-user.spec.ts              @smoke
│   ├── add-products-to-cart.spec.ts    @smoke
│   ├── place-order.spec.ts             @smoke
│   ├── login-invalid-email.spec.ts     @regression
│   ├── register-existing-email.spec.ts @regression
│   └── ...
├── api/
│   ├── get-all-products.api.spec.ts
│   ├── post-create-user.api.spec.ts
│   └── ...
├── a11y/
│   └── accessibility.spec.ts          (with --include-a11y)
├── perf/
│   └── performance.spec.ts            (with --include-perf)
├── playwright.config.ts
├── package.json
└── test-report.md
```

### Run the tests

```bash
cd your-project-folder

# Install test dependencies (auto-generated package.json)
npm install

# Run everything
npx playwright test

# Run only smoke tests (critical happy paths)
npx playwright test --grep @smoke

# Run only regression tests (edge cases + error paths)
npx playwright test --grep @regression

# Run only API tests
npx playwright test tests/api/

# Open HTML report
npx playwright show-report
```

---

## Configuration

### Set up your LLM provider

```bash
# Interactive setup (recommended for first use)
qa-agency config api-key

# Set a specific provider's key directly
qa-agency config api-key --openai sk-...
qa-agency config api-key --anthropic sk-ant-...
qa-agency config api-key --deepseek sk-...
qa-agency config api-key --google AIza...
```

### Choose a model

```bash
# Interactive model picker (arrow keys to select)
qa-agency config models

# Set a model directly
qa-agency config models gpt-5.5
qa-agency config models claude-sonnet-4-6
qa-agency config models gemini-2.0-flash
```

### Show current config

```bash
qa-agency config show
```

### Project-level config

```bash
cd my-project
qa-agency init     # creates .qa-agency.json in the current folder
```

The local config overrides global settings for that project. Add `.qa-agency.json` to `.gitignore`.

---

## Supported LLM Models

| Provider  | Model                     | Notes                          |
|-----------|---------------------------|--------------------------------|
| OpenAI    | `gpt-5.5`                 | Flagship — best reasoning      |
| OpenAI    | `gpt-5.4`                 | Affordable flagship            |
| OpenAI    | `gpt-5.4-mini` ⭐          | Best cost/value for agents     |
| Anthropic | `claude-opus-4-7`         | Most capable, 1M context       |
| Anthropic | `claude-sonnet-4-6` ⭐     | Best speed + intelligence      |
| Anthropic | `claude-haiku-4-5`        | Fastest                        |
| Google    | `gemini-2.5-pro`          | Strong multimodal reasoning    |
| Google    | `gemini-2.0-flash` ⭐      | Fast and affordable            |
| DeepSeek  | `deepseek-chat`           | Very affordable                |
| DeepSeek  | `deepseek-reasoner`       | Complex reasoning              |

⭐ = recommended

---

## Memory System

QAAgency uses a 3-layer memory architecture to avoid LLM context window exhaustion during long explorations:

| Layer | Scope | Storage |
|-------|-------|---------|
| **Working Memory** | Current page + last 5 actions (~2 000 tokens) | In-process |
| **Session Memory** | All pages, flows, API calls for the current run | JSON file (temp) |
| **Knowledge Base** | Validated selectors and site patterns — persisted across runs | `~/.qa-agency/memory/` |

Every 10 actions the system summarizes working memory into the session layer, extracting key learnings and confirmed selectors without ballooning the LLM context.

---

## Architecture

```
src/
├── cli/
│   ├── commands/
│   │   ├── test.ts          # qa-agency test
│   │   ├── config.ts        # qa-agency config
│   │   └── init.ts          # qa-agency init
│   └── prompts.ts           # Interactive prompts (inquirer)
├── agents/
│   ├── orchestrator.ts      # Coordinates the full pipeline
│   ├── explorer.ts          # Navigates site, scrapes docs pages
│   ├── auth.ts              # Detects login, handles credentials
│   ├── planner.ts           # Generates test plan from context
│   └── base-agent.ts        # Shared utilities for all agents
├── memory/
│   ├── working.ts           # Short-term memory
│   ├── session.ts           # Medium-term memory (current run)
│   ├── knowledge.ts         # Long-term persistent knowledge
│   ├── summarizer.ts        # LLM-based progressive summarization
│   └── manager.ts           # Orchestrates all memory layers
├── browser/
│   ├── controller.ts        # Playwright wrapper
│   ├── snapshot.ts          # ARIA-first page snapshots
│   └── network.ts           # CDP network interceptor
├── llm/
│   ├── provider.ts          # Unified LLM interface (Vercel AI SDK)
│   └── models.ts            # Model catalog
├── generators/
│   ├── playwright.ts        # E2E test generator
│   ├── api-test.ts          # API test generator
│   ├── a11y-test.ts         # Accessibility test generator
│   └── perf-test.ts         # Performance test generator
└── types/
    ├── config.ts
    ├── site-context.ts
    └── test-plan.ts
```

---

## Example: automationexercise.com

```bash
qa-agency test https://automationexercise.com
```

The explorer detects `/test_cases` and `/api_list` pages on that site, extracts all **26 documented test cases** and **14 API endpoints**, and generates a test file for each one automatically.

---

## Troubleshooting

**`Error: browserType.launch: Executable doesn't exist`**
Playwright browsers are installed automatically on first run. If it fails, run manually:
```bash
npx playwright install chromium --with-deps
```

**`No API key found`**
Run `qa-agency config api-key` to set one interactively.

**`Error: No object generated`**
This usually means the selected model doesn't support structured output well (common with DeepSeek). Switch to OpenAI or Anthropic:
```bash
qa-agency config models gpt-5.4-mini
```

**Tests are too generic**
The site may not have a documentation page. Try `--headed` to watch what the explorer discovers, or visit the site manually and check if it has `/test_cases`, `/api_list`, `/swagger`, or `/docs` pages.

---

## License

MIT
