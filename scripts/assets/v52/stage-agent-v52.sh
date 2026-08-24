#!/bin/sh
set -eu

proma_v52_project_root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
proma_v52_contract="$proma_v52_project_root/scripts/assets/v52/agent-v52-contract.json"
proma_v52_candidate=${1:-"$proma_v52_project_root/staging/agent-v52/incoming/agent_base.glb"}
proma_v52_run_id=${PROMA_AGENT_V52_RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}
proma_v52_run_root="$proma_v52_project_root/staging/agent-v52/runs/$proma_v52_run_id"
proma_v52_ktx_bin_dir=${PROMA_KTX_BIN_DIR:-/Users/oliviacarter/.local/opt/ktx-4.4.2/bin}

case "$proma_v52_candidate" in
  /*) ;;
  *) proma_v52_candidate="$proma_v52_project_root/$proma_v52_candidate" ;;
esac

proma_v52_locked_rel=$(node -e 'const c=require(process.argv[1]); process.stdout.write(c.sourceBlend.path)' "$proma_v52_contract")
proma_v52_expected_sha=$(node -e 'const c=require(process.argv[1]); process.stdout.write(c.sourceBlend.sha256)' "$proma_v52_contract")
proma_v52_locked_blend="$proma_v52_project_root/$proma_v52_locked_rel"
proma_v52_origin_rel=$(node -e 'const c=require(process.argv[1]); process.stdout.write(c.immutableOrigin.path)' "$proma_v52_contract")
proma_v52_origin_sha=$(node -e 'const c=require(process.argv[1]); process.stdout.write(c.immutableOrigin.sha256)' "$proma_v52_contract")

for pair in "$proma_v52_locked_blend:$proma_v52_expected_sha" "$proma_v52_project_root/$proma_v52_origin_rel:$proma_v52_origin_sha"; do
  proma_v52_file=${pair%:*}
  proma_v52_sha=${pair##*:}
  if [ ! -f "$proma_v52_file" ]; then
    printf '%s\n' "Locked source is missing: $proma_v52_file" >&2
    exit 1
  fi
  proma_v52_actual=$(shasum -a 256 "$proma_v52_file" | awk '{print $1}')
  if [ "$proma_v52_actual" != "$proma_v52_sha" ]; then
    printf '%s\n' "Locked source hash mismatch: $proma_v52_file" >&2
    printf '%s\n' "Expected: $proma_v52_sha" >&2
    printf '%s\n' "Actual:   $proma_v52_actual" >&2
    exit 1
  fi
done

if [ ! -f "$proma_v52_candidate" ]; then
  printf '%s\n' "Candidate GLB is missing: $proma_v52_candidate" >&2
  exit 1
fi

if [ -x "$proma_v52_ktx_bin_dir/ktx" ]; then
  PATH="$proma_v52_ktx_bin_dir:$PATH"
  export PATH
fi
if ! command -v ktx >/dev/null 2>&1; then
  printf '%s\n' "KTX-Software 4.4.2 is required. Set PROMA_KTX_BIN_DIR to its bin directory." >&2
  exit 1
fi

mkdir -p "$proma_v52_run_root/source" "$proma_v52_run_root/optimized" "$proma_v52_run_root/reports"
cp "$proma_v52_candidate" "$proma_v52_run_root/source/agent_base.glb"

cd "$proma_v52_project_root"
node scripts/assets/v51/preflight-agent-glb.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/source/agent_base.glb" \
  --contract "scripts/assets/v52/agent-v52-contract.json" \
  --profile source \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/source-contract.json"

npx gltf-transform validate "$proma_v52_run_root/source/agent_base.glb" --format md \
  > "$proma_v52_run_root/reports/source-validator.md"

node scripts/assets/v52/audit-accent-mask.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/source/agent_base.glb" \
  --profile source \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/source-accent-mask.json"

node scripts/qa/audit-agent-v51-runtime.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/source/agent_base.glb" \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/source-three-runtime.json"

npx gltf-transform optimize \
  "$proma_v52_run_root/source/agent_base.glb" \
  "$proma_v52_run_root/optimized/agent_base.glb" \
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

npx gltf-transform validate "$proma_v52_run_root/optimized/agent_base.glb" --format md \
  > "$proma_v52_run_root/reports/optimized-validator.md"

node scripts/assets/v51/preflight-agent-glb.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/optimized/agent_base.glb" \
  --contract "scripts/assets/v52/agent-v52-contract.json" \
  --profile optimized \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/optimized-contract.json"

node scripts/assets/v52/audit-accent-mask.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/optimized/agent_base.glb" \
  --profile optimized \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/optimized-accent-mask.json"

node scripts/assets/v51/runtime-clone-smoke.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/optimized/agent_base.glb" \
  --contract "scripts/assets/v52/agent-v52-contract.json" \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/runtime-clone-smoke.json"

node scripts/qa/audit-agent-v51-runtime.mjs \
  --input "staging/agent-v52/runs/$proma_v52_run_id/optimized/agent_base.glb" \
  --report "staging/agent-v52/runs/$proma_v52_run_id/reports/optimized-three-runtime.json"

node scripts/qa/generate-asset-manifest.mjs \
  --root "staging/agent-v52/runs/$proma_v52_run_id" \
  --output "staging/agent-v52/runs/$proma_v52_run_id/manifest.json" \
  --first-load optimized/agent_base.glb

printf '%s\n' "v52 staging gate passed: $proma_v52_run_root"
printf '%s\n' "Production GLBs, campus GLBs, and v51 sources were not modified."
