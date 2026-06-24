/**
 * Tool: navigate_to_url
 *
 * Navigates the active page to a given URL and waits for the page to settle.
 */

import type { Page } from "playwright";
import { toolLogger } from "../logger/logger.js";

export interface NavigateInput {
  url: string;
}

export interface NavigateResult {
  success: boolean;
  finalUrl: string;
  title: string;
}

/**
 * Navigate to the given URL and wait for network to settle.
 *
 * @param page - The active Playwright page
 * @param input.url - Target URL to navigate to
 * @returns Final URL and page title after navigation
 */
export async function navigateToUrl(page: Page, input: NavigateInput): Promise<NavigateResult> {
  toolLogger.info({ url: input.url }, "Navigating to URL");

  try {
    await page.goto(input.url, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });

    const finalUrl = page.url();
    const title = await page.title();

    toolLogger.info({ finalUrl, title }, "Navigation complete");
    return { success: true, finalUrl, title };
  } catch (error) {
    // Fall back to domcontentloaded if networkidle times out
    toolLogger.warn({ url: input.url, error }, "networkidle timed out, retrying with domcontentloaded");

    await page.goto(input.url, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });

    const finalUrl = page.url();
    const title = await page.title();

    toolLogger.info({ finalUrl, title }, "Navigation complete (domcontentloaded fallback)");
    return { success: true, finalUrl, title };
  }
}
