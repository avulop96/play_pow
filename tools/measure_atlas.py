#!/usr/bin/env python3
"""Inventory atlas frames and validate their source rectangles against alpha pixels."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

try:
    from PIL import Image
except ImportError as exc:
    raise SystemExit(
        "Pillow is required. Install it with: "
        "python3 -m pip install -r tools/requirements.txt"
    ) from exc


ROOT = Path(__file__).resolve().parents[1]
ATLAS_JS = ROOT / "assets" / "atlas.js"
DEER_LAYOUT = {
    "animal_deer_idle": 0,
    "animal_deer_walk": 1,
    "animal_deer_run": 2,
    "animal_deer_look": 3,
    "animal_deer_settle": 4,
}
RABBIT_LAYOUT = {
    "animal_rabbit_idle": 0,
    "animal_rabbit_walk": 1,
    "animal_rabbit_run": 2,
    "animal_rabbit_look": 3,
    "animal_rabbit_settle": 4,
}
ANIMAL_GRID_LAYOUT = {**DEER_LAYOUT, **RABBIT_LAYOUT}
ANIMAL_ROW_OFFSETS = [0, 324, 612, 910, 1212]
ANIMAL_ROW_HEIGHTS = [324, 288, 298, 302, 300]
ANIMAL_ROW_FRAME_COUNTS = [4, 8, 8, 8, 4]
NPC_GRID_CELL_SIZES = {
    f"npc/npc_character_sheet_{sheet:02}.webp": cell_size
    for sheet, cell_size in {
        1: (189, 168),
        2: (176, 176),
        3: (176, 176),
        4: (208, 156),
        5: (176, 176),
        6: (176, 176),
        7: (208, 156),
    }.items()
}
PLAYER_GRID_LAYOUTS = {
    f"player/player_character_sheet_{sheet:02}.webp": layout
    for sheet, layout in {
        1: (8, 4, 352, 352, [4] * 8),
        2: (2, 8, 512, 512, [8, 8]),
        3: (1, 8, 704, 704, [8]),
        4: (8, 8, 256, 256, [8] * 8),
        5: (1, 8, 704, 704, [8]),
        6: (1, 8, 704, 704, [8]),
        7: (2, 8, 512, 512, [8, 8]),
        8: (1, 8, 704, 704, [8]),
        9: (2, 8, 512, 512, [8, 8]),
    }.items()
}
EIGHT_BY_FOUR_LAYOUTS = {
    "animals/chicken_sprite_sheet.webp": (168, 189),
    "animals/fox_sprite_sheet.webp": (168, 189),
    "animals/animal_sprite_sheet_07.webp": (168, 189),
    "npc/monster_creature_sheet.webp": (168, 189),
}
AQUATIC_STRIPS = {
    *(f"animals/animal_sprite_sheet_{sheet:02}.webp" for sheet in range(1, 6)),
    "animals/aquatic_creature_swim_sheet.webp",
}


def frame_cell(
    asset_id: str, entry: dict[str, Any], index: int, rect: list[int]
) -> tuple[int, int, int, int, int, int]:
    """Return cell origin/size and stable source anchor for a measured frame."""
    if entry.get("src") == "player/player_character_sheet_03.webp":
        x, y, width, height = rect
        column = round(x / 704)
        if isinstance(entry.get("frames"), list):
            source_frame = entry["frames"][index]
            anchor_x = x + (source_frame[4] if len(source_frame) > 4 else width / 2)
            anchor_y = y + (source_frame[5] if len(source_frame) > 5 else height)
        else:
            fax, fay = entry.get("fax"), entry.get("fay")
            anchor_x = column * 704 + (
                fax[index] if fax and index < len(fax) else entry.get("ax", 352)
            )
            anchor_y = fay[index] if fay and index < len(fay) else entry.get("ay", 704)
        return column * 704, 0, 704, 704, anchor_x, anchor_y

    if asset_id in DEER_LAYOUT or asset_id in RABBIT_LAYOUT:
        row = DEER_LAYOUT.get(asset_id, RABBIT_LAYOUT.get(asset_id))
        column = index % ANIMAL_ROW_FRAME_COUNTS[row]
        x, y, width, height = rect
        cell_x = column * 336
        cell_y = ANIMAL_ROW_OFFSETS[row]
        if isinstance(entry.get("frames"), list):
            source_frame = entry["frames"][index]
            anchor_x = x + (source_frame[4] if len(source_frame) > 4 else width / 2)
            anchor_y = y + (source_frame[5] if len(source_frame) > 5 else height)
        else:
            anchor_x, anchor_y = cell_x + 168, cell_y + ANIMAL_ROW_HEIGHTS[row]
        return cell_x, cell_y, 336, ANIMAL_ROW_HEIGHTS[row], anchor_x, anchor_y

    if (
        isinstance(entry.get("fw"), int)
        and entry["fw"] > 1
        and isinstance(entry.get("fh"), int)
        and entry["fh"] > 1
        and isinstance(entry.get("cols"), int)
        and entry["cols"] > 0
    ):
        cell_x = (index % entry["cols"]) * entry["fw"]
        cell_y = (entry.get("row0", 0) + index // entry["cols"]) * entry["fh"]
        fax, fay = entry.get("fax"), entry.get("fay")
        if isinstance(entry.get("frames"), list):
            source_frame = entry["frames"][index]
            anchor_x = rect[0] + (source_frame[4] if len(source_frame) > 4 else entry["fw"] / 2)
            anchor_y = rect[1] + (source_frame[5] if len(source_frame) > 5 else entry["fh"])
        else:
            anchor_x = cell_x + (fax[index] if fax and index < len(fax) else entry.get("ax", entry["fw"] / 2))
            anchor_y = cell_y + (fay[index] if fay and index < len(fay) else entry.get("ay", entry["fh"]))
        return cell_x, cell_y, entry["fw"], entry["fh"], anchor_x, anchor_y

    x, y, width, height = rect
    if isinstance(entry.get("frames"), list):
        source_frame = entry["frames"][index]
        anchor_x = x + (source_frame[4] if len(source_frame) > 4 else width / 2)
        anchor_y = y + (source_frame[5] if len(source_frame) > 5 else height)
    else:
        anchor_x = x + entry.get("ax", width / 2)
        anchor_y = y + entry.get("ay", height)
    return x, y, width, height, anchor_x, anchor_y


def load_atlas() -> dict[str, Any]:
    source = (
        "global.window = global;"
        f"require({json.dumps(str(ATLAS_JS))});"
        "process.stdout.write(JSON.stringify(window.PW_ATLAS));"
    )
    result = subprocess.run(
        ["node", "-e", source],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def alpha_bounds(
    image: Image.Image, rect: list[int], threshold: int = 0
) -> list[int] | None:
    x, y, width, height = rect
    alpha = image.getchannel("A").crop((x, y, x + width, y + height))
    if threshold:
        alpha = alpha.point(lambda value: 255 if value > threshold else 0)
    bounds = alpha.getbbox()
    if bounds is None:
        return None
    left, top, right, bottom = bounds
    return [x + left, y + top, right - left, bottom - top]


def overlaps(first: list[int], second: list[int]) -> bool:
    ax, ay, aw, ah = first
    bx, by, bw, bh = second
    return ax < bx + bw and bx < ax + aw and ay < by + bh and by < ay + ah


def frame_rectangles(entry: dict[str, Any]) -> list[list[int]]:
    if isinstance(entry.get("frames"), list):
        return [frame[:4] for frame in entry["frames"]]
    if all(isinstance(entry.get(key), int) for key in ("fw", "fh", "cols", "n")):
        return [
            [
                (index % entry["cols"]) * entry["fw"],
                ((entry.get("row0", 0) + index // entry["cols"]) * entry["fh"]),
                entry["fw"],
                entry["fh"],
            ]
            for index in range(entry["n"])
        ]
    if all(isinstance(entry.get(key), int) for key in ("sx", "sy", "sw", "sh")):
        return [[entry["sx"], entry["sy"], entry["sw"], entry["sh"]]]
    if all(isinstance(entry.get(key), int) for key in ("w", "h")):
        return [[0, 0, entry["w"], entry["h"]]]
    return []


def scan_entry(
    asset_id: str,
    entry: dict[str, Any],
    images: dict[str, Image.Image],
    errors: list[str],
    check_overlap: bool,
) -> dict[str, Any]:
    source = entry.get("src")
    image = images.get(source)
    if image is None:
        errors.append(f"{asset_id}: missing source image {source!r}")
        return {"source": source, "frames": []}

    rectangles = frame_rectangles(entry)
    if not rectangles:
        errors.append(f"{asset_id}: no valid source rectangles")
    declared_count = entry.get("n", 1)
    if len(rectangles) != declared_count:
        errors.append(
            f"{asset_id}: has {len(rectangles)} frame rectangles; expected {declared_count}"
        )
    for array_key in ("fax", "fay", "fs"):
        values = entry.get(array_key)
        if values is not None and len(values) != declared_count:
            errors.append(
                f"{asset_id}: {array_key} has {len(values)} values; expected {declared_count}"
            )

    frames: list[dict[str, Any]] = []
    measured_bounds: list[list[int] | None] = []
    for index, rect in enumerate(rectangles):
        x, y, width, height = rect
        if x < 0 or y < 0 or width <= 0 or height <= 0:
            errors.append(f"{asset_id}[{index}]: invalid rectangle {rect}")
            continue
        if x + width > image.width or y + height > image.height:
            errors.append(
                f"{asset_id}[{index}]: rectangle {rect} exceeds "
                f"{source} dimensions {image.width}x{image.height}"
            )
            continue

        measured = alpha_bounds(image, rect)
        visible = alpha_bounds(image, rect, threshold=16)
        measured_bounds.append(measured)
        frame: dict[str, Any] = {
            "source_rect": rect,
            "alpha_bounds": measured,
            "visible_bounds_alpha_over_16": visible,
            "bottom_center_anchor": (
                [measured[0] - x + measured[2] / 2, measured[1] - y + measured[3]]
                if measured
                else None
            ),
        }
        if isinstance(entry.get("frames"), list):
            frame["declared_anchor"] = entry["frames"][index][4:6]
        else:
            fax, fay = entry.get("fax"), entry.get("fay")
            frame["declared_anchor"] = [
                fax[index] if fax and index < len(fax) else entry.get("ax"),
                fay[index] if fay and index < len(fay) else entry.get("ay"),
            ]
        frames.append(frame)

    if check_overlap:
        for index, rect in enumerate(measured_bounds):
            if rect is None:
                errors.append(f"{asset_id}[{index}]: frame has no non-transparent pixels")
                continue
            for other_index in range(index + 1, len(rectangles)):
                other = measured_bounds[other_index]
                if other is not None and overlaps(rect, other):
                    errors.append(
                        f"{asset_id}: measured alpha bounds for frames "
                        f"{index} and {other_index} overlap"
                    )

    return {
        "source": source,
        "dimensions": [image.width, image.height],
        "frame_count": len(frames),
        "frames": frames,
    }


def validate_packed_manifests(errors: list[str]) -> dict[str, Any]:
    manifests: dict[str, Any] = {}
    for path in sorted((ROOT / "assets").glob("*/*_atlas_01.json")):
        manifest = json.loads(path.read_text(encoding="utf-8"))
        atlas_path = path.parent / manifest["atlas_file"]
        if not atlas_path.is_file():
            errors.append(f"{path.relative_to(ROOT)}: missing atlas image {atlas_path}")
            continue
        with Image.open(atlas_path) as atlas_image:
            width, height = atlas_image.size
        expected = [manifest.get("atlas_width"), manifest.get("atlas_height")]
        if expected != [width, height]:
            errors.append(
                f"{path.relative_to(ROOT)}: atlas dimensions {expected} "
                f"do not match image {[width, height]}"
            )

        regions = manifest.get("regions", [])
        for index, region in enumerate(regions):
            rect = [
                region.get("x", -1),
                region.get("y", -1),
                region.get("width", 0),
                region.get("height", 0),
            ]
            x, y, w, h = rect
            if x < 0 or y < 0 or w <= 0 or h <= 0 or x + w > width or y + h > height:
                errors.append(f"{path.relative_to(ROOT)}: region {index} out of bounds: {rect}")
            if not (ROOT / "assets" / region.get("asset", "")).is_file():
                errors.append(
                    f"{path.relative_to(ROOT)}: region {index} missing source "
                    f"{region.get('asset')!r}"
                )
            for other_index in range(index + 1, len(regions)):
                other = regions[other_index]
                if overlaps(rect, [other["x"], other["y"], other["width"], other["height"]]):
                    errors.append(
                        f"{path.relative_to(ROOT)}: packed regions {index} and "
                        f"{other_index} overlap"
                    )
        manifests[str(path.relative_to(ROOT))] = {
            "image": str(atlas_path.relative_to(ROOT)),
            "dimensions": [width, height],
            "region_count": len(regions),
        }
    return manifests


def validate_json_files(errors: list[str]) -> int:
    paths = sorted((ROOT / "assets").rglob("*.json"))
    for path in paths:
        try:
            json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            errors.append(f"{path.relative_to(ROOT)}: invalid JSON: {exc}")
    return len(paths)


def build_runtime_crops(
    atlas: dict[str, Any], inventory: dict[str, dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    crops: dict[str, dict[str, Any]] = {}
    for asset_id, entry in sorted(atlas.get("anims", {}).items()):
        measured_frames = inventory["anims"][asset_id]["frames"]
        calibrated: list[dict[str, Any]] = []
        for index, frame in enumerate(measured_frames):
            bounds = frame["alpha_bounds"]
            if bounds is None:
                continue
            x, y, width, height = bounds
            cell_x, cell_y, cell_w, cell_h, anchor_abs_x, anchor_abs_y = frame_cell(
                asset_id, entry, index, frame["source_rect"]
            )
            trim_x, trim_y = x - cell_x, y - cell_y
            anchor_x, anchor_y = anchor_abs_x - cell_x, anchor_abs_y - cell_y
            frame_row = (
                cell_y // entry["fh"]
                if isinstance(entry.get("fh"), int) and entry["fh"] > 1
                else 0
                if entry.get("src") == "player/player_character_sheet_03.webp"
                else ANIMAL_GRID_LAYOUT.get(asset_id)
            )
            frame_column = (
                cell_x // entry["fw"]
                if isinstance(entry.get("fw"), int) and entry["fw"] > 1
                else cell_x // 704
                if entry.get("src") == "player/player_character_sheet_03.webp"
                else index
                if asset_id in ANIMAL_GRID_LAYOUT
                else None
            )
            calibrated.append(
                {
                    "sx": x,
                    "sy": y,
                    "sw": width,
                    "sh": height,
                    "cellX": cell_x,
                    "cellY": cell_y,
                    "row": frame_row,
                    "column": frame_column,
                    "sourceSize": {"w": cell_w, "h": cell_h},
                    "anchorX": anchor_x,
                    "anchorY": anchor_y,
                    "spriteSourceSize": {
                        "x": trim_x,
                        "y": trim_y,
                        "w": width,
                        "h": height,
                    },
                    "pivotX": 0.5,
                    "pivotY": 1.0,
                    "offsetX": trim_x + width / 2 - anchor_x,
                    "offsetY": trim_y + height - anchor_y,
                }
            )
        crops[asset_id] = {"frames": calibrated}
    return crops


def build_entity_metadata(
    atlas: dict[str, Any], inventory: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    """Export measured trim geometry while preserving one authored pivot per frame."""
    entities: dict[str, dict[str, Any]] = {"stills": {}, "anims": {}}
    sources: set[str] = set()
    for group in ("stills", "anims"):
        for asset_id, entry in sorted(atlas.get(group, {}).items()):
            source = entry.get("src")
            if not source:
                continue
            sources.add(source)
            measured_frames = inventory[group][asset_id]["frames"]
            frames: list[dict[str, Any]] = []
            for index, measured in enumerate(measured_frames):
                rect = measured["source_rect"]
                cell_x, cell_y, cell_w, cell_h, anchor_abs_x, anchor_abs_y = frame_cell(
                    asset_id, entry, index, rect
                )
                bounds = measured["alpha_bounds"] or measured["source_rect"]
                trim_x, trim_y, trim_w, trim_h = (
                    bounds[0] - cell_x,
                    bounds[1] - cell_y,
                    bounds[2],
                    bounds[3],
                )
                anchor_x, anchor_y = anchor_abs_x - cell_x, anchor_abs_y - cell_y
                frame_row = (
                    cell_y // entry["fh"]
                    if isinstance(entry.get("fh"), int) and entry["fh"] > 1
                    else ANIMAL_GRID_LAYOUT.get(asset_id)
                )
                frame_column = (
                    cell_x // entry["fw"]
                    if isinstance(entry.get("fw"), int) and entry["fw"] > 1
                    else cell_x // 704
                    if entry.get("src") == "player/player_character_sheet_03.webp"
                    else index
                    if asset_id in ANIMAL_GRID_LAYOUT
                    else None
                )
                frames.append(
                    {
                        "sourceRect": {
                            "x": bounds[0],
                            "y": bounds[1],
                            "w": trim_w,
                            "h": trim_h,
                        },
                        "cellRect": {
                            "x": cell_x,
                            "y": cell_y,
                            "w": cell_w,
                            "h": cell_h,
                        },
                        "row": frame_row,
                        "column": frame_column,
                        "sourceSize": {"w": cell_w, "h": cell_h},
                        "spriteSourceSize": {
                            "x": trim_x,
                            "y": trim_y,
                            "w": trim_w,
                            "h": trim_h,
                        },
                        "pivot": {"x": 0.5, "y": 1.0},
                        "anchorSource": {"x": anchor_x, "y": anchor_y},
                        "offsetX": trim_x + trim_w / 2 - anchor_x,
                        "offsetY": trim_y + trim_h - anchor_y,
                        "sourceSizeKnown": (
                            asset_id in ANIMAL_GRID_LAYOUT
                            or source == "player/player_character_sheet_03.webp"
                            or (
                                isinstance(entry.get("fw"), int)
                                and entry["fw"] > 1
                                and isinstance(entry.get("fh"), int)
                                and entry["fh"] > 1
                            )
                        ),
                    }
                )
            uniform_grid = (
                isinstance(entry.get("fw"), int)
                and entry["fw"] > 1
                and isinstance(entry.get("fh"), int)
                and entry["fh"] > 1
                and isinstance(entry.get("cols"), int)
                and entry["cols"] > 1
            )
            frame_width = (
                entry["fw"]
                if uniform_grid
                else round(
                    sorted(frame["sourceSize"]["w"] for frame in frames)[len(frames) // 2]
                )
                if frames
                else None
            )
            frame_height = (
                entry["fh"]
                if uniform_grid
                else round(
                    sorted(frame["sourceSize"]["h"] for frame in frames)[len(frames) // 2]
                )
                if frames
                else None
            )
            entities[group][asset_id] = {
                "source": source,
                "scale": entry.get("scale", 1),
                "frameWidth": frame_width,
                "frameHeight": frame_height,
                "frameSizeMode": (
                    "sparse_grid"
                    if asset_id in ANIMAL_GRID_LAYOUT
                    else "grid"
                    if uniform_grid or source == "player/player_character_sheet_03.webp"
                    else "per_frame_source_rect"
                ),
                "frameCount": len(frames),
                "mode": entry.get("mode", "still"),
                "fps": entry.get("fps"),
                "rows": (entry["n"] + entry["cols"] - 1) // entry["cols"]
                if uniform_grid
                else 5
                if asset_id in ANIMAL_GRID_LAYOUT
                else 1,
                "columns": entry["cols"]
                if uniform_grid
                else 8
                if asset_id in ANIMAL_GRID_LAYOUT
                else len(frames),
                "frames": frames,
            }
    source_layouts: dict[str, dict[str, Any]] = {}
    sources.update(
        str(path.relative_to(ROOT / "assets"))
        for path in (ROOT / "assets").rglob("*")
        if path.is_file() and path.suffix.lower() in {".png", ".webp", ".jpg", ".jpeg"}
    )
    for source in sorted(sources):
        source_path = ROOT / "assets" / source
        matching = [
            entity
            for group in entities.values()
            for entity in group.values()
            if entity["source"] == source
        ]
        if matching:
            dimensions = inventory["stills"].get(next(
                (asset_id for asset_id, entity in atlas.get("stills", {}).items() if entity.get("src") == source),
                ""
            ), {}).get("dimensions") or inventory["anims"].get(next(
                (asset_id for asset_id, entity in atlas.get("anims", {}).items() if entity.get("src") == source),
                ""
            ), {}).get("dimensions")
        else:
            dimensions = None
        if not dimensions and source_path.is_file():
            with Image.open(source_path) as source_image:
                dimensions = list(source_image.size)
        layout: dict[str, Any] = {
            "dimensions": dimensions,
            "kind": "packed_atlas" if "_atlas_01." in source else "source_sheet",
            "animations": [
                {
                    "id": asset_id,
                    "rows": entity["rows"],
                    "columns": entity["columns"],
                    "frameWidth": entity["frameWidth"],
                    "frameHeight": entity["frameHeight"],
                    "frameCount": entity["frameCount"],
                    "frameSizeMode": entity["frameSizeMode"],
                }
                for group in entities.values()
                for asset_id, entity in group.items()
                if entity["source"] == source
            ],
        }
        if source in NPC_GRID_CELL_SIZES:
            cell_width, cell_height = NPC_GRID_CELL_SIZES[source]
            layout.update(
                {
                    "layout": "uniform_grid",
                    "rows": 16,
                    "columns": 8,
                    "cellWidth": cell_width,
                    "cellHeight": cell_height,
                    "rowFrameCounts": [8] * 8 + [4] * 7 + [8],
                }
            )
        elif source in PLAYER_GRID_LAYOUTS:
            rows, columns, cell_width, cell_height, row_frame_counts = PLAYER_GRID_LAYOUTS[source]
            layout.update(
                {
                    "layout": "uniform_grid",
                    "rows": rows,
                    "columns": columns,
                    "cellWidth": cell_width,
                    "cellHeight": cell_height,
                    "rowFrameCounts": row_frame_counts,
                }
            )
        elif source in ("animals/deer_sprite_sheet.webp", "animals/rabbit_sprite_sheet.webp"):
            species = "deer" if source == "animals/deer_sprite_sheet.webp" else "rabbit"
            layout.update(
                {
                    "layout": "sparse_irregular_row_grid",
                    "rows": 5,
                    "columns": 8,
                    "cellWidth": 336,
                    "rowOffsetsY": ANIMAL_ROW_OFFSETS,
                    "rowHeights": ANIMAL_ROW_HEIGHTS,
                    "rowFrameCounts": ANIMAL_ROW_FRAME_COUNTS,
                    "rowAnimations": [
                        [f"animal_{species}_idle"],
                        [f"animal_{species}_walk"],
                        [f"animal_{species}_run"],
                        [f"animal_{species}_look"],
                        [f"animal_{species}_settle"],
                    ],
                }
            )
        elif source in EIGHT_BY_FOUR_LAYOUTS:
            cell_width, cell_height = EIGHT_BY_FOUR_LAYOUTS[source]
            layout.update(
                {
                    "layout": "uniform_grid",
                    "rows": 4,
                    "columns": 8,
                    "cellWidth": cell_width,
                    "cellHeight": cell_height,
                    "rowFrameCounts": [8] * 4,
                }
            )
        elif source in AQUATIC_STRIPS:
            layout.update(
                {
                    "layout": "irregular_frame_strip",
                    "rows": 1,
                    "columns": 12,
                    "frameCount": 12,
                }
            )
        source_layouts[source] = layout
    return {
        "schema_version": 1,
        "anchor_convention": "bottom_center",
        "sources": sorted(sources),
        "sheet_layouts": source_layouts,
        "entities": entities,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT / "reports" / "atlas_measurements.json",
        help="measurement report destination",
    )
    parser.add_argument(
        "--allow-frame-overlap",
        action="store_true",
        help="skip overlap checks for frames within each animation",
    )
    parser.add_argument(
        "--calibration-output",
        type=Path,
        default=ROOT / "assets" / "atlas_frame_crops.js",
        help="generated JS manifest with pixel-exact animation frame crops",
    )
    parser.add_argument(
        "--entity-metadata-output",
        type=Path,
        default=ROOT / "assets" / "entity_sprite_metadata.json",
        help="generated JSON metadata for the browser sprite auditor",
    )
    args = parser.parse_args()

    atlas = load_atlas()
    source_paths = {
        entry["src"]
        for group in ("stills", "anims")
        for entry in atlas.get(group, {}).values()
        if entry.get("src")
    }
    images: dict[str, Image.Image] = {}
    errors: list[str] = []
    for source in sorted(source_paths):
        image_path = ROOT / "assets" / source
        if not image_path.is_file():
            errors.append(f"missing source image: {source}")
            continue
        with Image.open(image_path) as opened:
            images[source] = opened.convert("RGBA")

    inventory = {
        group: {
            asset_id: scan_entry(
                asset_id,
                entry,
                images,
                errors,
                check_overlap=not args.allow_frame_overlap,
            )
            for asset_id, entry in sorted(atlas.get(group, {}).items())
        }
        for group in ("stills", "anims")
    }
    packed_manifests = validate_packed_manifests(errors)
    json_file_count = validate_json_files(errors)
    calibration = build_runtime_crops(atlas, inventory)
    entity_metadata = build_entity_metadata(atlas, inventory)

    output = {
        "schema_version": 1,
        "alpha_threshold": 0,
        "visual_alpha_threshold": 16,
        "json_file_count": json_file_count,
        "atlas_entry_counts": {
            group: len(inventory[group]) for group in ("stills", "anims")
        },
        "source_image_count": len(images),
        "packed_manifests": packed_manifests,
        "runtime_crop_animation_count": len(calibration),
        "errors": errors,
        "inventory": inventory,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")
    if not errors:
        args.entity_metadata_output.parent.mkdir(parents=True, exist_ok=True)
        args.entity_metadata_output.write_text(
            json.dumps(entity_metadata, indent=2) + "\n", encoding="utf-8"
        )
        calibration_source = (
            "/* Generated by tools/measure_atlas.py; do not edit by hand. */\n"
            "(function(){'use strict';const A=window.PW_ATLAS;"
            "if(!A)return;const crops="
            + json.dumps(calibration, separators=(",", ":"))
            + ";for(const [id,data] of Object.entries(crops)){"
            + "const e=A.anims[id];if(!e)continue;"
            + "if(data.frames)e.frames=data.frames;"
            + "if(data.scale!=null)e.scale=data.scale;}})();\n"
        )
        args.calibration_output.parent.mkdir(parents=True, exist_ok=True)
        args.calibration_output.write_text(calibration_source, encoding="utf-8")
    try:
        output_path = str(args.output.relative_to(ROOT))
    except ValueError:
        output_path = str(args.output)
    print(
        f"Measured {sum(len(group) for group in inventory.values())} atlas entries "
        f"across {len(images)} source images; report: {output_path}"
    )
    if not errors:
        print(
            f"Generated pixel-exact crops for {len(calibration)} animations: "
            f"{args.calibration_output}"
        )
    if errors:
        print(f"Found {len(errors)} atlas integrity error(s):", file=sys.stderr)
        for error in errors[:40]:
            print(f"  - {error}", file=sys.stderr)
        if len(errors) > 40:
            print(f"  ... and {len(errors) - 40} more", file=sys.stderr)
        return 1
    print("Source bounds, frame keys, and packed regions validated with zero errors.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
