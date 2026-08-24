#!/bin/sh
set -eu

proma_v51_project_root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
proma_v51_contract="$proma_v51_project_root/scripts/assets/v51/agent-v51-contract.json"
proma_v51_candidate=${1:-"$proma_v51_project_root/staging/agent-v51/incoming/agent_base.glb"}
proma_v51_run_id=${PROMA_AGENT_V51_RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}
proma_v51_run_root="$proma_v51_project_root/staging/agent-v51/runs/$proma_v51_run_id"
proma_v51_ktx_bin_dir=${PROMA_KTX_BIN_DIR:-/Users/oliviacarter/.local/opt/ktx-4.4.2/bin}

case "$proma_v51_candidate" in
  /*) ;;
  *) proma_v51_candidate="$proma_v51_project_root/$proma_v51_candidate" ;;
esac

proma_v51_locked_rel=$(node -e 'const c=require(process.argv[1]); process.stdout.write(c.sourceBlend.path)' "$proma_v51_contract")
proma_v51_expected_sha=$(node -e 'const c=require(process.argv[1]); process.stdout.write(c.sourceBlend.sha256)' "$proma_v51_contract")
proma_v51_locked_blend="$proma_v51_project_root/$proma_v51_locked_rel"

if [ ! -f "$proma_v51_locked_blend" ]; then
  printf '%s\n' "Locked v50 source is missing: $proma_v51_locked_blend" >&2
  exit 1
fi
proma_v51_actual_sha=$(shasum -a 256 "$proma_v51_locked_blend" | awk '{print $1}')
if [ "$proma_v51_actual_sha" != "$proma_v51_expected_sha" ]; then
  printf '%s\n' "Locked source hash mismatch. Refusing to stage v51." >&2
  printf '%s\n' "Expected: $proma_v51_expected_sha" >&2
  printf '%s\n' "Actual:   $proma_v51_actual_sha" >&2
  exit 1
fi

if [ ! -f "$proma_v51_candidate" ]; then
  printf '%s\n' "Candidate GLB is missing: $proma_v51_candidate" >&2
  printf '%s\n' "Export the approved v51 candidate outside public/assets, then pass its path as argument 1." >&2
  exit 1
fi

if [ -x "$proma_v51_ktx_bin_dir/ktx" ]; then
  PATH="$proma_v51_ktx_bin_dir:$PATH"
  export PATH
fi
if ! command -v ktx >/dev/null 2>&1; then
  printf '%s\n' "KTX-Software 4.4.2 is required. Set PROMA_KTX_BIN_DIR to its bin directory." >&2
  exit 1
fi

mkdir -p "$proma_v51_run_root/source" "$proma_v51_run_root/optimized" "$proma_v51_run_root/reports"
cp "$proma_v51_candidate" "$proma_v51_run_root/source/agent_base.glb"

cd "$proma_v51_project_root"
node scripts/assets/v51/preflight-agent-glb.mjs \
  --input "staging/agent-v51/runs/$proma_v51_run_id/source/agent_base.glb" \
  --profile source \
  --report "staging/agent-v51/runs/$proma_v51_run_id/reports/source-contract.json"

npx gltf-transform validate "$proma_v51_run_root/source/agent_base.glb" --format md \
  > "$proma_v51_run_root/reports/source-validator.md"

node scripts/qa/audit-agent-v51-runtime.mjs \
  --input "staging/agent-v51/runs/$proma_v51_run_id/source/agent_base.glb" \
  --report "staging/agent-v51/runs/$proma_v51_run_id/reports/source-three-runtime.json"

npx gltf-transform optimize \
  "$proma_v51_run_root/source/agent_base.glb" \
  "$proma_v51_run_root/optimized/agent_base.glb" \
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

npx gltf-transform validate "$proma_v51_run_root/optimized/agent_base.glb" --format md \
  > "$proma_v51_run_root/reports/optimized-validator.md"

node scripts/assets/v51/preflight-agent-glb.mjs \
  --input "staging/agent-v51/runs/$proma_v51_run_id/optimized/agent_base.glb" \
  --profile optimized \
  --report "staging/agent-v51/runs/$proma_v51_run_id/reports/optimized-contract.json"

node scripts/assets/v51/runtime-clone-smoke.mjs \
  --input "staging/agent-v51/runs/$proma_v51_run_id/optimized/agent_base.glb" \
  --report "staging/agent-v51/runs/$proma_v51_run_id/reports/runtime-clone-smoke.json"

node scripts/qa/audit-agent-v51-runtime.mjs \
  --input "staging/agent-v51/runs/$proma_v51_run_id/optimized/agent_base.glb" \
  --report "staging/agent-v51/runs/$proma_v51_run_id/reports/optimized-three-runtime.json"

node scripts/qa/generate-asset-manifest.mjs \
  --root "staging/agent-v51/runs/$proma_v51_run_id" \
  --output "staging/agent-v51/runs/$proma_v51_run_id/manifest.json" \
  --first-load optimized/agent_base.glb

printf '%s\n' "v51 staging gate passed: $proma_v51_run_root"
printf '%s\n' "Production GLBs and manifests were not modified."
