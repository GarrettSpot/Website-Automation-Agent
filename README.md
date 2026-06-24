# 🤖 AI Website Automation Agent

Give it a **URL** and a **plain-English task**. It opens a real Chromium browser and the
LLM itself decides which browser actions to call — reading the page, detecting and
filling form fields, clicking buttons, logging in, navigating — looping until the task
is done.

The key idea: **there is no hand-written planner/executor loop.** Each browser action is
exposed as a typed tool, and the [OpenAI Agents SDK](https://github.com/openai/openai-agents-js)
runs the decide → act → observe loop:

```
run(agent, task, { context })
  → model picks a tool → SDK executes it → result back to model → … → final summary
```

## Tech stack

| Piece | Choice |
|---|---|
| Runtime | Node.js 18+, ES Modules |
| Agent loop | `@openai/agents` (OpenAI Agents SDK) |
| Browser | `playwright` (Chromium) |
| LLM | **Groq** (free tier) via its OpenAI-compatible endpoint — no OpenAI account needed |
| Default model | `meta-llama/llama-4-scout-17b-16e-instruct` |
| Schemas | `zod` |
| Config | `dotenv` |

## Quick start

```bash
# 1. Install deps (postinstall also downloads Chromium)
npm install

# 2. Add your Groq key
cp .env.example .env       # then edit GROQ_API_KEY

# 3. Run it
node index.js https://www.saucedemo.com --username standard_user --password secret_sauce
```

Get a free Groq key at <https://console.groq.com/keys>.

### .env

```env
GROQ_API_KEY=your_groq_api_key_here
# GROQ_MODEL=meta-llama/llama-4-scout-17b-16e-instruct   # optional override
# HEADLESS=false                                          # optional
```

## Usage

```
node index.js <url> [--task "..."] [--username X] [--password Y] [--headless] [-h]
```

- Bare domains get `https://` prepended automatically.
- Credentials can be embedded in the task (e.g. *"log in as X with password Y"*);
  explicit `--username` / `--password` flags override them.
- Run with **no arguments** to drop into an interactive prompt (URL + task + optional credentials).
- If no task is given: with credentials → it logs in; otherwise → it fills the page's form
  with realistic data and submits.

Each run writes numbered screenshots to `screenshots/` (`00-…`, `01-…`) so it can be replayed.

## Examples

```bash
# Fill a form from a description
node index.js https://demoqa.com/text-box \
  --task "Fill the form as Adam Carter, an automation engineer from Bangalore"

# Log in with explicit credentials
node index.js https://www.saucedemo.com \
  --username standard_user --password secret_sauce

# Credentials in the task + a follow-up action
node index.js https://www.saucedemo.com \
  --task "log in as standard_user with password secret_sauce and add a backpack to the cart"

# Local test page bundled with this repo (Name + Description form)
node index.js "file://$(pwd)/test-page/index.html" --task "Fill the form as Adam"
```

## Project layout

```
index.js              entry point — open browser, build context, run(agent, task, { context })
src/
├── cli.js            arg parsing, credential extraction, interactive prompt
├── browser.js        BrowserManager — Chromium lifecycle + the live page
├── context.js        AgentContext — { page, credentials, screenshot() } passed to every tool
├── agent.js          createAgent — instructions + model + tools
├── agent-tools.js    each browser action as a typed SDK tool (zod schemas)
├── model.js          point the SDK at Groq's endpoint
├── tools.js          low-level Playwright primitives
├── detector.js       scan the DOM for fillable fields
└── logger.js         tiny tagged/colored console logger
screenshots/          created at runtime
```

## The tools the agent gets

| Tool | What it does |
|---|---|
| `read_page` | Return the page's visible text (truncated to keep context small) |
| `navigate(url)` | Go to any URL |
| `detect_fields` | Scan the DOM for fields: id, unique CSS selector, type, name, placeholder, label, (selects) options. Skips hidden/submit/zero-size elements |
| `fill_field(selector, value)` | Fill one field (auto-detects `<select>`, clears first), then reads the field back and reports which field (by label/name) was actually written and its new value. Masks password-ish values in logs |
| `get_credentials` | Return the user-supplied credentials (never invents real ones) |
| `click_button(text)` | Click the first visible button/link/submit whose text contains `text` |
| `list_clickables` | List visible buttons and links |
| `scroll_page(pixels)` | Scroll the page vertically |
| `take_screenshot(name)` | Save a numbered screenshot |

## Reliability notes

- **Verified writes.** `fill_field` doesn't just fill — it reads the field back and tells the
  model the `label`/`name`/`value` it actually wrote. On a page with several forms (where
  `detect_fields` may return many similar fields), this lets the agent notice it targeted the
  wrong field and correct itself within its turn budget, instead of silently piling two values
  into one box.
- **Errors are recoverable.** Every tool catches its own failures and returns a `⚠️ … failed`
  string rather than throwing, so the model can try a different selector or re-read the page.
- **Dense pages.** `detect_fields` returns *every* field on the page. On busy pages the 17B
  default model can still mis-target; a larger Groq model (e.g. `llama-3.3-70b-versatile` via
  `GROQ_MODEL`) follows instructions more reliably there.

## Why these choices (open-model gotchas)

Groq serves capable open models for free, but they need a few accommodations — all handled
in [`src/model.js`](src/model.js) and [`src/agent-tools.js`](src/agent-tools.js):

1. **Chat Completions, not Responses.** The SDK defaults to OpenAI's Responses API; Groq
   only serves Chat Completions, so we call `setOpenAIAPI("chat_completions")`. We also
   `setTracingDisabled(true)` (tracing would upload to OpenAI and need an OpenAI key).
2. **Required plain scalars only.** This SDK requires strict mode for zod, and under strict
   *both* `.optional()` and `z.union(...)` serialize to an `anyOf` (with a null/empty branch)
   that Groq's validator rejects. So every tool parameter is a required, single-type scalar.
3. **No empty parameter objects.** Groq also rejects a `parameters` object with zero
   properties, so no-argument tools (`read_page`, `detect_fields`, …) carry one
   required-but-ignorable string field.
4. **Stringified numbers, and no boolean flags.** Small models often emit `pixels: "600"`.
   `scroll_page` uses `z.coerce.number()` — it still serializes to a plain `{type:"number"}`
   schema but coerces `"600" → 600` at parse time (we avoid `.transform()`, which the SDK
   can't serialize). And `fill_field` has no `isSelect` flag at all — it auto-detects
   `<select>` elements, so no boolean ever crosses the schema boundary.
5. **Plain-text final output.** The "tools + forced-JSON output" combo is unreliable on some
   open models, so the agent ends with a short plain-text summary.

## Out of scope

CAPTCHAs, 2FA, aggressive anti-bot protection, and fields with no discoverable labels.

## License

MIT
