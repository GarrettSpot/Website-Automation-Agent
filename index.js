/**
 * index.js — entry point.
 *
 * Flow:
 *   1. Load config from .env
 *   2. Parse CLI args (or prompt interactively)
 *   3. Wire the Agents SDK to Groq
 *   4. Open a browser and navigate to the target URL
 *   5. Build the AgentContext and call run(agent, task, { context })
 *   6. Print the agent's plain-text summary and clean up
 */

import "dotenv/config";
import { run } from "@openai/agents";

import { configureModel } from "./src/model.js";
import { BrowserManager } from "./src/browser.js";
import { AgentContext } from "./src/context.js";
import { createAgent } from "./src/agent.js";
import { navigate } from "./src/tools.js";
import { log, mask } from "./src/logger.js";
import {
  parseArgs,
  normalizeUrl,
  extractCredentials,
  buildTask,
  interactivePrompt,
  HELP,
} from "./src/cli.js";

const DEFAULT_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";
const MAX_TURNS = 25;

async function main() {
  // ── Config ──────────────────────────────────────────
  const GROQ_API_KEY = process.env.GROQ_API_KEY;
  const GROQ_MODEL = process.env.GROQ_MODEL || DEFAULT_MODEL;
  const envHeadless = process.env.HEADLESS === "true";

  // ── CLI ─────────────────────────────────────────────
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return;
  }

  // No URL → interactive prompt.
  if (!args.url) {
    const answers = await interactivePrompt();
    Object.assign(args, answers);
  }

  const url = normalizeUrl(args.url);
  if (!url) {
    log.error("No URL provided. Run with -h for usage.");
    process.exitCode = 1;
    return;
  }

  if (!GROQ_API_KEY) {
    log.error("GROQ_API_KEY is missing. Add it to your .env file.");
    process.exitCode = 1;
    return;
  }

  // Credentials: those embedded in the task, with explicit flags overriding.
  const credentials = extractCredentials(args.task);
  if (args.username) credentials.username = args.username;
  if (args.password) credentials.password = args.password;

  const task = buildTask(args.task, credentials);
  const headless = args.headless ?? envHeadless;

  // ── Banner ──────────────────────────────────────────
  console.log("\n🤖  AI Website Automation Agent");
  log.info(`Model:  ${GROQ_MODEL}`);
  log.info(`URL:    ${url}`);
  log.info(`Task:   ${task}`);
  if (credentials.username || credentials.password) {
    log.info(
      `Creds:  ${credentials.username ?? "(none)"} / ${
        credentials.password ? mask(credentials.password) : "(none)"
      }`
    );
  }
  log.info(`Mode:   ${headless ? "headless" : "headed"}\n`);

  // ── Wire Groq into the SDK ──────────────────────────
  configureModel({ apiKey: GROQ_API_KEY });

  // ── Browser ─────────────────────────────────────────
  const browser = new BrowserManager();
  try {
    const page = await browser.launch(headless);

    log.step(`Navigating to ${url}`);
    await navigate(page, url);

    const context = new AgentContext({ page, credentials });
    await context.screenshot("initial");

    const agent = createAgent({ model: GROQ_MODEL });

    const runInput =
      `You are on the page: ${url}\n\nTask: ${task}` +
      (credentials.username || credentials.password
        ? "\n\nCredentials for this site are available via the get_credentials tool."
        : "");

    log.step("Handing control to the agent…\n");
    const result = await run(agent, runInput, { context, maxTurns: MAX_TURNS });

    await context.screenshot("final");

    console.log("\n──────────────── Agent summary ────────────────");
    console.log(result.finalOutput ?? "(no summary returned)");
    console.log("───────────────────────────────────────────────\n");
  } catch (err) {
    log.error(err.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  log.error("Fatal:", err.message);
  process.exit(1);
});
