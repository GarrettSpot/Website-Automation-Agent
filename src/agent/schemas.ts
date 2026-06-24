/**
 * Agent Schemas
 *
 * Zod schemas for validating AI responses and defining agent state.
 * These schemas ensure Gemini's output is well-structured and type-safe.
 */

import { z } from "zod";

// ── AI Response Schemas ──────────────────────────────────

/**
 * Schema for a single agent action returned by Gemini.
 *
 * The AI observes the page, reasons about what to do, and returns
 * a structured action to execute.
 */
export const AgentActionSchema = z.object({
  /** What the AI sees on the current page */
  observation: z.string().describe("Description of what is visible on the page"),

  /** The AI's reasoning for choosing this action */
  reasoning: z.string().describe("Why this action was chosen"),

  /** The action to perform */
  action: z
    .enum(["click", "type", "scroll", "double_click", "navigate", "done"])
    .describe("The browser action to take"),

  /** Human-readable description of the target element */
  target: z.string().describe("Description of the element being targeted"),

  /** Value for the action (text to type, URL to navigate to, etc.) */
  value: z.string().optional().describe("Text to type or URL to navigate to"),

  /** X coordinate for click/double_click actions */
  x: z.number().optional().describe("X pixel coordinate for click actions"),

  /** Y coordinate for click/double_click actions */
  y: z.number().optional().describe("Y pixel coordinate for click actions"),
});

export type AgentAction = z.infer<typeof AgentActionSchema>;

// ── Element Detection Schema ─────────────────────────────

/**
 * Schema for element location returned by Gemini vision analysis.
 */
export const ElementLocationSchema = z.object({
  /** Whether the element was found */
  found: z.boolean(),

  /** Description of the element */
  description: z.string(),

  /** Estimated center X coordinate */
  x: z.number().optional(),

  /** Estimated center Y coordinate */
  y: z.number().optional(),

  /** Confidence score (0–1) */
  confidence: z.number().min(0).max(1).optional(),

  /** Suggested Playwright selector */
  selector: z.string().optional(),
});

export type ElementLocation = z.infer<typeof ElementLocationSchema>;

// ── Agent State ──────────────────────────────────────────

/**
 * The complete state of the agent at any point during execution.
 * Passed to Gemini on each reasoning step for context.
 */
export interface AgentState {
  /** The current page URL */
  currentUrl: string;

  /** Paths to screenshots taken so far */
  screenshots: string[];

  /** History of actions executed */
  previousActions: string[];

  /** History of observations from the AI */
  observations: string[];

  /** The high-level goal the agent is trying to achieve */
  goal: string;

  /** Current step number */
  step: number;

  /** Maximum allowed steps */
  maxSteps: number;
}

/**
 * Create a fresh agent state for a new execution run.
 */
export function createInitialState(goal: string, maxSteps: number): AgentState {
  return {
    currentUrl: "",
    screenshots: [],
    previousActions: [],
    observations: [],
    goal,
    step: 0,
    maxSteps,
  };
}
