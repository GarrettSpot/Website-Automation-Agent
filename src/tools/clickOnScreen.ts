/**
 * Tool: click_on_screen
 *
 * Performs a single mouse click at the given (x, y) coordinates.
 */

import type { Page } from "playwright";
import { toolLogger } from "../logger/logger.js";

export interface ClickInput {
  x: number;
  y: number;
}

/**
 * Click at specific viewport coordinates.
 *
 * @param page - The active Playwright page
 * @param input.x - Horizontal pixel coordinate
 * @param input.y - Vertical pixel coordinate
 */
export async function clickOnScreen(page: Page, input: ClickInput): Promise<void> {
  toolLogger.info({ x: input.x, y: input.y }, "Clicking on screen");

  await page.mouse.click(input.x, input.y);

  // Brief pause to let any UI reactions settle
  await page.waitForTimeout(300);

  toolLogger.debug({ x: input.x, y: input.y }, "Click completed");
}
