/**
 * agent-tools.js — the browser actions, exposed as typed SDK tools.
 *
 * The Agents SDK runs the decide → act → observe loop: the model picks a tool,
 * the SDK validates the args against the zod schema and calls execute(), then
 * feeds the returned STRING back to the model. We never write the loop.
 *
 * Schema rules forced by Groq + this SDK (verified against the emitted JSON
 * schema — see README "Why these choices"):
 *  - This SDK requires strict mode for zod params, and under strict BOTH
 *    `.optional()` and `z.union(...)` emit an `anyOf` with a null/empty branch
 *    that Groq's validator rejects. So every parameter is a REQUIRED PLAIN
 *    SCALAR — no optional, no unions.
 *  - Groq also rejects a parameters object with zero properties, so no-argument
 *    tools carry one required-but-ignorable string field.
 *  - Numbers that small models tend to stringify (pixels: "600") use
 *    z.coerce.number(): it still serializes to a plain {type:"number"} schema
 *    but coerces "600" → 600 at parse time. (We avoid .transform(), which the
 *    SDK can't serialize.)
 *  - There is no isSelect flag — fill_field auto-detects <select> elements, so
 *    no boolean ever crosses the schema boundary.
 */

import { tool } from "@openai/agents";
import { z } from "zod";
import {
  readPage,
  navigate,
  fillField,
  clickButton,
  listClickables,
  scrollPage,
} from "./tools.js";
import { detectFields } from "./detector.js";
import { log, mask } from "./logger.js";

/** Required-but-ignored field that keeps no-arg tools' schemas non-empty. */
const ignored = z
  .string()
  .describe("Ignored by this tool, but required by the schema. Pass any value.");

/** Is this selector pointing at something secret? Mask it in logs if so. */
const isSecret = (sel) => /pass|pwd|secret|otp|token/i.test(sel);

const read_page = tool({
  name: "read_page",
  description:
    "Read the visible text of the current page (truncated). Use this FIRST to understand what is on the page before acting.",
  parameters: z.object({ note: ignored }),
  execute: async (_input, rc) => {
    log.tool("read_page");
    try {
      return await readPage(rc.context.page);
    } catch (err) {
      return `⚠️ read_page failed: ${err.message}`;
    }
  },
});

const navigate_tool = tool({
  name: "navigate",
  description: "Navigate the browser to a URL.",
  parameters: z.object({
    url: z.string().describe("The full URL to navigate to."),
  }),
  execute: async ({ url }, rc) => {
    log.tool("navigate", url);
    try {
      const { finalUrl, title } = await navigate(rc.context.page, url);
      await rc.context.screenshot("navigate");
      return `Navigated to ${finalUrl} (title: "${title}").`;
    } catch (err) {
      return `⚠️ navigate failed: ${err.message}`;
    }
  },
});

const detect_fields = tool({
  name: "detect_fields",
  description:
    "Scan the DOM for fillable form fields. Returns each field's selector, type, id, name, placeholder, label, and (for dropdowns) options. Use the returned `selector` with fill_field.",
  parameters: z.object({ note: ignored }),
  execute: async (_input, rc) => {
    log.tool("detect_fields");
    try {
      const fields = await detectFields(rc.context.page);
      if (fields.length === 0) {
        return "No fillable fields detected on the current page.";
      }
      log.dim(`  found ${fields.length} field(s)`);
      return JSON.stringify(fields, null, 2);
    } catch (err) {
      return `⚠️ detect_fields failed: ${err.message}`;
    }
  },
});

