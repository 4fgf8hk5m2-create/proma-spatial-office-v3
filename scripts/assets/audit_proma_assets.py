#!/usr/bin/env python3
"""Audit generated Proma GLBs without requiring third-party Python packages."""

from __future__ import annotations

import argparse
import hashlib
import json
import struct
from pathlib import Path


EXPECTED_ASSETS = {
    "campus_shell",
    "workstation_kit",
    "environment_kit",
    "agent_base",
    "hero_props",
}
EXPECTED_ANIMATIONS = {"Idle", "Walk", "Sit", "Type", "Talk", "SitDown", "StandUp"}
EXPECTED_ANCHORS = {
    "ANCHOR_SEAT_ROOT",
    "ANCHOR_SCREEN_LOOK",
    "ANCHOR_KEYBOARD_L",
    "ANCHOR_KEYBOARD_R",
    "ANCHOR_STAND_L",
    "ANCHOR_STAND_R",
    "ANCHOR_APPROACH",
    "ANCHOR_CAMERA_FOCUS",
}
EXPECTED_BONES = {
    "root",
    "pelvis",
    "spine",
    "chest",
    "neck",
    "head",
    "upper_arm.L",
    "upper_arm.R",
    "forearm.L",
    "forearm.R",
    "hand.L",
    "hand.R",
    "thigh.L",
    "thigh.R",
    "shin.L",
    "shin.R",
    "foot.L",
    "foot.R",
}
EXPECTED_WORKSTATION_ANCHOR_TRANSLATIONS = {
    "ANCHOR_SEAT_ROOT": (0.0, 0.0, -1.18),
    "ANCHOR_SCREEN_LOOK": (0.0, 1.28, -0.03),
    "ANCHOR_KEYBOARD_L": (-0.23, 0.88, -0.43),
    "ANCHOR_KEYBOARD_R": (0.23, 0.88, -0.43),
    "ANCHOR_STAND_L": (-1.24, 0.0, -1.05),
    "ANCHOR_STAND_R": (1.24, 0.0, -1.05),
    "ANCHOR_APPROACH": (0.0, 0.0, -2.10),
    "ANCHOR_CAMERA_FOCUS": (0.0, 1.02, -0.42),
    "ANCHOR_CEO_SEAT_ROOT": (0.0, 0.0, -1.34),
    "ANCHOR_CEO_SCREEN_LOOK": (0.0, 1.37, 0.02),
    "ANCHOR_CEO_KEYBOARD_L": (-0.26, 0.92, -0.49),
    "ANCHOR_CEO_KEYBOARD_R": (0.26, 0.92, -0.49),
    "ANCHOR_CEO_STAND_L": (-1.65, 0.0, -1.12),
    "ANCHOR_CEO_STAND_R": (1.65, 0.0, -1.12),
    "ANCHOR_CEO_APPROACH": (0.0, 0.0, -2.45),
    "ANCHOR_CEO_CAMERA_FOCUS": (0.0, 1.10, -0.45),
}


def args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--write-report", action="store_true")
    return parser.parse_args()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_glb(path: Path) -> dict:
    raw = path.read_bytes()
    if len(raw) < 20 or raw[:4] != b"glTF":
        raise ValueError(f"{path}: invalid GLB magic")
    version, declared_size = struct.unpack_from("<II", raw, 4)
    if version != 2:
        raise ValueError(f"{path}: expected GLB 2, found {version}")
    if declared_size != len(raw):
        raise ValueError(f"{path}: declared size {declared_size}, actual {len(raw)}")
    json_size, chunk_type = struct.unpack_from("<II", raw, 12)
    if chunk_type != 0x4E4F534A:
        raise ValueError(f"{path}: first chunk is not JSON")
    payload = raw[20 : 20 + json_size].decode("utf-8").rstrip("\x00 ")
    return json.loads(payload)


def primitive_triangles(document: dict) -> int:
    accessors = document.get("accessors", [])
    triangles = 0
    for mesh in document.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            mode = primitive.get("mode", 4)
            if mode != 4:
                continue
            if "indices" in primitive:
                triangles += accessors[primitive["indices"]]["count"] // 3
            else:
                position = primitive.get("attributes", {}).get("POSITION")
                if position is not None:
                    triangles += accessors[position]["count"] // 3
    return triangles


