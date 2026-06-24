/**
 * Tools — Barrel Export & Registry
 *
 * Re-exports all browser automation tools and provides a
 * centralized registry for the agent to dispatch actions.
 */

export { openBrowser, type OpenBrowserInput, type OpenBrowserResult } from "./openBrowser.js";
export { navigateToUrl, type NavigateInput, type NavigateResult } from "./navigateToUrl.js";
export { takeScreenshot, type ScreenshotInput, type ScreenshotResult } from "./takeScreenshot.js";
export { clickOnScreen, type ClickInput } from "./clickOnScreen.js";
export { sendKeys, type SendKeysInput } from "./sendKeys.js";
export { scroll, type ScrollInput } from "./scroll.js";
export { doubleClick, type DoubleClickInput } from "./doubleClick.js";

/**
 * Map of action names (as returned by Gemini) to human-readable descriptions.
 * Used for logging and validation.
 */
export const TOOL_DESCRIPTIONS: Record<string, string> = {
  click: "Click at coordinates (x, y)",
  type: "Type text into the focused element",
  scroll: "Scroll the page vertically",
  double_click: "Double-click at coordinates (x, y)",
  navigate: "Navigate to a URL",
  done: "Task is complete",
};
