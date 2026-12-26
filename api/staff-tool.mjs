/* The staff price tool, for signed-in staff only. The browser sends its Supabase sign-in; Supabase itself says whether that person is on the staff list.
   Both values below are public (every page carries them): they open nothing without a staff sign-in. */
import fs from "node:fs";
const DB = "https://yxkzjwcmmtiljakttyfh.supabase.co", KEY = "sb_publishable_xI4ClmxtlUFNqINxKFq2hA_QyMqbjSq";
const TOOL = fs.readFileSync(new URL("./_staff-tool.json", import.meta.url), "utf8");
export async function isStaff(token, ask = fetch) {
  const r = await ask(DB + "/rest/v1/rpc/is_staff", {method: "POST", headers: {apikey: KEY, authorization: "Bearer " + token, "content-type": "application/json"}, body: "{}", signal: AbortSignal.timeout(8000)});
  if (r.status === 401 || r.status === 403) return false;
  if (!r.ok) throw new Error("staff check answered " + r.status);
  return await r.json() === true;
}
export default async function handler(req, res) {
  const say = (status, body, type) => { res.statusCode = status; res.setHeader("content-type", (type || "text/plain") + "; charset=utf-8"); res.end(body); };
  res.setHeader("cache-control", "private, no-store"); res.setHeader("x-robots-tag", "noindex"); res.setHeader("vary", "authorization");
  if (req.method !== "GET") return say(405, "Not allowed");
  const token = (String(req.headers.authorization || "").match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/) || [])[1];
  if (!token) return say(401, "Sign in first");
  try { if (!await isStaff(token)) return say(403, "Staff only"); } catch (e) { console.error(e); return say(503, "Couldn't check the sign-in. Try again."); }
  say(200, TOOL, "application/json");
}
