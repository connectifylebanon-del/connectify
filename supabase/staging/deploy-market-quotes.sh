#!/bin/bash
# Deploy the read-only market-quotes function to the Connectify STAGING project only.
# Run only after the deploy was separately approved. Sign in first with: npx supabase login
# It refuses arguments, refuses any production reference in the environment, and needs
# CONNECTIFY_APPROVED_STAGING_DEPLOY=market-quotes so it cannot run by accident.
# It keeps the platform JWT check on (no --no-verify-jwt) and sets no secrets.
set -euo pipefail
cd "$(dirname "$0")/../.."
REF="akgilfixljswqljmedmg"
PROD="yxkzjwcmmtiljakttyfh"
CLI="supabase@2.122.0"
if [ "$#" -ne 0 ]; then
  echo "refusing extra arguments; this script deploys only market-quotes to ${REF}" >&2
  exit 1
fi
if printf '%s\n' "${SUPABASE_PROJECT_REF:-}" "${SUPABASE_URL:-}" "${SUPABASE_DB_URL:-}" "${STAGING_SUPABASE_URL:-}" | grep -q "${PROD}"; then
  echo "refusing production project" >&2
  exit 1
fi
if [ "${CONNECTIFY_APPROVED_STAGING_DEPLOY:-}" != "market-quotes" ]; then
  echo "refusing: set CONNECTIFY_APPROVED_STAGING_DEPLOY=market-quotes after the deploy is approved" >&2
  exit 1
fi
exec npx --yes "${CLI}" functions deploy market-quotes --project-ref "${REF}" --use-api
