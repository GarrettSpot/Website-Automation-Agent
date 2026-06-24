/**
 * context.js — AgentContext: the shared state every tool sees.
 *
 * One instance is created per run and passed to run(agent, task, { context }).
 * Inside a tool, `runContext.context` IS this object, so tools read the live
 * browser through `runContext.context.page`, the user's credentials through
 * `.credentials`, and capture evidence through `.screenshot()`.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { log } from "./logger.js";

const SCREENSHOTS_DIR = join(process.cwd(), "screenshots");

export class AgentContext {
  /**
   * @param {object} opts
   * @param {import('playwright').Page} opts.page
   * @param {{ username?: string, password?: string }} [opts.credentials]
   */
  constructor({ page, credentials = {} }) {
    this.page = page;
    this.credentials = credentials;
    this.shotCount = 0;
    mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }

  /**
   * Save a numbered screenshot (00-…, 01-…) so a run can be replayed in order.
   * @param {string} [name] short label woven into the filename
   * @returns {Promise<string>} the saved file path
   */
  async screenshot(name = "step") {
    const idx = String(this.shotCount++).padStart(2, "0");
    const safe = name.replace(/[^a-z0-9-_]/gi, "-").slice(0, 40) || "step";
    const file = join(SCREENSHOTS_DIR, `${idx}-${safe}.png`);
    await this.page.screenshot({ path: file });
    log.dim(`screenshot → ${file}`);
    return file;
  }
}
