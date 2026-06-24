/**
 * Planner — Element Detection Strategy
 *
 * Implements a 4-tier element detection strategy:
 *  1. Playwright semantic selectors (getByRole, getByLabel, getByPlaceholder)
 *  2. DOM inspection (locator CSS selectors)
 *  3. ARIA snapshot analysis
 *  4. Gemini vision fallback (screenshot-based coordinate detection)
 *
 * Each tier is tried in order; the first successful result is used.
 */

import type { Page, Locator } from "playwright";
import { GeminiClient } from "./GeminiClient.js";
import { ScreenshotAnalyzer } from "../vision/ScreenshotAnalyzer.js";
import { takeScreenshot } from "../tools/takeScreenshot.js";
import { plannerLogger } from "../logger/logger.js";

export interface ElementResult {
  /** How the element was found */
  strategy: "playwright-selector" | "dom-inspection" | "aria-snapshot" | "gemini-vision";

  /** The Playwright locator (if available — not for vision fallback) */
  locator?: Locator;

  /** Coordinates for click-based interaction (vision fallback) */
  coordinates?: { x: number; y: number };

  /** Human-readable description */
  description: string;
}

export interface FormField {
  /** Label or description of the field (e.g., "Name", "Description") */
  label: string;

  /** Value to fill */
  value: string;
}

export class Planner {
  private gemini: GeminiClient;
  private analyzer: ScreenshotAnalyzer;

  constructor(gemini: GeminiClient) {
    this.gemini = gemini;
    this.analyzer = new ScreenshotAnalyzer(gemini);
  }

  // ── Main Element Detection ─────────────────────────

  /**
   * Find an element on the page using the 4-tier strategy.
   *
   * @param page - The active Playwright page
   * @param descriptor - Human-readable description of the element (e.g., "Name input field")
   * @returns Element result with locator or coordinates
   */
  async findElement(page: Page, descriptor: string): Promise<ElementResult | null> {
    plannerLogger.info({ descriptor }, "Finding element with 4-tier strategy");

    // Tier 1: Playwright semantic selectors
    const tier1 = await this.tryPlaywrightSelectors(page, descriptor);
    if (tier1) return tier1;

    // Tier 2: DOM inspection
    const tier2 = await this.tryDomInspection(page, descriptor);
    if (tier2) return tier2;

    // Tier 3: ARIA snapshot
    const tier3 = await this.tryAriaSnapshot(page, descriptor);
    if (tier3) return tier3;

    // Tier 4: Gemini vision fallback
    const tier4 = await this.tryGeminiVision(page, descriptor);
    if (tier4) return tier4;

    plannerLogger.error({ descriptor }, "Element not found with any strategy");
    return null;
  }

  // ── Form Filling Orchestration ─────────────────────

  /**
   * Fill multiple form fields using the detection strategy.
   *
   * @param page - The active Playwright page
   * @param fields - Array of fields to fill
   * @returns Results for each field
   */
  async planFormFill(
    page: Page,
    fields: FormField[]
  ): Promise<Array<{ field: FormField; success: boolean; strategy?: string }>> {
    plannerLogger.info({ fieldCount: fields.length }, "Planning form fill");

    const results: Array<{ field: FormField; success: boolean; strategy?: string }> = [];

    for (const field of fields) {
      try {
        const element = await this.findElement(page, `${field.label} input field`);

        if (!element) {
          plannerLogger.error({ label: field.label }, "Could not find form field");
          results.push({ field, success: false });
          continue;
        }

        // Fill the field based on how it was found
        if (element.locator) {
          // Playwright locator — direct interaction
          await element.locator.click();
          await element.locator.fill(field.value);
          plannerLogger.info(
            { label: field.label, strategy: element.strategy },
            "Field filled via locator"
          );
        } else if (element.coordinates) {
          // Vision fallback — click coordinates then type
          await page.mouse.click(element.coordinates.x, element.coordinates.y);
          await page.waitForTimeout(200);
          // Select all existing text and replace it
          await page.keyboard.press("Control+a");
          await page.keyboard.type(field.value, { delay: 30 });
          plannerLogger.info(
            { label: field.label, strategy: element.strategy, coordinates: element.coordinates },
            "Field filled via coordinates"
          );
        }

        results.push({ field, success: true, strategy: element.strategy });
      } catch (error) {
        plannerLogger.error(
          { label: field.label, error: (error as Error).message },
          "Failed to fill field"
        );
        results.push({ field, success: false });
      }
    }

    return results;
  }

