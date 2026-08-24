# Agent v51 release gate

Agent v51 replaces the current rigid-part prototype only after the Blender
candidate and both staged GLBs pass review. The staging workflow never writes to
`public/assets/3d`, so visual approval and production promotion remain separate.

## Locked visual source

The accepted lifecycle source is the Blender backup below, not the later-edited
file with the `.blend` extension:

```text
blender/proma_campus_reference_v50_avery_lifecycle.blend1
a0664f554d4e312ca357608e5a5dc9ca634e5623e5dd7219751f4318dc99cd54
```

`scripts/assets/v51/agent-v51-contract.json` records this lock. The staging
driver re-hashes it and stops before copying a candidate when the value differs.

## Formal GLB contract

- One scene-root `ROOT_AGENT_VISUAL`; R3F owns world motion in its outer
  `AvatarRoot` group.
- One `RIG_AGENT_BASE` and one main weighted `SkinnedMesh`; no rigid character
  parts.
- The 18 required named bones, including `chest`, with at most 32 deform bones.
- At most two referenced materials and two primitives/draw calls per avatar.
  `MAT_VIOLET` remains the department-color accent recognized by the runtime.
- Target range 8k–12k triangles and a 2 MiB agent-file ceiling.
- Exact clips: `Idle`, `Walk`, `Sit`, `Type`, `Talk`, `SitDown`, `StandUp`.
  Stable clips repeat; `StandUp` and `SitDown` are one-shot and clamped.
- No animation channel on `ROOT_AGENT_VISUAL` or `RIG_AGENT_BASE`; root-bone
  translation drift must stay within 1 cm. Repeating clip endpoints must close
  within 0.001 in their authored transform components.
- The optimized candidate must require Meshopt. If textures exist, every texture
  must use KTX2/BasisU. An untextured two-material character satisfies the KTX2
  rule without adding an empty texture payload.
- At 24 fully animated agents, the character geometry contributes no more than
  48 draw calls before shadows and the rest of the campus are counted.

## Isolated staging

Export the candidate outside `public/assets`, then run:

```sh
npm run assets:agent:v51:stage -- staging/agent-v51/incoming/agent_base.glb
```

Each run writes to `staging/agent-v51/runs/<UTC timestamp>/`:

```text
source/agent_base.glb
optimized/agent_base.glb
reports/source-contract.json
reports/source-validator.md
reports/source-three-runtime.json
reports/optimized-contract.json
reports/optimized-validator.md
reports/runtime-clone-smoke.json
reports/optimized-three-runtime.json
manifest.json
```

The source contract is checked before optimization. `gltf-transform optimize`
then creates Meshopt geometry and KTX2 textures without flattening, joining,
instancing, pruning or simplifying semantic nodes. Khronos Validator and the
contract gate run on the resulting web asset, and the run receives its own
SHA-256 manifest.
The final staging step parses the optimized GLB with Three.js and its Meshopt
decoder, skeleton-safe clones it 24 times, verifies distinct skeleton and bone
objects, creates 24 independent mixers, and exercises both repeating and clamped
one-shot actions.
The independent Three.js QA gate runs against both the source and optimized GLB;
it additionally validates weight sums, joint indices, inverse bind matrices,
dense 30fps foot bounds, clip transition boundaries and clone isolation. A gate
failure still leaves its JSON report in the timestamped run for repair work.

## Current R3F readiness

`src/components/scene/BlenderAssets.tsx` already provides the required runtime
separation:

- `SkeletonUtils.clone()` creates a skeleton-safe clone for every mounted agent;
- each clone creates and disposes its own `AnimationMixer`;
- the mixer crossfades actions, repeats stable clips, and clamps transition clips;
- world position/yaw live on `AvatarRoot`/`CharacterVisual`, outside the rig;
- Drei `useGLTF` supplies Meshopt decoding by default;
- the high-quality preset caps fully animated agents at 24, while distant agents
  remain shared procedural LOD instances.

No R3F source change is needed if v51 preserves the semantic root, rig, anchors,
clip names and `MAT_VIOLET`. If v51 introduces raster textures, production
activation must additionally configure a `KTX2Loader` with a hosted transcoder
path before switching the URL.

## Promotion gate

Do not replace either production `agent_base.glb` or either production manifest
until all of the following are true:

1. Blender visual review is approved.
2. Both contract JSON reports have `ok: true`.
3. Both Khronos Validator reports contain zero errors.
4. Source/optimized SHA-256 values are recorded and the optimized asset is
   visually compared with the source.
5. A 24-clone browser run confirms independent mixers, correct crossfades,
   grounded feet and the campus draw-call hard limit.

Production promotion is intentionally not automated in this phase.
