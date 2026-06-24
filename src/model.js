/**
 * model.js — point the OpenAI Agents SDK at Groq's OpenAI-compatible endpoint.
 *
 * The Agents SDK normally talks to OpenAI. Three calls retarget it at Groq so
 * no OpenAI account is needed:
 *
 *   1. setDefaultOpenAIClient — use an OpenAI client whose baseURL is Groq.
 *   2. setOpenAIAPI("chat_completions") — the SDK defaults to the Responses
 *      API, but Groq only serves Chat Completions. This switch is REQUIRED.
 *   3. setTracingDisabled(true) — tracing uploads to OpenAI's servers and would
 *      demand a real OpenAI key, so we turn it off.
 */

import OpenAI from "openai";
import {
  setDefaultOpenAIClient,
  setOpenAIAPI,
  setTracingDisabled,
} from "@openai/agents";
import { log } from "./logger.js";

const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";

/**
 * Wire the SDK to Groq.
 *
 * @param {object} opts
 * @param {string} opts.apiKey  - GROQ_API_KEY
 * @param {string} [opts.baseURL] - override the Groq endpoint
 * @returns {OpenAI} the configured client (handy for debugging)
 */
export function configureModel({ apiKey, baseURL = DEFAULT_BASE_URL }) {
  const client = new OpenAI({ apiKey, baseURL });

  setDefaultOpenAIClient(client);
  setOpenAIAPI("chat_completions");
  setTracingDisabled(true);

  log.info(`Model provider wired to Groq (${baseURL})`);
  return client;
}
