/**
 * Gemini Client
 *
 * Wraps the @google/genai SDK to provide:
 *  - Screenshot analysis (vision)
 *  - Action planning (multimodal reasoning)
 *  - Structured output parsing via Zod
 *  - Retry logic with exponential backoff
 */

import { GoogleGenAI } from "@google/genai";
import { config } from "../config/env.js";
import { aiLogger } from "../logger/logger.js";
import {
  AgentActionSchema,
  ElementLocationSchema,
  type AgentAction,
  type AgentState,
  type ElementLocation,
} from "./schemas.js";

export class GeminiClient {
  private ai: GoogleGenAI;
  private model: string;
  private maxRetries: number;

  constructor() {
    this.ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });
    this.model = config.GEMINI_MODEL;
    this.maxRetries = config.RETRY_COUNT;

    aiLogger.info({ model: this.model }, "Gemini client initialized");
  }

  // ── Action Planning ──────────────────────────────────

  /**
   * Given the current agent state and a screenshot, ask Gemini
   * to decide the next action to take.
   */
  async planNextAction(state: AgentState, screenshotBase64: string): Promise<AgentAction> {
    const prompt = this.buildPlanningPrompt(state);

    aiLogger.info({ step: state.step, goal: state.goal }, "Requesting next action from Gemini");

    const rawResponse = await this.callWithRetry(prompt, screenshotBase64);
    const parsed = this.parseJsonResponse<AgentAction>(rawResponse, AgentActionSchema);

    aiLogger.info(
      {
        action: parsed.action,
        target: parsed.target,
        reasoning: parsed.reasoning.slice(0, 120),
      },
      "Gemini decided next action"
    );

    return parsed;
  }

  // ── Element Location ─────────────────────────────────

  /**
   * Ask Gemini to locate a specific element on the page
   * given a screenshot and element description.
   */
  async locateElement(
    screenshotBase64: string,
    elementDescription: string,
    pageWidth: number,
    pageHeight: number
  ): Promise<ElementLocation> {
    const prompt = `You are a browser automation assistant analyzing a webpage screenshot.

TASK: Locate the following element on the page:
"${elementDescription}"

The screenshot dimensions are ${pageWidth}x${pageHeight} pixels.

Respond with a JSON object (no markdown fences) matching this schema:
{
  "found": boolean,
  "description": "description of what you see",
  "x": number (center x coordinate of the element),
  "y": number (center y coordinate of the element),
  "confidence": number (0 to 1, how confident you are),
  "selector": "suggested CSS or ARIA selector if identifiable"
}

Be precise with coordinates. Estimate the CENTER of the target element.`;

    aiLogger.info({ elementDescription }, "Asking Gemini to locate element");

    const rawResponse = await this.callWithRetry(prompt, screenshotBase64);
    const parsed = this.parseJsonResponse<ElementLocation>(rawResponse, ElementLocationSchema);

    aiLogger.info(
      {
        found: parsed.found,
        x: parsed.x,
        y: parsed.y,
        confidence: parsed.confidence,
      },
      "Gemini element location result"
    );

    return parsed;
  }

  // ── Page Description ─────────────────────────────────

  /**
   * Ask Gemini to describe the current state of the page.
   */
  async describePageState(screenshotBase64: string): Promise<string> {
    const prompt = `You are a browser automation assistant. Describe what you see on this webpage screenshot.

Focus on:
1. What type of page this is (form, landing page, dashboard, etc.)
2. Interactive elements visible (inputs, buttons, links)
3. Any form fields and their labels
4. Current state of any form fields (empty, filled, etc.)
5. Any error messages or status indicators

Be concise but thorough.`;

    const response = await this.callWithRetry(prompt, screenshotBase64);
    return response;
  }

  // ── Core API Call ────────────────────────────────────

  /**
   * Call Gemini with text + optional image, with exponential backoff retry.
   */
  private async callWithRetry(prompt: string, imageBase64?: string): Promise<string> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const parts: Array<
          | { text: string }
          | { inlineData: { data: string; mimeType: string } }
        > = [{ text: prompt }];

        if (imageBase64) {
          parts.push({
            inlineData: {
              data: imageBase64,
              mimeType: "image/png",
            },
          });
        }

        const response = await this.ai.models.generateContent({
          model: this.model,
          contents: [{ role: "user", parts }],
        });

        const text = response.text ?? "";

        if (!text.trim()) {
          throw new Error("Gemini returned an empty response");
        }

        aiLogger.debug({ responseLength: text.length, attempt }, "Gemini API call successful");
        return text;
      } catch (error) {
        lastError = error as Error;
        aiLogger.warn(
          { attempt, maxRetries: this.maxRetries, error: lastError.message },
          "Gemini API call failed, retrying"
        );

        if (attempt < this.maxRetries) {
          const backoff = Math.pow(2, attempt) * 1000;
          await new Promise((resolve) => setTimeout(resolve, backoff));
        }
      }
    }

    throw new Error(
      `Gemini API call failed after ${this.maxRetries} attempts: ${lastError?.message}`
    );
  }

  // ── Response Parsing ─────────────────────────────────

  /**
   * Extract and validate a JSON object from Gemini's text response.
   * Handles responses wrapped in markdown code fences.
   */
  private parseJsonResponse<T>(raw: string, schema: { parse: (data: unknown) => T }): T {
    // Strip markdown code fences if present
    let cleaned = raw.trim();
    const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) {
      cleaned = fenceMatch[1].trim();
    }

    try {
      const parsed = JSON.parse(cleaned);
      return schema.parse(parsed);
    } catch (error) {
      aiLogger.error({ raw: raw.slice(0, 500), error }, "Failed to parse Gemini JSON response");
      throw new Error(`Failed to parse Gemini response as valid JSON: ${(error as Error).message}`);
    }
  }

  // ── Prompt Construction ──────────────────────────────

  /**
   * Build the system prompt for the agent planning loop.
   */
  private buildPlanningPrompt(state: AgentState): string {
    const actionHistory = state.previousActions.length > 0
      ? state.previousActions.map((a, i) => `  ${i + 1}. ${a}`).join("\n")
      : "  (none yet)";

    const observationHistory = state.observations.length > 0
      ? state.observations.slice(-3).map((o, i) => `  ${i + 1}. ${o}`).join("\n")
      : "  (none yet)";

    return `You are an AI browser automation agent. You control a web browser to achieve a goal.

GOAL: ${state.goal}

CURRENT STATE:
- URL: ${state.currentUrl || "(not yet navigated)"}
- Step: ${state.step} of ${state.maxSteps}

PREVIOUS ACTIONS:
${actionHistory}

RECENT OBSERVATIONS:
${observationHistory}

AVAILABLE ACTIONS:
- click: Click at coordinates { x, y }
- type: Type text into the currently focused element { value }
- scroll: Scroll the page { value: pixels as string }
- double_click: Double-click at coordinates { x, y }
- navigate: Navigate to a URL { value: url }
- done: The task is complete

INSTRUCTIONS:
1. Analyze the screenshot carefully.
2. Consider what has already been done (previous actions).
3. Decide the single best next action to make progress toward the goal.
4. If the goal appears to be fully achieved, use action "done".
5. Be precise with click coordinates — target the CENTER of elements.
6. When typing, make sure the correct input field is focused first.

Respond with a JSON object (no markdown fences) matching this exact schema:
{
  "observation": "what you see on the page",
  "reasoning": "why you chose this action",
  "action": "click|type|scroll|double_click|navigate|done",
  "target": "description of the element",
  "value": "text to type or URL (optional)",
  "x": number (for click/double_click),
  "y": number (for click/double_click)
}`;
  }
}
