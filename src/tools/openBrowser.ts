/**
 * Tool: open_browser
 *
 * Launches a Chromium browser instance via Playwright.
 * Returns the browser, context, and page objects for downstream use.
 */

import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { toolLogger } from "../logger/logger.js";

export interface OpenBrowserInput {
  headless: boolean;
}

export interface OpenBrowserResult {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

/**
 * Launch a new Chromium browser with a single page.
 *
 * @param input.headless - If true, runs without a visible window
 * @returns Browser, context, and page handles
 */
export async function openBrowser(input: OpenBrowserInput): Promise<OpenBrowserResult> {
  toolLogger.info({ headless: input.headless }, "Launching browser");

  const browser = await chromium.launch({
    headless: input.headless,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });

  const page = await context.newPage();

  toolLogger.info("Browser launched successfully (1280×720 viewport)");
  return { browser, context, page };
}
