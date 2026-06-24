/**
 * Agent — Core Orchestrator
 *
 * Implements the Observe → Reason → Act → Observe loop.
 *
 * The agent uses a dual strategy:
 *  1. FAST PATH: Planner-based form filling using Playwright selectors
 *  2. SLOW PATH: Gemini-guided step-by-step interaction (vision loop)
 *
 * The fast path is tried first. If it fails for any field, the agent
 * falls back to the slow path where Gemini controls each action.
 */

import type { Browser, BrowserContext, Page } from "playwright";
import { config } from "../config/env.js";
import { agentLogger } from "../logger/logger.js";
import { GeminiClient } from "./GeminiClient.js";
import { Planner, type FormField } from "./Planner.js";
import { createInitialState, type AgentState, type AgentAction } from "./schemas.js";
import { openBrowser } from "../tools/openBrowser.js";
import { navigateToUrl } from "../tools/navigateToUrl.js";
import { takeScreenshot } from "../tools/takeScreenshot.js";
import { clickOnScreen } from "../tools/clickOnScreen.js";
import { sendKeys } from "../tools/sendKeys.js";
import { scroll } from "../tools/scroll.js";
import { doubleClick } from "../tools/doubleClick.js";

export interface AgentOptions {
  /** Target URL to automate */
  url: string;

  /** The goal description for the agent */
  goal: string;

  /** Fields to fill (for form-filling tasks) */
  fields: FormField[];

  /** Whether to run in headless mode */
  headless?: boolean;

  /** Maximum agent steps */
  maxSteps?: number;
}

export interface AgentReport {
  success: boolean;
  stepsExecuted: number;
  screenshots: string[];
  actions: string[];
  errors: string[];
  duration: number;
}

export class Agent {
  private gemini: GeminiClient;
  private planner: Planner;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private state: AgentState;
  private errors: string[] = [];

  constructor(private options: AgentOptions) {
    this.gemini = new GeminiClient();
    this.planner = new Planner(this.gemini);
    this.state = createInitialState(
      options.goal,
      options.maxSteps ?? config.MAX_STEPS
    );
  }

  // ── Main Execution ─────────────────────────────────

  /**
   * Execute the full agent workflow.
   *
   * 1. Open browser
   * 2. Navigate to target URL
   * 3. Take initial screenshot
   * 4. Try fast path (Planner-based form fill)
   * 5. Fall back to slow path (Gemini loop) for any failures
   * 6. Capture final screenshot
   * 7. Clean up
   */
  async run(): Promise<AgentReport> {
    const startTime = Date.now();
    agentLogger.info({ url: this.options.url, goal: this.options.goal }, "🚀 Agent starting");

    try {
      // ── Step 1: Open browser ──
      await this.initBrowser();

      // ── Step 2: Navigate ──
      await this.navigate(this.options.url);

      // ── Step 3: Initial screenshot ──
      const initialScreenshot = await this.captureScreenshot("01-initial");

      // Log page description from Gemini
      const pageDesc = await this.gemini.describePageState(initialScreenshot.base64);
      agentLogger.info({ pageDescription: pageDesc.slice(0, 200) }, "Page state analyzed");
      this.state.observations.push(pageDesc);

      // ── Step 4: Fast path — Planner-based form fill ──
      agentLogger.info("Attempting fast path: Planner-based form fill");
      const fastResults = await this.planner.planFormFill(this.page!, this.options.fields);

      const failedFields: FormField[] = [];
      for (const result of fastResults) {
        if (result.success) {
          agentLogger.info(
            { label: result.field.label, strategy: result.strategy },
            `✅ Field filled successfully`
          );
          this.state.previousActions.push(
            `Filled "${result.field.label}" with "${result.field.value}" (strategy: ${result.strategy})`
          );
        } else {
          agentLogger.warn(
            { label: result.field.label },
            `⚠️ Fast path failed for field, will retry with Gemini loop`
          );
          failedFields.push(result.field);
        }
      }

      // Take post-fast-path screenshot
      await this.captureScreenshot("02-after-fast-fill");

      // ── Step 5: Slow path — Gemini loop for failed fields ──
      if (failedFields.length > 0) {
        agentLogger.info(
          { failedCount: failedFields.length },
          "Falling back to Gemini-guided loop for remaining fields"
        );
        await this.geminiLoop(failedFields);
      }

      // ── Step 6: Final screenshot ──
      await this.captureScreenshot("03-final");

      // ── Step 7: Verify ──
      const verified = await this.verifyFormFill();

      const duration = Date.now() - startTime;
      const report = this.buildReport(verified, duration);

      agentLogger.info(
        {
          success: report.success,
          steps: report.stepsExecuted,
          duration: `${(duration / 1000).toFixed(1)}s`,
          screenshots: report.screenshots.length,
        },
        verified ? "🎉 Agent completed successfully" : "⚠️ Agent completed with issues"
      );

      return report;
    } catch (error) {
      const errMsg = (error as Error).message;
      this.errors.push(errMsg);
      agentLogger.error({ error: errMsg }, "❌ Agent failed with error");

      // Try to capture a failure screenshot
      try {
        if (this.page) await this.captureScreenshot("error-state");
      } catch { /* ignore screenshot failure */ }

      return this.buildReport(false, Date.now() - startTime);
    } finally {
      await this.cleanup();
    }
  }

