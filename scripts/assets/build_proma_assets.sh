#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
BLENDER_BIN=${PROMA_BLENDER_BIN:-/Applications/Blender.app/Contents/MacOS/Blender}

if [ ! -x "$BLENDER_BIN" ]; then
  echo "Blender executable not found: $BLENDER_BIN" >&2
  exit 1
fi

"$BLENDER_BIN" --background \
  --python "$PROJECT_ROOT/blender/generate_proma_assets.py" \
  -- --project-root "$PROJECT_ROOT"

"$BLENDER_BIN" --background \
  --python "$PROJECT_ROOT/scripts/assets/blender_import_smoke.py" \
  -- --project-root "$PROJECT_ROOT"

python3 "$PROJECT_ROOT/scripts/assets/audit_proma_assets.py" \
  --project-root "$PROJECT_ROOT" \
  --write-report
