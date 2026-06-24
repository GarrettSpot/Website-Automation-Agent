# Architecture — AI Website Automation Agent

This agent is built around one inversion of control: **we don't write the agent loop.**
We expose each browser action as a typed tool and let the OpenAI Agents SDK run the
decide → act → observe loop against Groq.

```
                 ┌──────────────────────────────────────────────┐
                 │  run(agent, task, { context, maxTurns: 25 })  │
                 └───────────────────────┬──────────────────────┘
                                         │
        ┌────────────────────────────────────────────────────────────┐
        │                      Agents SDK loop                         │
        │                                                              │
        │   model ──picks tool──►  SDK validates args (zod)            │
        │     ▲                         │                              │
        │     │                         ▼                              │
        │  result string  ◄──── tool.execute(args, runContext)         │
        │                               │                              │
        │                               ▼                              │
        │                    runContext.context  ── the live browser   │
        │                    (AgentContext: page, credentials, …)      │
        └──────────────────────────────────────────────────────────────┘
                                         │
                                         ▼
                          plain-text final summary
```

## 1. Module responsibilities

| File | Responsibility |
|---|---|
| `index.js` | Load config, parse CLI, wire Groq, open browser, navigate, build context, call `run()`, print summary, clean up. |
| `src/cli.js` | Arg parsing, credential extraction from task text, URL normalization, interactive prompt. |
| `src/model.js` | Retarget the SDK at Groq (`setDefaultOpenAIClient`, `setOpenAIAPI`, `setTracingDisabled`). |
| `src/browser.js` | `BrowserManager` — Chromium launch flags, viewport/UA, lifecycle. |
| `src/context.js` | `AgentContext` — the per-run shared state (`page`, `credentials`, numbered `screenshot()`). |
| `src/agent.js` | `createAgent` — instructions + model id + tool list. |
| `src/agent-tools.js` | Each browser action wrapped as a typed `tool({ name, description, parameters, execute })`. |
| `src/tools.js` | Low-level Playwright primitives (read text, navigate, fill + read-back, click, list, scroll). |
| `src/detector.js` | One `page.evaluate` that scans the DOM for fillable fields. |
| `src/logger.js` | Tiny tagged/colored console logger + password masking. |

## 2. Shared state: `runContext.context`

`AgentContext` is created once per run and passed to `run(..., { context })`. Inside every
tool, `runContext.context` **is** that object, so tools read the live browser without any
globals:

```js
execute: async ({ selector, value }, runContext) => {
  await fillField(runContext.context.page, selector, value);
}
```

It carries `page`, the user-supplied `credentials`, and a `screenshot()` method that writes
sequentially numbered PNGs (`00-…`, `01-…`) so a run can be replayed in order.

## 3. Tools, not a manual loop

Each tool is `tool({ name, description, parameters: z.object({…}), execute })` and returns a
**string** the model reads. The SDK validates arguments against the zod schema, calls
`execute`, feeds the result back to the model, and repeats — bounded by `maxTurns: 25`.

Tool implementations catch their own errors and return a `⚠️ … failed: …` string instead of
throwing, so the model can observe the failure and recover (try another selector, re-read the
page) rather than aborting the run.

## 4. Verified writes (self-correction)

`detect_fields` returns **every** field on the page, so a page with several forms hands the
model a long list of similar-looking selectors — and a small model can pick the wrong one
(e.g. write the title into the description box). Two things keep this honest:

- `fillField` **clears the field, then reads it back** and returns the element's ground truth
  (`tag`, `name`, `id`, `label`, `value`). The explicit `clear()` also defends against the
  insert-at-caret artifact controlled React inputs show when a field is targeted twice.
- The `fill_field` tool echoes that identity to the model — *"Filled the field [label="…"
  name="…"]; it now contains "…". If this is not the field you intended, call detect_fields
  and use that field's own selector."*

So a mis-targeted write becomes visible in the very next observation, and the model corrects
it within the turn budget instead of silently merging two values into one field.

## 5. DOM-based, not vision-based

The previous version sent screenshots to a vision model and clicked pixel coordinates. This
version is **text/DOM-based**: `read_page` returns visible text, `detect_fields` returns
selectors, and actions target CSS selectors. This is cheaper, faster, and more reliable on
form-style pages, and it works with text-only open models. Screenshots are still captured —
but only as **evidence for replay**, never as model input.

## 6. Open-model accommodations

Groq + small open models need the workarounds documented in the README §"Why these choices":
Chat Completions API, a plain-text final answer, and — because the SDK requires strict mode
for zod while Groq rejects the `anyOf` that `.optional()` / `z.union` emit under strict — tool
params are all **required plain scalars**, with `z.coerce.number()` for stringified numbers and
auto-detected `<select>` handling instead of a boolean flag. No-argument tools carry one
required-but-ignorable field (Groq rejects zero-property parameter objects).

## 7. Extending

- **A new action** → add a primitive to `tools.js`, wrap it in `agent-tools.js`, add it to
  `browserTools`. The model discovers it from the tool's `description`.
- **Different model/provider** → change `GROQ_MODEL`, or point `src/model.js` at another
  OpenAI-compatible endpoint.
- **Behavior tweaks** → edit the instructions in `src/agent.js`.

## Out of scope

CAPTCHAs, 2FA, aggressive anti-bot protection, and fields with no discoverable labels.