  // ── Gemini-Guided Agent Loop ───────────────────────

  /**
   * Run the Observe → Reason → Act loop for fields that
   * the fast path couldn't handle.
   */
  private async geminiLoop(fields: FormField[]): Promise<void> {
    // Construct a goal specifically for the remaining fields
    const fieldDescriptions = fields
      .map((f) => `"${f.label}" = "${f.value}"`)
      .join(", ");
    const loopGoal = `Fill the following form fields: ${fieldDescriptions}`;

    this.state.goal = loopGoal;

    while (this.state.step < this.state.maxSteps) {
      this.state.step++;
      agentLogger.info({ step: this.state.step, maxSteps: this.state.maxSteps }, "─── Agent loop step ───");

      // 1. Observe: Take screenshot
      const screenshot = await this.captureScreenshot(`step-${String(this.state.step).padStart(2, "0")}`);
      this.state.currentUrl = this.page!.url();

      // 2. Reason: Ask Gemini for the next action
      let action: AgentAction;
      try {
        action = await this.gemini.planNextAction(this.state, screenshot.base64);
      } catch (error) {
        this.errors.push(`Gemini planning failed: ${(error as Error).message}`);
        agentLogger.error({ error: (error as Error).message }, "Gemini planning failed");
        continue;
      }

      // Record observation
      this.state.observations.push(action.observation);

      // 3. Check if done
      if (action.action === "done") {
        agentLogger.info({ reasoning: action.reasoning }, "✅ Gemini reports task complete");
        break;
      }

      // 4. Execute the action
      await this.executeAction(action);
    }

    if (this.state.step >= this.state.maxSteps) {
      agentLogger.warn({ maxSteps: this.state.maxSteps }, "Agent reached maximum step limit");
    }
  }

  // ── Action Execution ───────────────────────────────

