/* Shared test environment: repository root, Chrome binary, and Playwright loader.
   Defaults work on any machine. CHROME_PATH and PLAYWRIGHT_PATH can override them. */
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function firstExisting(list) {
  return list.find(item => item && fs.existsSync(item));
}

/* undefined lets Playwright use its own installed Chromium. */
export const CHROME = firstExisting([process.env.CHROME_PATH, "/usr/bin/google-chrome"]);

const LEGACY_PLAYWRIGHT = "/home/ubuntu/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.js";

export function loadPlaywright() {
  const local = createRequire(path.join(ROOT, "package.json"));
  try {
    return local(process.env.PLAYWRIGHT_PATH || "playwright");
  } catch (error) {
    if (fs.existsSync(LEGACY_PLAYWRIGHT)) return createRequire(import.meta.url)(LEGACY_PLAYWRIGHT);
    throw error;
  }
}

export function playwrightRequire(name) {
  if (name !== "playwright") throw new Error("playwrightRequire only loads playwright");
  return loadPlaywright();
}
