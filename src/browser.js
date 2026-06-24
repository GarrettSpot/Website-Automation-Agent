/**
 * browser.js — BrowserManager: owns the Chromium lifecycle and the live page.
 *
 * Launch flags / viewport are carried over from the original openBrowser tool
 * (light anti-automation hints + a normal desktop UA).
 */

import { chromium } from "playwright";
import { log } from "./logger.js";

export class BrowserManager {
  constructor() {
    /** @type {import('playwright').Browser | null} */
    this.browser = null;
    /** @type {import('playwright').BrowserContext | null} */
    this.context = null;
    /** @type {import('playwright').Page | null} */
    this.page = null;
  }

  /**
   * Launch Chromium and open a single page.
   * @param {boolean} headless
   * @returns {Promise<import('playwright').Page>}
   */
  async launch(headless = false) {
    log.info(`Launching Chromium (${headless ? "headless" : "headed"})`);

    this.browser = await chromium.launch({
      headless,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--no-first-run",
        "--no-default-browser-check",
      ],
    });

    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });

    this.page = await this.context.newPage();
    return this.page;
  }

  async close() {
    try {
      if (this.browser) {
        await this.browser.close();
        log.info("Browser closed");
      }
    } catch (err) {
      log.warn("Error closing browser:", err.message);
    }
  }
}
