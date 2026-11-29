// Staff-only manual competitor check.
// This is not the staging market-check function. It does not insert observations,
// runs, decisions, or selling prices, and it does not read the service role key.
// Optional secret MARKET_QUOTES_ALLOWED_ORIGINS: extra browser origins, comma separated.
// The production storefront origin is always allowed.
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {DEFAULT_ALLOWED_ORIGINS, handleManualQuotes} from "../_shared/market-quotes.mjs";

const extraOrigins = (Deno.env.get("MARKET_QUOTES_ALLOWED_ORIGINS") || "")
  .split(",")
  .map((value) => value.trim())
  .filter((value) => /^https:\/\/[a-z0-9.-]+$/i.test(value));
const allowedOrigins = [...DEFAULT_ALLOWED_ORIGINS, ...extraOrigins];

Deno.serve((req) => {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  return handleManualQuotes(req, {
    allowedOrigins,
    now: () => new Date().toISOString(),
    verifyStaff: async (token: string) => {
      if (!url || !anon) return "unavailable";
      const client = createClient(url, anon, {
        global: {headers: {authorization: "Bearer " + token}},
        auth: {persistSession: false, autoRefreshToken: false}
      });
      const {data, error} = await client.rpc("is_staff");
      if (error) {
        const message = String(error.message || "");
        const code = String(error.code || "");
        if (code === "PGRST301" || code === "PGRST303" || /jwt|jws|unauthorized|invalid token/i.test(message)) return "invalid";
        return "unavailable";
      }
      return data === true;
    }
  });
});
