/**
 * Tool: double_click
 *
 * Performs a double-click at the given (x, y) coordinates.
 * Useful for selecting text or activating edit modes.
 */

import type { Page } from "playwright";
import { toolLogger } from "../logger/logger.js";

export interface DoubleClickInput {
  x: number;
  y: number;
}

/**
 * Double-click at specific viewport coordinates.
 *
 * @param page - The active Playwright page
 * @param input.x - Horizontal pixel coordinate
 * @param input.y - Vertical pixel coordinate
 */
export async function doubleClick(page: Page, input: DoubleClickInput): Promise<void> {
  toolLogger.info({ x: input.x, y: input.y }, "Double-clicking on screen");

  await page.mouse.dblclick(input.x, input.y);

  // Brief pause to let any UI reactions settle
  await page.waitForTimeout(300);

  toolLogger.debug({ x: input.x, y: input.y }, "Double-click completed");
}
