/**
 * cli.js — argument parsing, credential extraction, and the interactive prompt.
 *
 * Usage:
 *   node index.js <url> [--task "..."] [--username X] [--password Y]
 *                       [--headless] [--headed] [-h]
 *
 * With no arguments we drop into an interactive prompt.
 */

import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export const HELP = `
AI Website Automation Agent

Usage:
  node index.js <url> [options]

Options:
  --task "<text>"      Plain-English task. If omitted, the agent either logs in
                       (when credentials are given) or fills the page's form.
  --username <user>    Login username (overrides any found in the task).
  --password <pass>    Login password (overrides any found in the task).
  --headless           Run the browser without a visible window.
  --headed             Force a visible browser window (default).
  -h, --help           Show this help.

Run with no arguments for an interactive prompt.

Examples:
  node index.js https://demoqa.com/text-box --task "Fill the form as Adam Carter, an automation engineer from Bangalore"
  node index.js https://www.saucedemo.com --username standard_user --password secret_sauce
  node index.js https://www.saucedemo.com --task "log in as standard_user with password secret_sauce and add a backpack to the cart"
`;

/** Parse process argv (already sliced of node + script). */
export function parseArgs(argv) {
  const args = {
    url: undefined,
    task: undefined,
    username: undefined,
    password: undefined,
    headless: undefined,
    help: false,
  };
  const positionals = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "-h":
      case "--help":
        args.help = true;
        break;
      case "--task":
        args.task = argv[++i];
        break;
      case "--username":
      case "--user":
        args.username = argv[++i];
        break;
      case "--password":
      case "--pass":
        args.password = argv[++i];
        break;
      case "--headless":
        args.headless = true;
        break;
      case "--headed":
        args.headless = false;
        break;
      default:
        positionals.push(a);
    }
  }

  if (positionals[0]) args.url = positionals[0];
  // Allow `node index.js <url> "<task>"` as a shorthand for --task.
  if (!args.task && positionals[1]) args.task = positionals[1];

  return args;
}

/** Prepend https:// to a bare domain. */
export function normalizeUrl(url) {
  if (!url) return url;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * Pull credentials out of free-text like
 * "log in as standard_user with password secret_sauce".
 */
export function extractCredentials(task) {
  const creds = {};
  if (!task) return creds;

  const user =
    task.match(/log\s*in as\s+([^\s,]+)/i) ||
    task.match(/login as\s+([^\s,]+)/i) ||
    task.match(/sign\s*in as\s+([^\s,]+)/i) ||
    task.match(/\busername[:\s]+([^\s,]+)/i) ||
    task.match(/\bas user\s+([^\s,]+)/i);
  if (user) creds.username = user[1];

  const pass =
    task.match(/with password\s+([^\s,]+)/i) ||
    task.match(/\bpassword[:\s]+([^\s,]+)/i);
  if (pass) creds.password = pass[1];

  return creds;
}

/**
 * Decide the task text to hand the agent.
 * - explicit task wins
 * - else, if credentials exist → log in
 * - else → fill the form
 */
export function buildTask(task, credentials) {
  if (task && task.trim()) return task.trim();
  if (credentials.username || credentials.password) {
    return "Log in to this website using the provided credentials.";
  }
  return "Fill out the form on this page with realistic, valid data and submit it.";
}

/** No-args interactive prompt. */
export async function interactivePrompt() {
  const rl = readline.createInterface({ input, output });
  try {
    const url = (await rl.question("Website URL: ")).trim();
    const task = (await rl.question("Task (blank = auto form-fill): ")).trim();
    const username = (await rl.question("Username (optional): ")).trim();
    const password = (await rl.question("Password (optional): ")).trim();
    return {
      url,
      task: task || undefined,
      username: username || undefined,
      password: password || undefined,
    };
  } finally {
    rl.close();
  }
}
