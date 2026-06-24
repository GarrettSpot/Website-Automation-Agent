/**
 * Tool: send_keys
 *
 * Types text into the currently focused element using the keyboard.
 */

import type { Page } from "playwright";
import { toolLogger } from "../logger/logger.js";

export interface SendKeysInput {
  text: string;
}

/**
 * Type text character-by-character into the focused element.
 *
 * Uses a 30ms delay between keystrokes for realistic input behavior
 * and to avoid overwhelming JS event handlers.
 *
 * @param page - The active Playwright page
 * @param input.text - The text to type
 */
export async function sendKeys(page: Page, input: SendKeysInput): Promise<void> {
  const preview = input.text.length > 50
    ? `${input.text.slice(0, 50)}…`
    : input.text;

  toolLogger.info({ text: preview, length: input.text.length }, "Typing text");

  await page.keyboard.type(input.text, { delay: 30 });

  toolLogger.debug("Typing completed");
}