  // ── Tier 1: Playwright Selectors ───────────────────

  private async tryPlaywrightSelectors(page: Page, descriptor: string): Promise<ElementResult | null> {
    plannerLogger.debug({ descriptor }, "Tier 1: Trying Playwright selectors");

    const normalizedDesc = descriptor.toLowerCase();

    // Extract the likely label name from the descriptor
    const labelCandidates = this.extractLabelCandidates(normalizedDesc);

    for (const label of labelCandidates) {
      // Try getByLabel
      try {
        const byLabel = page.getByLabel(label, { exact: false });
        if ((await byLabel.count()) > 0) {
          const first = byLabel.first();
          if (await first.isVisible()) {
            plannerLogger.info({ label, method: "getByLabel" }, "Tier 1: Element found");
            return {
              strategy: "playwright-selector",
              locator: first,
              description: `Found by label: "${label}"`,
            };
          }
        }
      } catch { /* continue */ }

      // Try getByPlaceholder
      try {
        const byPlaceholder = page.getByPlaceholder(label, { exact: false });
        if ((await byPlaceholder.count()) > 0) {
          const first = byPlaceholder.first();
          if (await first.isVisible()) {
            plannerLogger.info({ label, method: "getByPlaceholder" }, "Tier 1: Element found");
            return {
              strategy: "playwright-selector",
              locator: first,
              description: `Found by placeholder: "${label}"`,
            };
          }
        }
      } catch { /* continue */ }

      // Try getByRole for textbox with name
      try {
        const byRole = page.getByRole("textbox", { name: label });
        if ((await byRole.count()) > 0) {
          const first = byRole.first();
          if (await first.isVisible()) {
            plannerLogger.info({ label, method: "getByRole" }, "Tier 1: Element found");
            return {
              strategy: "playwright-selector",
              locator: first,
              description: `Found by role textbox with name: "${label}"`,
            };
          }
        }
      } catch { /* continue */ }
    }

    plannerLogger.debug({ descriptor }, "Tier 1: No match found");
    return null;
  }

  // ── Tier 2: DOM Inspection ─────────────────────────

  private async tryDomInspection(page: Page, descriptor: string): Promise<ElementResult | null> {
    plannerLogger.debug({ descriptor }, "Tier 2: Trying DOM inspection");

    const normalizedDesc = descriptor.toLowerCase();
    const isTextarea = normalizedDesc.includes("description") || normalizedDesc.includes("textarea");

    // Try specific CSS selectors based on the descriptor
    const selectors = isTextarea
      ? [
          'textarea[name*="desc" i]',
          'textarea[id*="desc" i]',
          'textarea[placeholder*="desc" i]',
          "textarea",
        ]
      : [
          'input[name*="name" i]',
          'input[id*="name" i]',
          'input[placeholder*="name" i]',
          'input[type="text"]',
        ];

    for (const selector of selectors) {
      try {
        const locator = page.locator(selector).first();
        if ((await locator.count()) > 0 && (await locator.isVisible())) {
          plannerLogger.info({ selector, descriptor }, "Tier 2: Element found");
          return {
            strategy: "dom-inspection",
            locator,
            description: `Found by CSS selector: "${selector}"`,
          };
        }
      } catch { /* continue */ }
    }

    plannerLogger.debug({ descriptor }, "Tier 2: No match found");
    return null;
  }

  // ── Tier 3: ARIA Snapshot ──────────────────────────

