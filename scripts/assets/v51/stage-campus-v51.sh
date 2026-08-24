#!/bin/sh
set -eu

proma_campus_project_root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
proma_campus_blender=${PROMA_BLENDER_BIN:-/Applications/Blender.app/Contents/MacOS/Blender}
proma_campus_run_id=${PROMA_CAMPUS_V51_RUN_ID:-20260819T060000Z}
proma_campus_run_root="$proma_campus_project_root/staging/campus-v51/runs/$proma_campus_run_id"
proma_campus_source_blend="$proma_campus_project_root/blender/proma_campus_reference_v51_agent_base_candidate.blend"
proma_campus_source_sha=94f3bef5aeb2af6f4ea1e4f77991f4abfaf8329c941b633bfad8fb7c4579a2c0
proma_campus_ktx_bin_dir=${PROMA_KTX_BIN_DIR:-/Users/oliviacarter/.local/opt/ktx-4.4.2/bin}
proma_campus_repro_root=$(mktemp -d "${TMPDIR:-/tmp}/proma-campus-v51-repro.XXXXXX")
trap 'rm -rf "$proma_campus_repro_root"' EXIT

if [ ! -x "$proma_campus_blender" ]; then
  printf '%s\n' "Blender executable not found: $proma_campus_blender" >&2
  exit 1
fi
if [ ! -f "$proma_campus_source_blend" ]; then
  printf '%s\n' "Approved v51 source is missing: $proma_campus_source_blend" >&2
  exit 1
fi

proma_campus_actual_sha=$(shasum -a 256 "$proma_campus_source_blend" | awk '{print $1}')
if [ "$proma_campus_actual_sha" != "$proma_campus_source_sha" ]; then
  printf '%s\n' "Approved v51 source hash mismatch. Refusing static campus export." >&2
  printf '%s\n' "Expected: $proma_campus_source_sha" >&2
  printf '%s\n' "Actual:   $proma_campus_actual_sha" >&2
  exit 1
fi

if [ -x "$proma_campus_ktx_bin_dir/ktx" ]; then
  PATH="$proma_campus_ktx_bin_dir:$PATH"
  export PATH
fi
if ! command -v ktx >/dev/null 2>&1; then
  printf '%s\n' "KTX-Software 4.4.2 is required. Set PROMA_KTX_BIN_DIR to its bin directory." >&2
  exit 1
fi

mkdir -p \
  "$proma_campus_run_root/source" \
  "$proma_campus_run_root/optimized" \
  "$proma_campus_run_root/reports"

"$proma_campus_blender" --background \
  "$proma_campus_source_blend" \
  --python "$proma_campus_project_root/blender/export_campus_static_v51_glb.py" \
  -- \
  --project-root "$proma_campus_project_root" \
  --output-dir "$proma_campus_run_root/source" \
  --report "$proma_campus_run_root/reports/blender-export.json"

for proma_campus_expected in \
  campus_environment.glb \
  workstation_furniture_kit.glb \
  department_hero_props.glb \
  ../reports/blender-export.json
do
  if [ ! -f "$proma_campus_run_root/source/$proma_campus_expected" ]; then
    printf '%s\n' "Blender export did not produce $proma_campus_expected" >&2
    exit 1
  fi
done

# A second clean Blender process must produce byte-identical source GLBs.
"$proma_campus_blender" --background \
  "$proma_campus_source_blend" \
  --python "$proma_campus_project_root/blender/export_campus_static_v51_glb.py" \
  -- \
  --project-root "$proma_campus_project_root" \
  --output-dir "$proma_campus_repro_root/source" \
  --report "$proma_campus_repro_root/blender-export.json"

node "$proma_campus_project_root/scripts/assets/v51/verify-campus-repro.mjs" \
  --expected "$proma_campus_run_root/source" \
  --candidate "$proma_campus_repro_root/source" \
  --output "staging/campus-v51/runs/$proma_campus_run_id/reports/reproducibility.json"

cd "$proma_campus_project_root"

for proma_campus_asset in \
  campus_environment \
  workstation_furniture_kit \
  department_hero_props
do
  proma_campus_instance=true
  if [ "$proma_campus_asset" = "workstation_furniture_kit" ]; then
    # Cross-prototype GPU instancing hoists chair parts outside their semantic
    # prototype roots, so R3F cannot clone a complete workstation reliably.
    proma_campus_instance=false
  fi

  npx gltf-transform validate \
    "$proma_campus_run_root/source/$proma_campus_asset.glb" \
    --format md \
    > "$proma_campus_run_root/reports/source-$proma_campus_asset-validator.md"

  npx gltf-transform optimize \
    "$proma_campus_run_root/source/$proma_campus_asset.glb" \
    "$proma_campus_run_root/optimized/$proma_campus_asset.glb" \
    --compress meshopt \
    --flatten false \
    --join true \
    --instance "$proma_campus_instance" \
    --palette false \
    --prune false \
    --resample false \
    --simplify false \
    --sparse true \
    --texture-compress ktx2 \
    --texture-size 2048

  node scripts/assets/v51/restore-campus-static-semantics.mjs \
    --asset "$proma_campus_asset" \
    --source "staging/campus-v51/runs/$proma_campus_run_id/source/$proma_campus_asset.glb" \
    --optimized "staging/campus-v51/runs/$proma_campus_run_id/optimized/$proma_campus_asset.glb" \
    --report "staging/campus-v51/runs/$proma_campus_run_id/reports/optimized-$proma_campus_asset-semantic-restore.json"

  npx gltf-transform validate \
    "$proma_campus_run_root/optimized/$proma_campus_asset.glb" \
    --format md \
    > "$proma_campus_run_root/reports/optimized-$proma_campus_asset-validator.md"
done

node scripts/assets/v51/audit-campus-v51.mjs \
  --root "staging/campus-v51/runs/$proma_campus_run_id" \
  --report reports/asset-contract.json \
  --output manifest.json

node scripts/qa/generate-asset-manifest.mjs \
  --root "staging/campus-v51/runs/$proma_campus_run_id" \
  --output "staging/campus-v51/runs/$proma_campus_run_id/3d-asset-manifest.json" \
  --first-load optimized/campus_environment.glb,optimized/workstation_furniture_kit.glb

printf '%s\n' "Static campus v51 staging gate passed: $proma_campus_run_root"
printf '%s\n' "Production public/assets was not modified."
