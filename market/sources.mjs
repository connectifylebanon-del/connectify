/* Public catalog endpoints already used by each store's own shop.
   The canonical list lives in supabase/functions/_shared/market-sources.mjs so Edge Function
   bundles never import from outside supabase/functions. */

export {SOURCES} from "../supabase/functions/_shared/market-sources.mjs";
