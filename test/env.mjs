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

/* The test servers stand in for api/staff-tool.mjs: the page gets the packed price tool. Who may have it is tested in test/night2/B1. */
export function staffTool(req, res) {
  if (new URL(req.url, "http://127.0.0.1").pathname !== "/api/staff-tool") return false;
  res.writeHead(200, {"content-type": "application/json; charset=utf-8"}); res.end(fs.readFileSync(path.join(ROOT, "api/_staff-tool.json"))); return true;
}