def audit(project_root: Path) -> dict:
    manifest_path = project_root / "public" / "assets" / "3d" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    failures: list[str] = []
    warnings: list[str] = []
    records = []

    asset_ids = {item["id"] for item in manifest.get("assets", [])}
    if asset_ids != EXPECTED_ASSETS:
        failures.append(f"asset ids mismatch: {sorted(asset_ids)}")

    documents: dict[str, dict] = {}
    total_bytes = 0
    for item in manifest.get("assets", []):
        path = project_root / item["source_file"]
        if not path.is_file():
            failures.append(f"missing asset: {path}")
            continue
        actual_hash = sha256(path)
        actual_bytes = path.stat().st_size
        if actual_hash != item["sha256"]:
            failures.append(f"sha256 mismatch: {item['id']}")
        if actual_bytes != item["bytes"]:
            failures.append(f"byte-size mismatch: {item['id']}")
        document = parse_glb(path)
        documents[item["id"]] = document
        extensions = set(document.get("extensionsUsed", []))
        unexpected_compression = extensions.intersection({"EXT_meshopt_compression", "KHR_draco_mesh_compression"})
        if unexpected_compression:
            failures.append(f"source master unexpectedly compressed: {item['id']} {sorted(unexpected_compression)}")
        record = {
            "id": item["id"],
            "bytes": actual_bytes,
            "sha256": actual_hash,
            "nodes": len(document.get("nodes", [])),
            "meshes": len(document.get("meshes", [])),
            "materials": len(document.get("materials", [])),
            "animations": [animation.get("name", "") for animation in document.get("animations", [])],
            "triangles_glb": primitive_triangles(document),
        }
        if item["id"] != "agent_base" and record["meshes"] == 0:
            failures.append(f"asset has no meshes: {item['id']}")
        if item["id"] == "agent_base" and record["meshes"] == 0:
            failures.append("agent_base has no visible mesh geometry")
        records.append(record)
        total_bytes += actual_bytes

    workstation_nodes = {node.get("name", "") for node in documents.get("workstation_kit", {}).get("nodes", [])}
    missing_anchors = EXPECTED_ANCHORS - workstation_nodes
    if missing_anchors:
        failures.append(f"workstation anchors missing: {sorted(missing_anchors)}")
    workstation_nodes_by_name = {
        node.get("name", ""): node
        for node in documents.get("workstation_kit", {}).get("nodes", [])
    }
    for anchor_name, expected_translation in EXPECTED_WORKSTATION_ANCHOR_TRANSLATIONS.items():
        node = workstation_nodes_by_name.get(anchor_name)
        if node is None:
            failures.append(f"workstation anchor missing: {anchor_name}")
            continue
        actual_translation = tuple(node.get("translation", (0.0, 0.0, 0.0)))
        if len(actual_translation) != 3 or any(
            abs(actual - expected) > 0.002
            for actual, expected in zip(actual_translation, expected_translation)
        ):
            failures.append(
                f"workstation anchor translation mismatch: {anchor_name} "
                f"expected {expected_translation}, found {actual_translation}"
            )

    agent_document = documents.get("agent_base", {})
    agent_nodes = {node.get("name", "") for node in agent_document.get("nodes", [])}
    missing_bones = EXPECTED_BONES - agent_nodes
    if missing_bones:
        failures.append(f"agent bones missing: {sorted(missing_bones)}")
    animation_names = {animation.get("name", "") for animation in agent_document.get("animations", [])}
    if animation_names != EXPECTED_ANIMATIONS:
        failures.append(f"agent animations mismatch: {sorted(animation_names)}")
    if "ANCHOR_AGENT_FEET" not in agent_nodes:
        failures.append("agent foot-origin anchor missing")

    campus_nodes = {node.get("name", "") for node in documents.get("campus_shell", {}).get("nodes", [])}
    workspace_anchors = {name for name in campus_nodes if name.startswith("ANCHOR_WORKSPACE_")}
    if len(workspace_anchors) != 10:
        failures.append(f"expected 10 workspace anchors, found {len(workspace_anchors)}")

    if total_bytes > 30 * 1024 * 1024:
        failures.append(f"source GLBs exceed 30 MiB: {total_bytes}")
    elif total_bytes > 12 * 1024 * 1024:
        warnings.append(f"source GLBs exceed the 12 MiB first-load target: {total_bytes}")

    blend = project_root / manifest["blend_master"]["source_file"]
    if not blend.is_file():
        failures.append(f"missing Blender master: {blend}")
    else:
        if sha256(blend) != manifest["blend_master"]["sha256"]:
            failures.append("Blender master sha256 mismatch")

    return {
        "ok": not failures,
        "asset_version": manifest.get("asset_version"),
        "blender_version": manifest.get("blender_version"),
        "assets": records,
        "total_glb_bytes": total_bytes,
        "failures": failures,
        "warnings": warnings,
    }


def main() -> None:
    options = args()
    project_root = options.project_root.expanduser().resolve()
    report = audit(project_root)
    rendered = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if options.write_report:
        report_path = project_root / "public" / "assets" / "3d" / "asset-audit.json"
        report_path.write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    if not report["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
