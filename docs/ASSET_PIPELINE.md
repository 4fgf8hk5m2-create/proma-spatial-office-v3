# Proma 3D asset pipeline

This pipeline produces a reusable low-poly source library for the Proma 3D office. The Blender file contains prototypes only. React Three Fiber owns the 10-workspace layout and creates 55 visible workstation instances while reserving the retired CEO instance IDs 1–5.

## Build

Requirements:

- Blender 5.2 LTS at `/Applications/Blender.app/Contents/MacOS/Blender`, or set `PROMA_BLENDER_BIN`.
- Python 3 for the dependency-free GLB audit.
- Khronos KTX-Software 4.4.2. This workstation uses the verified user-local
  install at `/Users/oliviacarter/.local/opt/ktx-4.4.2`; override its `bin`
  directory with `PROMA_KTX_BIN_DIR` when moving the project.

From the project root:

```sh
sh scripts/assets/build_proma_assets.sh
```

The build is deterministic at the geometry and naming level. Blender's binary serialization metadata can make the `.blend` SHA change between Blender builds, so the generated manifest is authoritative for each run.

Generated files:

```text
blender/proma_assets.blend
public/assets/3d/manifest.json
public/assets/3d/asset-audit.json
public/assets/3d/source/campus_shell.glb
public/assets/3d/source/workstation_kit.glb
public/assets/3d/source/environment_kit.glb
public/assets/3d/source/agent_base.glb
public/assets/3d/source/hero_props.glb
```

`source/*.glb` are uncompressed masters. Do not overwrite them with Meshopt, Draco or KTX2 output. Production optimization should write to `public/assets/3d/optimized/` and retain the source masters and SHA-256 manifest.

## Asset classes

| Collection / GLB | Prototype roots | Purpose |
|---|---|---|
| `campus_shell` | `ROOT_CAMPUS_SHELL` | 58×46m landscape base, 48×33.5m campus floor, ten exact 9×7.8m workspace guides, courtyard and overview anchors |
| `workstation_kit` | `ROOT_WORKSTATION_STANDARD`, `ROOT_WORKSTATION_CEO`, `ROOT_WORKSTATION_STANDARD_LOD1`, `ROOT_WORKSTATION_STANDARD_LOD2` | Standard desk/chair/computer, CEO dual-screen desk, interaction anchors and fallback LOD geometry |
| `environment_kit` | `ROOT_TREE_STANDARD`, `ROOT_STREETLIGHT_STANDARD`, `ROOT_ENVIRONMENT_KIT`, `ROOT_CITY_SILHOUETTE_STRIP` | Tree, street light, straight road tile/curbs/markings and non-explorable city silhouette strip |
| `agent_base` | `ROOT_AGENT_VISUAL`, `RIG_AGENT_BASE` | Faceless low-poly agent, named 18-bone hierarchy, foot/head/label/look anchors and seven animation clips |
| `hero_props` | `ROOT_HERO_PROPS`, `ROOT_EVIDENCE_CABINET`, `ROOT_PROMA_DISPATCH_HUB`, `ROOT_CROSS_SKILL_MEETING` | WorldMonitor wall, relationship-graph wall, evidence cabinet, Proma hub and eight-anchor meeting table |

The GLBs are asset libraries, not ready-made whole scenes. Extract or clone the semantic `ROOT_*` node needed by the runtime. For example, the CEO prototype is authored at an inspection offset; reset the cloned root position before placing it at a workspace matrix. LOD1 and LOD2 roots are parked below the inspection plane and must also be reset to `(0,0,0)` after extraction.

## Coordinate contract

- Blender source: metres, Z-up, forward `-Y`.
- glTF: metres, Y-up after Blender's standard exporter conversion.
- R3F world: Y-up. Keep the loaded asset scale at `1`.
- Agent visual origin: soles of both feet at local zero.
- Agent movement belongs to an outer R3F `AvatarRoot`; the loaded `ROOT_AGENT_VISUAL` owns local animation only.
- Workstation placement belongs to an outer R3F instance/group. Never write absolute agent positions into the character model.

The campus shell embeds these exact workspace anchors:

```text
ANCHOR_WORKSPACE_CEO          [-16.5, -10.2]
ANCHOR_WORKSPACE_SITUATION     [-5.5, -10.2]
ANCHOR_WORKSPACE_PORTRAIT       [5.5, -10.2]
ANCHOR_WORKSPACE_EXTENSION_A   [16.5, -10.2]
ANCHOR_WORKSPACE_DISPATCH      [-16.5,   0.0]
ANCHOR_WORKSPACE_OPS            [16.5,   0.0]
ANCHOR_WORKSPACE_INSTITUTION   [-16.5,  10.2]
ANCHOR_WORKSPACE_K_REPORT       [-5.5,  10.2]
ANCHOR_WORKSPACE_QA              [5.5,  10.2]
ANCHOR_WORKSPACE_EXTENSION_B    [16.5,  10.2]
```

