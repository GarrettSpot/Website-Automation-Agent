/**
 * Website Automation Agent — Entry Point
 *
 * CLI entry point that:
 *  1. Loads configuration from .env
 *  2. Parses optional CLI arguments (URL override)
 *  3. Runs the agent with the configured goal and fields
 *  4. Prints a formatted execution report
 *  5. Handles graceful shutdown
 */

import { config } from "./config/env.js";
import { logger } from "./logger/logger.js";
import { Agent, type AgentReport } from "./agent/Agent.js";
import type { FormField } from "./agent/Planner.js";

// ── Configuration ────────────────────────────────────

/** Default form fields to fill */
const DEFAULT_FIELDS: FormField[] = [
  {
    label: "Name",
    value: "John Doe",
  },
  {
    label: "Description",
    value: "Building an AI-powered browser automation agent using Playwright and Gemini.",
  },
];

/** Default goal description */
const DEFAULT_GOAL =
  'Navigate to the target page, locate the "Name" input field and "Description" textarea, and fill them with the provided values.';

// ── Entry Point ──────────────────────────────────────

async function main(): Promise<void> {
  // Parse CLI URL argument (first non-flag argument)
  const cliUrl = process.argv[2];
  const targetUrl = cliUrl || config.TARGET_URL;

  if (!targetUrl) {
    logger.error(
      "No target URL provided. Set TARGET_URL in .env or pass as CLI argument:\n" +
      "  npm run dev -- https://example.com"
    );
    process.exit(1);
  }

  // Print startup banner
  printBanner(targetUrl);

  // Create and run the agent
  const agent = new Agent({
    url: targetUrl,
    goal: DEFAULT_GOAL,
    fields: DEFAULT_FIELDS,
    headless: config.HEADLESS,
    maxSteps: config.MAX_STEPS,
  });

  const report = await agent.run();

  // Print execution report
  printReport(report);

  // Exit with appropriate code
  process.exit(report.success ? 0 : 1);
}

// ── Display Helpers ──────────────────────────────────

function printBanner(url: string): void {
  console.log(`
╔══════════════════════════════════════════════════════════╗
║           🤖  AI Website Automation Agent  🤖            ║
╠══════════════════════════════════════════════════════════╣
║  Model:    ${config.GEMINI_MODEL.padEnd(44)} ║
║  URL:      ${url.slice(0, 44).padEnd(44)} ║
║  Mode:     ${(config.HEADLESS ? "Headless" : "Headed").padEnd(44)} ║
║  Steps:    ${String(config.MAX_STEPS).padEnd(44)} ║
╚══════════════════════════════════════════════════════════╝
  `);
}

function printReport(report: AgentReport): void {
  const status = report.success ? "✅ SUCCESS" : "❌ FAILED";
  const duration = (report.duration / 1000).toFixed(1);

  console.log(`
╔══════════════════════════════════════════════════════════╗
║                   Execution Report                       ║
╠══════════════════════════════════════════════════════════╣
║  Status:       ${status.padEnd(40)} ║
║  Duration:     ${(duration + "s").padEnd(40)} ║
║  Steps:        ${String(report.stepsExecuted).padEnd(40)} ║
║  Screenshots:  ${String(report.screenshots.length).padEnd(40)} ║
║  Errors:       ${String(report.errors.length).padEnd(40)} ║
╚══════════════════════════════════════════════════════════╝`);

  if (report.actions.length > 0) {
    console.log("\n📋 Actions executed:");
    report.actions.forEach((action, i) => {
      console.log(`   ${i + 1}. ${action}`);
    });
  }

  if (report.screenshots.length > 0) {
    console.log("\n📸 Screenshots:");
    report.screenshots.forEach((path) => {
      console.log(`   • ${path}`);
    });
  }

  if (report.errors.length > 0) {
    console.log("\n⚠️  Errors:");
    report.errors.forEach((error) => {
      console.log(`   • ${error}`);
    });
  }

  console.log();
}

// ── Graceful Shutdown ────────────────────────────────

process.on("SIGINT", () => {
  logger.info("Received SIGINT — shutting down gracefully");
  process.exit(0);
});

process.on("SIGTERM", () => {
  logger.info("Received SIGTERM — shutting down gracefully");
  process.exit(0);
});

process.on("unhandledRejection", (reason) => {
  logger.fatal({ reason }, "Unhandled promise rejection");
  process.exit(1);
});

// ── Run ──────────────────────────────────────────────

main().catch((error) => {
  logger.fatal({ error: (error as Error).message }, "Fatal error in main");
  process.exit(1);
});
