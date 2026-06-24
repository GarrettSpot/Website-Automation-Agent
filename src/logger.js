/**
 * logger.js — a tiny tagged, colored console logger.
 *
 * No external deps (we dropped pino). Each helper prints a colored
 * [tag] prefix so the tool-calling loop is easy to follow in the terminal.
 */

const COLORS = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  gray: "\x1b[90m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  magenta: "\x1b[35m",
  blue: "\x1b[34m",
};

function tagged(label, color) {
  const prefix = `${color}${label}${COLORS.reset}`;
  return (...args) => console.log(prefix, ...args);
}

export const log = {
  info: tagged("[info]", COLORS.cyan),
  step: tagged("[step]", COLORS.blue),
  tool: tagged("[tool]", COLORS.magenta),
  ok: tagged("[ ok ]", COLORS.green),
  warn: tagged("[warn]", COLORS.yellow),
  error: tagged("[err ]", COLORS.red),
  dim: (...args) => console.log(COLORS.gray, ...args, COLORS.reset),
};

/** Mask password-ish strings so they never hit the console. */
export function mask(value) {
  if (value == null) return value;
  const s = String(value);
  return s.length <= 2 ? "••" : `${s[0]}${"•".repeat(Math.min(s.length - 1, 8))}`;
}
