/**
 * Structured Logging
 *
 * Pino-based logger with:
 *  - JSON output to logs/ directory (for machine consumption)
 *  - Pretty-printed console output (for human readability)
 *  - Child loggers per module for easy filtering
 */

import pino from "pino";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

// Ensure logs directory exists
const logsDir = join(process.cwd(), "logs");
mkdirSync(logsDir, { recursive: true });

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const logFile = join(logsDir, `agent-${timestamp}.log`);

/**
 * Root logger instance.
 *
 * Outputs to both a JSON log file and pretty-printed console.
 * Each module should create a child logger via `logger.child({ module: "name" })`.
 */
export const logger = pino(
  {
    level: "debug",
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level(label: string) {
        return { level: label.toUpperCase() };
      },
    },
  },
  pino.transport({
    targets: [
      // Pretty console output
      {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "HH:MM:ss",
          ignore: "pid,hostname",
        },
        level: "debug",
      },
      // JSON file output
      {
        target: "pino/file",
        options: { destination: logFile },
        level: "debug",
      },
    ],
  })
);

// ── Module-scoped child loggers ──────────────────────────

/** Logger for the Agent orchestrator */
export const agentLogger = logger.child({ module: "agent" });

/** Logger for browser tool operations */
export const toolLogger = logger.child({ module: "tools" });

/** Logger for Gemini AI interactions */
export const aiLogger = logger.child({ module: "gemini" });

/** Logger for vision / screenshot analysis */
export const visionLogger = logger.child({ module: "vision" });

/** Logger for the Planner / element detection */
export const plannerLogger = logger.child({ module: "planner" });

logger.info({ logFile }, "Logger initialized — writing to file");
