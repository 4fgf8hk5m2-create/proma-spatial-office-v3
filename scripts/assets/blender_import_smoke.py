"""Blender-side smoke import for all generated Proma GLB masters."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy


def options() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", type=Path, required=True)
    return parser.parse_args(argv)


def clear_objects() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)


def main() -> None:
    project_root = options().project_root.expanduser().resolve()
    manifest = json.loads((project_root / "public/assets/3d/manifest.json").read_text(encoding="utf-8"))
    records = []
    for item in manifest["assets"]:
        clear_objects()
        path = project_root / item["source_file"]
        bpy.ops.import_scene.gltf(filepath=str(path))
        meshes = sum(obj.type == "MESH" for obj in bpy.context.scene.objects)
        armatures = sum(obj.type == "ARMATURE" for obj in bpy.context.scene.objects)
        if meshes == 0:
            raise RuntimeError(f"GLB import contains no mesh: {path}")
        animation_names = sorted(action.name for action in bpy.data.actions)
        if item["id"] == "agent_base" and animation_names != sorted(manifest["agent_clips"]):
            raise RuntimeError(f"Agent clips changed after round trip: {animation_names}")
        records.append(
            {
                "id": item["id"],
                "objects": len(bpy.context.scene.objects),
                "meshes": meshes,
                "armatures": armatures,
                "animations": animation_names,
            }
        )
    print("PROMA_GLB_IMPORT_SMOKE_OK")
    print(json.dumps(records, sort_keys=True))


if __name__ == "__main__":
    main()
