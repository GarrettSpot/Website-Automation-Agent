/**
 * Screenshot Analyzer
 *
 * Preprocesses screenshots and uses the Gemini client to extract
 * structured information about page elements and layout.
 */

import sharp from "sharp";
import { GeminiClient } from "../agent/GeminiClient.js";
import { visionLogger } from "../logger/logger.js";
import type { ElementLocation } from "../agent/schemas.js";

export class ScreenshotAnalyzer {
  private gemini: GeminiClient;

  constructor(gemini: GeminiClient) {
    this.gemini = gemini;
  }

  // ── Element Detection ──────────────────────────────

  /**
   * Analyze a screenshot to locate a specific element.
   *
   * @param screenshotBase64 - Base64-encoded PNG screenshot
   * @param query - Description of the element to find (e.g., "Name input field")
   * @param width - Screenshot width in pixels
   * @param height - Screenshot height in pixels
   * @returns Structured element location with coordinates and confidence
   */
  async analyzeForElements(
    screenshotBase64: string,
    query: string,
    width: number,
    height: number
  ): Promise<ElementLocation> {
    visionLogger.info({ query, width, height }, "Analyzing screenshot for element");

    const result = await this.gemini.locateElement(
      screenshotBase64,
      query,
      width,
      height
    );

    if (result.found) {
      visionLogger.info(
        { query, x: result.x, y: result.y, confidence: result.confidence },
        "Element located via vision analysis"
      );
    } else {
      visionLogger.warn({ query }, "Element not found via vision analysis");
    }

    return result;
  }

  // ── Page State Description ─────────────────────────

  /**
   * Get a general description of the current page state.
   *
   * @param screenshotBase64 - Base64-encoded PNG screenshot
   * @returns Human-readable page description
   */
  async describePageState(screenshotBase64: string): Promise<string> {
    visionLogger.info("Describing page state from screenshot");

    const description = await this.gemini.describePageState(screenshotBase64);

    visionLogger.info(
      { descriptionLength: description.length },
      "Page state described"
    );

    return description;
  }

  // ── Image Preprocessing ────────────────────────────

  /**
   * Preprocess a raw screenshot buffer for optimal Gemini consumption.
   * Resizes to max 1280px width and converts to PNG.
   *
   * @param imageBuffer - Raw image buffer
   * @returns Preprocessed base64 string
   */
  async preprocessImage(imageBuffer: Buffer): Promise<{ base64: string; width: number; height: number }> {
    const resized = await sharp(imageBuffer)
      .resize({ width: 1280, withoutEnlargement: true })
      .png({ quality: 85 })
      .toBuffer();

    const metadata = await sharp(resized).metadata();

    return {
      base64: resized.toString("base64"),
      width: metadata.width ?? 1280,
      height: metadata.height ?? 720,
    };
  }
}
