#!/bin/sh
set -eu
cd /Users/oliviacarter/Documents/Codex/2026-08-03/jie-y/work/proma-spatial-office-v3
export HERMES_HOME="${HERMES_HOME:-/Users/oliviacarter/.hermes}"
export ADAPTER_ALLOW_CLOUDFLARE="${ADAPTER_ALLOW_CLOUDFLARE:-1}"
export ADAPTER_ALLOW_TAILSCALE="${ADAPTER_ALLOW_TAILSCALE:-1}"
export ADAPTER_ALLOWED_ORIGINS="${ADAPTER_ALLOWED_ORIGINS:-https://oliviamac-mini.tail317776.ts.net,http://oliviamac-mini.tail317776.ts.net:8790,http://[fd7a:115c:a1e0::6601:fad8]:8790}"
export ADAPTER_EDGE_HOSTS="${ADAPTER_EDGE_HOSTS:-127.0.0.1,100.127.250.123}"
exec /Users/oliviacarter/.hermes/node/bin/node --experimental-sqlite server/adapter/bff.mjs