  /**
   * Execute a single action from Gemini with retry logic.
   */
  private async executeAction(action: AgentAction): Promise<void> {
    const retries = config.RETRY_COUNT;

    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const actionDesc = this.describeAction(action);
        agentLogger.info({ action: action.action, target: action.target, attempt }, `Executing: ${actionDesc}`);

        switch (action.action) {
          case "click":
            if (action.x === undefined || action.y === undefined) {
              throw new Error("Click action requires x and y coordinates");
            }
            await clickOnScreen(this.page!, { x: action.x, y: action.y });
            break;

          case "type":
            if (!action.value) {
              throw new Error("Type action requires a value");
            }
            await sendKeys(this.page!, { text: action.value });
            break;

          case "scroll":
            const pixels = parseInt(action.value || "300", 10);
            await scroll(this.page!, { pixels });
            break;

          case "double_click":
            if (action.x === undefined || action.y === undefined) {
              throw new Error("Double-click action requires x and y coordinates");
            }
            await doubleClick(this.page!, { x: action.x, y: action.y });
            break;

          case "navigate":
            if (!action.value) {
              throw new Error("Navigate action requires a URL value");
            }
            await navigateToUrl(this.page!, { url: action.value });
            break;

          default:
            agentLogger.warn({ action: action.action }, "Unknown action type");
        }

        // Record the successful action
        this.state.previousActions.push(this.describeAction(action));
        return; // Success — exit retry loop

      } catch (error) {
        const errMsg = (error as Error).message;
        agentLogger.warn(
          { attempt, retries, error: errMsg, action: action.action },
          "Action execution failed"
        );

        if (attempt === retries) {
          this.errors.push(`Action failed after ${retries} retries: ${errMsg}`);
          agentLogger.error({ error: errMsg }, "Action permanently failed");
        } else {
          // Wait before retry
          await this.page!.waitForTimeout(1000);
        }
      }
    }
  }

  // ── Verification ───────────────────────────────────

  /**
   * Verify that form fields were filled correctly by reading their values.
   */
  private async verifyFormFill(): Promise<boolean> {
    agentLogger.info("Verifying form field values");

    let allFilled = true;

    for (const field of this.options.fields) {
      try {
        // Try to find the field and read its value
        const element = await this.planner.findElement(this.page!, `${field.label} input field`);

        if (element?.locator) {
          const value = await element.locator.inputValue();
          const isFilled = value.length > 0;

          agentLogger.info(
            { label: field.label, expectedLength: field.value.length, actualLength: value.length, isFilled },
            isFilled ? `✅ Verified: ${field.label}` : `❌ Empty: ${field.label}`
          );

          if (!isFilled) allFilled = false;
        } else {
          agentLogger.warn({ label: field.label }, "Could not verify field — no locator available");
        }
      } catch (error) {
        agentLogger.warn(
          { label: field.label, error: (error as Error).message },
          "Verification failed for field"
        );
      }
    }

    return allFilled;
  }

  // ── Browser Management ─────────────────────────────

  private async initBrowser(): Promise<void> {
    const result = await openBrowser({
      headless: this.options.headless ?? config.HEADLESS,
    });
    this.browser = result.browser;
    this.context = result.context;
    this.page = result.page;
  }

  private async navigate(url: string): Promise<void> {
    const result = await navigateToUrl(this.page!, { url });
    this.state.currentUrl = result.finalUrl;
    this.state.previousActions.push(`Navigated to ${result.finalUrl} ("${result.title}")`);
  }

  private async captureScreenshot(name: string) {
    const result = await takeScreenshot(this.page!, { filename: name });
    this.state.screenshots.push(result.path);
    return result;
  }

  private async cleanup(): Promise<void> {
    try {
      if (this.browser) {
        await this.browser.close();
        agentLogger.info("Browser closed");
      }
    } catch (error) {
      agentLogger.warn({ error: (error as Error).message }, "Error closing browser");
    }
  }

  // ── Helpers ────────────────────────────────────────

  private describeAction(action: AgentAction): string {
    switch (action.action) {
      case "click":
        return `Click at (${action.x}, ${action.y}) on "${action.target}"`;
      case "type":
        return `Type "${action.value?.slice(0, 40)}${(action.value?.length ?? 0) > 40 ? "…" : ""}" into "${action.target}"`;
      case "scroll":
        return `Scroll ${action.value || "300"}px`;
      case "double_click":
        return `Double-click at (${action.x}, ${action.y}) on "${action.target}"`;
      case "navigate":
        return `Navigate to ${action.value}`;
      case "done":
        return `Task complete: ${action.reasoning}`;
      default:
        return `Unknown action: ${action.action}`;
    }
  }

  private buildReport(success: boolean, duration: number): AgentReport {
    return {
      success,
      stepsExecuted: this.state.step,
      screenshots: this.state.screenshots,
      actions: this.state.previousActions,
      errors: this.errors,
      duration,
    };
  }
}
