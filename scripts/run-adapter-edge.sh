#!/bin/sh
set -eu
cd /Users/oliviacarter/Documents/Codex/2026-08-03/jie-y/work/proma-spatial-office-v3
export ADAPTER_EDGE_HOSTS="${ADAPTER_EDGE_HOSTS:-127.0.0.1,100.127.250.123,fd7a:115c:a1e0::6601:fad8}"
exec /Users/oliviacarter/.hermes/node/bin/node server/adapter/edge.mjs
