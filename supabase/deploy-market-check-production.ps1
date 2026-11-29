# Deploy market-check (the scan-only competitor collector) to the LIVE Connectify project.
# Owner decision (Nov 2026): automatic scans run on the live project, scan only.
#
# PowerShell, from the Connectify repo folder:
#   npx supabase@2.122.0 login
#   powershell -ExecutionPolicy Bypass -File supabase\deploy-market-check-production.ps1
#
# It deploys ONLY market-check, ONLY to yxkzjwcmmtiljakttyfh, and takes no arguments.
# It never sets a secret. MARKET_SCHEDULER_SECRET is set by the owner in the dashboard
# (see supabase/SCAN-SETUP.md).
#
# --no-verify-jwt: the scheduled call from the database (pg_net) carries the scheduler secret,
# not a user JWT, and this project uses the new sb_publishable / sb_secret keys, which are not
# JWTs. The function checks every caller itself: the scheduler secret, or a signed-in staff user.
# --use-api: bundles on Supabase's side, so Docker is not needed on this computer.

$ErrorActionPreference = "Stop"
if ($args.Count -ne 0) {
  Write-Error "refusing extra arguments; this script deploys only market-check to yxkzjwcmmtiljakttyfh"
  exit 1
}
Set-Location (Join-Path $PSScriptRoot "..")
npx --yes supabase@2.122.0 functions deploy market-check --project-ref yxkzjwcmmtiljakttyfh --no-verify-jwt --use-api
exit $LASTEXITCODE
