/**
 * Tool: scroll
 *
 * Scrolls the page vertically by a given number of pixels.
 */

import type { Page } from "playwright";
import { toolLogger } from "../logger/logger.js";

export interface ScrollInput {
  pixels: number;
}

/**
 * Scroll the page vertically.
 *
 * @param page - The active Playwright page
 * @param input.pixels - Positive to scroll down, negative to scroll up
 */
export async function scroll(page: Page, input: ScrollInput): Promise<void> {
  const direction = input.pixels > 0 ? "down" : "up";
  toolLogger.info({ pixels: input.pixels, direction }, "Scrolling page");

  await page.mouse.wheel(0, input.pixels);

  // Wait for any lazy-loaded content to appear
  await page.waitForTimeout(500);

  toolLogger.debug({ pixels: input.pixels }, "Scroll completed");
}
