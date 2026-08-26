#!/bin/sh
set -eu
export PATH="$HOME/.local/bin:$PATH"
exec /Users/oliviacarter/.local/bin/cloudflared tunnel \
  --no-autoupdate \
  --protocol http2 \
  --url http://127.0.0.1:8790