  private async tryAriaSnapshot(page: Page, descriptor: string): Promise<ElementResult | null> {
    plannerLogger.debug({ descriptor }, "Tier 3: Trying ARIA snapshot");

    try {
      const snapshot = await page.locator("body").ariaSnapshot();
      plannerLogger.debug({ snapshotLength: snapshot.length }, "ARIA snapshot captured");

      // Parse the ARIA YAML snapshot to find matching elements
      const normalizedDesc = descriptor.toLowerCase();
      const labelCandidates = this.extractLabelCandidates(normalizedDesc);

      for (const label of labelCandidates) {
        // Look for textbox roles with matching names in the ARIA snapshot
        const regex = new RegExp(`textbox\\s+"([^"]*${label}[^"]*)"`, "i");
        const match = snapshot.match(regex);

        if (match) {
          const ariaName = match[1];
          // Use the ARIA name to build a reliable locator
          const locator = page.getByRole("textbox", { name: ariaName });
          if ((await locator.count()) > 0 && (await locator.first().isVisible())) {
            plannerLogger.info({ ariaName, descriptor }, "Tier 3: Element found via ARIA");
            return {
              strategy: "aria-snapshot",
              locator: locator.first(),
              description: `Found by ARIA snapshot: textbox "${ariaName}"`,
            };
          }
        }
      }
    } catch (error) {
      plannerLogger.debug(
        { error: (error as Error).message },
        "Tier 3: ARIA snapshot failed"
      );
    }

    plannerLogger.debug({ descriptor }, "Tier 3: No match found");
    return null;
  }

  // ── Tier 4: Gemini Vision Fallback ─────────────────

  private async tryGeminiVision(page: Page, descriptor: string): Promise<ElementResult | null> {
    plannerLogger.info({ descriptor }, "Tier 4: Falling back to Gemini vision");

    try {
      const screenshot = await takeScreenshot(page, { filename: `vision-${Date.now()}` });

      const result = await this.analyzer.analyzeForElements(
        screenshot.base64,
        descriptor,
        screenshot.width,
        screenshot.height
      );

      if (result.found && result.x !== undefined && result.y !== undefined) {
        plannerLogger.info(
          { x: result.x, y: result.y, confidence: result.confidence, descriptor },
          "Tier 4: Element located via Gemini vision"
        );

        // If Gemini suggested a selector, try it first
        if (result.selector) {
          try {
            const locator = page.locator(result.selector).first();
            if ((await locator.count()) > 0 && (await locator.isVisible())) {
              return {
                strategy: "gemini-vision",
                locator,
                description: `Gemini suggested selector: "${result.selector}"`,
              };
            }
          } catch { /* fall through to coordinates */ }
        }

        return {
          strategy: "gemini-vision",
          coordinates: { x: result.x, y: result.y },
          description: `Gemini vision: ${result.description} (confidence: ${result.confidence})`,
        };
      }
    } catch (error) {
      plannerLogger.error(
        { error: (error as Error).message, descriptor },
        "Tier 4: Gemini vision failed"
      );
    }

    return null;
  }

  // ── Helpers ────────────────────────────────────────

  /**
   * Extract likely label names from a descriptor string.
   * e.g., "Name input field" → ["name"]
   *        "Description textarea" → ["description"]
   */
  private extractLabelCandidates(descriptor: string): string[] {
    const candidates: string[] = [];

    // Common form field names
    const knownLabels = [
      "name", "description", "email", "password", "username",
      "title", "message", "comment", "address", "phone",
      "first name", "last name", "full name",
    ];

    for (const label of knownLabels) {
      if (descriptor.includes(label)) {
        candidates.push(label);
      }
    }

    // If no known label matched, use the first word(s) before common suffixes
    if (candidates.length === 0) {
      const cleaned = descriptor
        .replace(/input field|text field|textarea|field|box|element/g, "")
        .trim();
      if (cleaned) {
        candidates.push(cleaned);
      }
    }

    return candidates;
  }
}
