/**
 * tools.js — low-level Playwright primitives.
 *
 * These are plain async functions that operate on a Page. The agent never
 * calls them directly; agent-tools.js wraps each one as a typed SDK tool.
 * Keeping the Playwright details here makes the tool layer thin.
 */

const PAGE_TEXT_LIMIT = 4000;

/** Return the page's visible text (truncated to keep the model context small). */
export async function readPage(page) {
  const url = page.url();
  const title = await page.title().catch(() => "");
  const text = await page.evaluate(() => document.body?.innerText ?? "");
  const trimmed = text.replace(/\n{3,}/g, "\n\n").trim();
  const body =
    trimmed.length > PAGE_TEXT_LIMIT
      ? `${trimmed.slice(0, PAGE_TEXT_LIMIT)}\n…[truncated]`
      : trimmed;
  return `URL: ${url}\nTITLE: ${title}\n\n${body}`;
}

/** Navigate to a URL; fall back from networkidle to domcontentloaded. */
export async function navigate(page, url) {
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
  } catch {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
  }
  return { finalUrl: page.url(), title: await page.title().catch(() => "") };
}

/**
 * Fill a single field and report back which field was actually written.
 *
 * Auto-detects <select> (selectOption by label → value → partial text). For
 * text inputs it clears first — explicit clear() guards against the
 * insert-at-caret artifact seen on controlled React inputs when a field is
 * targeted more than once.
 *
 * Returns the filled element's ground truth ({ tag, name, id, label, value })
 * so the caller can confirm the model targeted the field it meant to.
 */
export async function fillField(page, selector, value) {
  const loc = page.locator(selector).first();

  const isSelect = await loc
    .evaluate((el) => el.tagName.toLowerCase() === "select")
    .catch(() => false);

  if (isSelect) {
    const trySelect = async (arg) => {
      try {
        await loc.selectOption(arg);
        return true;
      } catch {
        return false;
      }
    };
    let ok = await trySelect({ label: value }); // by visible label
    if (!ok) ok = await trySelect(value); // by option value
    if (!ok) {
      const options = await loc.evaluate((el) =>
        [...el.options].map((o) => ({ value: o.value, text: o.textContent.trim() }))
      );
      const match = options.find((o) =>
        o.text.toLowerCase().includes(String(value).toLowerCase())
      );
      if (!match) throw new Error(`No <option> matching "${value}" in ${selector}`);
      await loc.selectOption(match.value);
    }
  } else {
    await loc.clear().catch(() => {});
    await loc.fill(value);
  }

  return readbackField(loc);
}

/** Read a filled element's identity + current value (for verification). */
async function readbackField(loc) {
  return loc
    .evaluate((el) => {
      const labelEl = el.id
        ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
        : null;
      const label = (
        labelEl?.innerText ||
        el.closest("label")?.innerText ||
        el.getAttribute("aria-label") ||
        ""
      ).trim();
      return {
        tag: el.tagName.toLowerCase(),
        name: el.name || "",
        id: el.id || "",
        label,
        value: "value" in el ? String(el.value ?? "") : "",
      };
    })
    .catch(() => null);
}

const CLICKABLE_SELECTOR =
  'button, a, input[type="submit"], input[type="button"], [role="button"]';

/** Click the first visible clickable whose text/value contains `text`. */
export async function clickButton(page, text) {
  const needle = text.toLowerCase();
  const handles = await page.$$(CLICKABLE_SELECTOR);

  for (const handle of handles) {
    if (!(await handle.isVisible().catch(() => false))) continue;
    const label = (
      await handle.evaluate(
        (el) =>
          (
            el.innerText ||
            el.value ||
            el.getAttribute("aria-label") ||
            ""
          ).trim()
      )
    ).toLowerCase();
    if (label.includes(needle)) {
      await handle.click();
      return label || text;
    }
  }
  throw new Error(`No visible clickable element contains the text "${text}"`);
}

/** List visible clickable elements (capped) for the model to choose from. */
export async function listClickables(page) {
  return page.evaluate((selector) => {
    const out = [];
    for (const el of document.querySelectorAll(selector)) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const text = (
        el.innerText ||
        el.value ||
        el.getAttribute("aria-label") ||
        ""
      ).trim();
      if (!text) continue;
      out.push({
        tag: el.tagName.toLowerCase(),
        text: text.slice(0, 80),
        href: el.getAttribute("href") || undefined,
      });
      if (out.length >= 40) break;
    }
    return out;
  }, CLICKABLE_SELECTOR);
}

/** Scroll the window vertically. Positive = down, negative = up. */
export async function scrollPage(page, pixels) {
  await page.evaluate((px) => window.scrollBy(0, px), pixels);
}
