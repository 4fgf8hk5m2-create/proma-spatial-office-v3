#!/bin/sh
set -eu

project_root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
source_dir="$project_root/public/assets/3d/source"
optimized_dir="$project_root/public/assets/3d/optimized"
ktx_bin_dir=${PROMA_KTX_BIN_DIR:-/Users/oliviacarter/.local/opt/ktx-4.4.2/bin}

if [ -x "$ktx_bin_dir/ktx" ]; then
  PATH="$ktx_bin_dir:$PATH"
  export PATH
fi

if ! command -v ktx >/dev/null 2>&1; then
  printf '%s\n' "KTX-Software 4.4.2 is required. Set PROMA_KTX_BIN_DIR to its bin directory." >&2
  exit 1
fi

mkdir -p "$optimized_dir"

for source_file in "$source_dir"/*.glb; do
  asset_name=$(basename "$source_file")
  output_file="$optimized_dir/$asset_name"

  npx gltf-transform optimize "$source_file" "$output_file" \
    --compress meshopt \
    --flatten false \
    --join false \
    --instance false \
    --palette false \
    --prune false \
    --resample true \
    --simplify false \
    --sparse true \
    --texture-compress ktx2 \
    --texture-size 2048

  npx gltf-transform validate "$output_file" --format md
done

node "$project_root/scripts/qa/generate-asset-manifest.mjs" \
  --root public/assets/3d \
  --output public/assets/3d/3d-asset-manifest.json \
  --first-load optimized/agent_base.glb,optimized/workstation_kit.glb

printf '%s\n' "Optimized assets and SHA-256 manifest are ready in public/assets/3d."
