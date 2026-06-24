/**
 * Tool: take_screenshot
 *
 * Captures a screenshot of the current page.
 * Saves to the screenshots/ directory and returns both the file path
 * and a base64-encoded version for immediate Gemini consumption.
 */

import type { Page } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { toolLogger } from "../logger/logger.js";

export interface ScreenshotInput {
  filename?: string;
}

export interface ScreenshotResult {
  path: string;
  base64: string;
  width: number;
  height: number;
}

// Ensure screenshots directory exists
const screenshotsDir = join(process.cwd(), "screenshots");
mkdirSync(screenshotsDir, { recursive: true });

/**
 * Take a screenshot of the visible viewport.
 *
 * The image is saved to disk and also resized (max 1280px wide) and
 * returned as base64 for direct use with the Gemini vision API.
 *
 * @param page - The active Playwright page
 * @param input.filename - Optional custom filename (auto-generated if omitted)
 * @returns File path, base64 string, and dimensions
 */
export async function takeScreenshot(page: Page, input: ScreenshotInput = {}): Promise<ScreenshotResult> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = input.filename
    ? `${input.filename}.png`
    : `screenshot-${timestamp}.png`;
  const filepath = join(screenshotsDir, filename);

  toolLogger.info({ filename }, "Taking screenshot");

  // Capture the viewport screenshot
  await page.screenshot({ path: filepath, fullPage: false });

  // Resize for Gemini API (max 1280px width to keep token cost manageable)
  const resizedBuffer = await sharp(filepath)
    .resize({ width: 1280, withoutEnlargement: true })
    .png({ quality: 85 })
    .toBuffer();

  const metadata = await sharp(resizedBuffer).metadata();
  const base64 = resizedBuffer.toString("base64");

  toolLogger.info(
    { filepath, width: metadata.width, height: metadata.height, sizeKB: Math.round(resizedBuffer.length / 1024) },
    "Screenshot captured and preprocessed"
  );

  return {
    path: filepath,
    base64,
    width: metadata.width ?? 1280,
    height: metadata.height ?? 720,
  };
}
