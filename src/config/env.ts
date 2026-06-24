/**
 * Environment Configuration
 *
 * Loads and validates all environment variables using Zod.
 * Provides a typed, immutable config object for the entire application.
 */

import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  /** Gemini API key — required for AI reasoning */
  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required"),

  /** Gemini model identifier */
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),

  /** Run browser in headless mode (no visible window) */
  HEADLESS: z
    .string()
    .default("false")
    .transform((v) => v === "true"),

  /** Target URL to automate */
  TARGET_URL: z.string().default(""),

  /** Maximum number of agent steps before termination */
  MAX_STEPS: z
    .string()
    .default("20")
    .transform((v) => parseInt(v, 10)),

  /** Number of retries per failed action */
  RETRY_COUNT: z
    .string()
    .default("3")
    .transform((v) => parseInt(v, 10)),
});

export type AppConfig = z.infer<typeof envSchema>;

/**
 * Parse and validate environment variables.
 * Throws a detailed error if required variables are missing.
 */
function loadConfig(): AppConfig {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues
      .map((issue) => `  • ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    console.error(
      `\n❌ Environment configuration error:\n${errors}\n\nPlease check your .env file.\n`
    );
    process.exit(1);
  }

  return Object.freeze(result.data);
}

/** Application configuration — validated and immutable */
export const config = loadConfig();