The pairs above are Blender `[x,y]`, equivalent to R3F ground-plane `[x,z]` after glTF conversion.

## Workstation anchors

The standard workstation faces authored `-Y`: the chair is on the `+Y` side and its agent looks toward the monitor.

| Node | Blender local position | Runtime use |
|---|---:|---|
| `ANCHOR_SEAT_ROOT` | `[0, 1.18, 0]` | Avatar world root for seated poses |
| `ANCHOR_SCREEN_LOOK` | `[0, .03, 1.28]` | Head/look target |
| `ANCHOR_KEYBOARD_L` | `[-.23, .43, .88]` | Left typing-hand target |
| `ANCHOR_KEYBOARD_R` | `[.23, .43, .88]` | Right typing-hand target |
| `ANCHOR_STAND_L` | `[-1.24, 1.05, 0]` | Collision-safe standing point |
| `ANCHOR_STAND_R` | `[1.24, 1.05, 0]` | Collision-safe standing point |
| `ANCHOR_APPROACH` | `[0, 2.10, 0]` | Final A* approach waypoint |
| `ANCHOR_CAMERA_FOCUS` | `[0, .42, 1.02]` | Camera target, not camera position |

The CEO desk exposes the same semantic suffixes with an `ANCHOR_CEO_` namespace. The runtime should build anchor matrices from the loaded node hierarchy, then multiply them by the selected workstation's world matrix. This preserves direction and hand placement after a 180-degree workstation rotation.

## R3F loading pattern

```tsx
import { useGLTF } from '@react-three/drei'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'

const kit = useGLTF('/assets/3d/optimized/workstation_kit.glb')
const prototype = kit.scene.getObjectByName('ROOT_WORKSTATION_STANDARD')
const safeAgentClone = SkeletonUtils.clone(agentPrototype)
```

Clone animated agents once during setup, never in `useFrame`. The focused workspace runtime traverses the standard/CEO workstation prototypes once, creates one shared `InstancedMesh` per semantic mesh part, and maps each `instanceId` back to the six stable workstation IDs. It does not clone six GLB trees or create sixty GLB requests.

Use a skeleton-safe clone for `agent_base`. It currently uses rigid low-poly parts parented to an exported bone hierarchy rather than a single weighted `SkinnedMesh`; the API remains compatible with later weighted-mesh replacement. Clips are:

```text
Idle  Walk  Sit  Type  Talk  SitDown  StandUp
```

Each clip is authored at 30fps, has no root translation, and is exported as a separate animation. Keep world walking on `AvatarRoot` and crossfade the child rig between `Walk` and the destination pose.

## Naming and authoring rules

- Visible geometry: `LOD0_GEO_*`, `LOD1_GEO_*`, `LOD2_GEO_*`.
- Armature: `RIG_*`.
- Interaction points: `ANCHOR_*` Empty nodes.
- Reusable prototype containers: `ROOT_*` Empty nodes.
- Materials: shared `MAT_*` palette entries.
- Apply mesh scale before export. Keep prototype/root transforms deliberate and inspectable.
- Do not duplicate the 2×3 workstation template or the 55 visible final stations in Blender.
- Do not bake task data, credentials, Proma session state or WorldMonitor evidence into GLBs.

## Validation and budgets

The build performs GLB header/declared-length checks before writing the manifest, imports every GLB back into a clean Blender scene, and then runs the dependency-free manifest audit. The follow-up audit verifies:

- five expected source GLBs and their SHA-256 values;
- no Meshopt/Draco extension in uncompressed masters;
- eight standard workstation anchors;
- ten campus workspace anchors;
- named agent bones, foot anchor and seven animation clips;
- per-file node, mesh, material, animation and triangle counts;
- aggregate source GLBs below 30MiB.

Run only the audit with:

```sh
python3 scripts/assets/audit_proma_assets.py --write-report
```

Create the deployable Meshopt/KTX2 variants, validate every generated GLB with
the Khronos validator, and refresh the SHA-256 release manifest with:

```sh
npm run assets:optimize
```

The optimizer deliberately disables flattening, mesh joining, automatic GPU
instancing, pruning and simplification. Those transformations can be useful for
ordinary props, but the Proma runtime depends on named `ROOT_*`, `RIG_*` and
`ANCHOR_*` nodes. R3F performs the final workstation, tree and light instancing.
The current prototypes have no raster textures, so KTX2 is a fixed part of the
pipeline without adding texture payload to this build.

The exact generated counts and file sizes are recorded in `public/assets/3d/manifest.json` and `public/assets/3d/asset-audit.json`. The initial library is intentionally far below the full-scene 200k–300k triangle target because R3F is expected to instance these prototypes. Web integration remains responsible for draw-call measurement, distance-based LOD, dynamic-screen limits and shadow policy.

For release optimization, prefer Meshopt for geometry and KTX2 for textures. Validate optimized GLBs independently with Khronos glTF Validator, compare them visually against source masters, and update a separate optimized-asset manifest rather than mutating this source manifest.
