#!/bin/bash
# Deploy market-check to the Connectify staging project only.
# Sign in first with: npx supabase login
# Do not pass a project ref. The scheduler secret is set by the owner in the dashboard
# (see supabase/staging/NIGHTLY-SCAN.md); this script never sets one.
set -euo pipefail
cd "$(dirname "$0")/../.."
REF="akgilfixljswqljmedmg"
PROD="yxkzjwcmmtiljakttyfh"
if [ "$#" -ne 0 ]; then
  echo "refusing extra arguments; this script deploys only ${REF}" >&2
  exit 1
fi
if printf '%s\n' "${SUPABASE_PROJECT_REF:-}" "${SUPABASE_URL:-}" "${SUPABASE_DB_URL:-}" | grep -q "${PROD}"; then
  echo "refusing production project" >&2
  exit 1
fi
# --no-verify-jwt: the scheduled call from the database (pg_net) carries the scheduler secret, not a
# user JWT, so the gateway check must be off. The function checks every caller itself.
exec npx --yes supabase@2.122.0 functions deploy market-check --project-ref "${REF}" --no-verify-jwt --use-api
