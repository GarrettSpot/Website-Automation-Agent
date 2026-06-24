/**
 * detector.js — scan the DOM for fillable fields.
 *
 * Runs entirely inside the page (one page.evaluate) and returns, for every
 * visible input/textarea/select: a unique CSS selector, type, id, name,
 * placeholder, associated label text, and (for selects) the available options.
 * Hidden, zero-size, and submit/button-type inputs are skipped.
 */

export async function detectFields(page) {
  return page.evaluate(() => {
    const SKIP_TYPES = ["hidden", "submit", "button", "image", "reset"];

    function isVisible(el) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    }

    /** Build the shortest reliably-unique CSS selector we can. */
    function cssSelector(el) {
      if (el.id) {
        const byId = `#${CSS.escape(el.id)}`;
        if (document.querySelectorAll(byId).length === 1) return byId;
      }
      if (el.name) {
        const byName = `${el.tagName.toLowerCase()}[name="${el.name}"]`;
        if (document.querySelectorAll(byName).length === 1) return byName;
      }
      const parts = [];
      let node = el;
      while (node && node.nodeType === 1 && node !== document.body) {
        let part = node.tagName.toLowerCase();
        const parent = node.parentElement;
        if (parent) {
          const sameTag = [...parent.children].filter(
            (c) => c.tagName === node.tagName
          );
          if (sameTag.length > 1) {
            part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
          }
        }
        parts.unshift(part);
        node = node.parentElement;
      }
      return parts.join(" > ");
    }

    /** Find the human label for a field. */
    function labelFor(el) {
      if (el.id) {
        const forLabel = document.querySelector(
          `label[for="${CSS.escape(el.id)}"]`
        );
        if (forLabel) return forLabel.innerText.trim();
      }
      const wrapping = el.closest("label");
      if (wrapping) return wrapping.innerText.trim();
      const aria = el.getAttribute("aria-label");
      if (aria) return aria.trim();
      return "";
    }

    const fields = [];
    for (const el of document.querySelectorAll("input, textarea, select")) {
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute("type") || tag).toLowerCase();
      if (SKIP_TYPES.includes(type)) continue;
      if (!isVisible(el)) continue;

      const field = {
        tag,
        type,
        id: el.id || "",
        name: el.name || "",
        placeholder: el.getAttribute("placeholder") || "",
        label: labelFor(el),
        selector: cssSelector(el),
      };

      if (tag === "select") {
        field.options = [...el.options].map((o) => ({
          value: o.value,
          text: o.textContent.trim(),
        }));
      }

      fields.push(field);
    }
    return fields;
  });
}