const fill_field = tool({
  name: "fill_field",
  description:
    "Fill one form field. Pass the CSS `selector` from detect_fields and the `value`. Dropdowns (<select>) are handled automatically — just pass the visible option text as the value.",
  parameters: z.object({
    selector: z.string().describe("CSS selector of the field (from detect_fields)."),
    value: z.string().describe("The value to type, or the option text to choose."),
  }),
  execute: async ({ selector, value }, rc) => {
    const shown = isSecret(selector) ? mask(value) : value;
    log.tool("fill_field", `${selector} = ${shown}`);
    try {
      const info = await fillField(rc.context.page, selector, value);
      if (!info) return `Filled ${selector} (could not verify the result).`;

      const secret = isSecret(selector) || isSecret(info.name);
      const valShown = secret ? mask(info.value) : `${info.value}`.slice(0, 80);
      const ident =
        [
          info.label && `label="${info.label.replace(/\s+/g, " ").slice(0, 40)}"`,
          info.name && `name="${info.name}"`,
        ]
          .filter(Boolean)
          .join(" ") || selector;

      // Echo BACK the field's identity so the model can catch a wrong-field write
      // (e.g. it meant the title but this says label="Description").
      return `Filled the field [${ident}] (selector ${selector}); it now contains "${valShown}". If this is not the field you intended, call detect_fields and use that field's own selector — every field has a different one.`;
    } catch (err) {
      return `⚠️ fill_field failed for ${selector}: ${err.message}`;
    }
  },
});

const get_credentials = tool({
  name: "get_credentials",
  description:
    "Return the username/password the user supplied for this run. Use these for logins. Never invent credentials — if none are returned, do not make any up.",
  parameters: z.object({ note: ignored }),
  execute: async (_input, rc) => {
    log.tool("get_credentials");
    const { username, password } = rc.context.credentials || {};
    if (!username && !password) {
      return "No credentials were provided by the user. Do not invent any.";
    }
    // The model needs the real values to fill them; our logs never print them.
    return [
      `username: ${username ?? "(none provided)"}`,
      `password: ${password ?? "(none provided)"}`,
    ].join("\n");
  },
});

const click_button = tool({
  name: "click_button",
  description:
    "Click the first visible button or link whose text contains the given text (e.g. 'Login', 'Submit', 'Add to cart').",
  parameters: z.object({
    text: z.string().describe("Visible text on the button/link to click."),
  }),
  execute: async ({ text }, rc) => {
    log.tool("click_button", text);
    try {
      const label = await clickButton(rc.context.page, text);
      await rc.context.page.waitForTimeout(500);
      await rc.context.screenshot("click");
      return `Clicked element with text "${label}".`;
    } catch (err) {
      return `⚠️ click_button failed: ${err.message}`;
    }
  },
});

const list_clickables = tool({
  name: "list_clickables",
  description:
    "List visible buttons and links on the page (with their text). Use this when you are unsure what is clickable.",
  parameters: z.object({ note: ignored }),
  execute: async (_input, rc) => {
    log.tool("list_clickables");
    try {
      const items = await listClickables(rc.context.page);
      if (items.length === 0) return "No visible clickable elements found.";
      return items
        .map(
          (c, i) =>
            `${i + 1}. [${c.tag}] ${c.text}${c.href ? ` -> ${c.href}` : ""}`
        )
        .join("\n");
    } catch (err) {
      return `⚠️ list_clickables failed: ${err.message}`;
    }
  },
});

const scroll_page = tool({
  name: "scroll_page",
  description:
    "Scroll the page vertically. Positive pixels scroll down, negative scroll up (e.g. 600 to reveal content below the fold).",
  parameters: z.object({
    pixels: z.coerce.number().describe("Pixels to scroll. Positive = down, negative = up."),
  }),
  execute: async ({ pixels }, rc) => {
    const px = Number.isFinite(pixels) ? pixels : 600;
    log.tool("scroll_page", `${px}px`);
    try {
      await scrollPage(rc.context.page, px);
      return `Scrolled ${px}px.`;
    } catch (err) {
      return `⚠️ scroll_page failed: ${err.message}`;
    }
  },
});

const take_screenshot = tool({
  name: "take_screenshot",
  description:
    "Save a screenshot of the current page. Do this after meaningful steps so the run can be reviewed.",
  parameters: z.object({
    name: z.string().describe("Short label for the screenshot file, e.g. 'after-login'."),
  }),
  execute: async ({ name }, rc) => {
    log.tool("take_screenshot", name || "");
    try {
      const file = await rc.context.screenshot(name || "shot");
      return `Saved screenshot: ${file}`;
    } catch (err) {
      return `⚠️ take_screenshot failed: ${err.message}`;
    }
  },
});

/** The full toolset handed to the agent. */
export const browserTools = [
  read_page,
  navigate_tool,
  detect_fields,
  fill_field,
  get_credentials,
  click_button,
  list_clickables,
  scroll_page,
  take_screenshot,
];
