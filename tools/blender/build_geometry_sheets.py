#!/usr/bin/env python3
"""Compose geometry-first study sheets and optical-weight comparison."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw

from build_lookdev_sheets import (
    ACCENT,
    BG,
    CARD,
    CARD_LINE,
    INK,
    MUTED,
    SUCCESS,
    draw_footer,
    draw_header,
    font,
    paste_art,
    wrap,
)

ROOT = Path(__file__).resolve().parents[2]
BASELINE_FILES = {
    "green": "candy-green-normal.png",
    "blue": "candy-blue-normal.png",
    "orange": "candy-orange-normal.png",
    "red": "candy-red-normal.png",
    "purple": "candy-purple-normal.png",
    "yellow": "candy-yellow-normal.png",
}
ORDER = ["green", "blue", "orange", "red", "purple", "yellow"]
STUDY_TITLES = {
    "green": ("Geometry A — Green chicle pillow", "Green currently reads as a rounded-square key/icon: straight sides and broad flat face. Compare the rounded cube with continuous superellipsoid pillows at exponent 3.0 / 3.4 / 4.0 and constant 48% depth."),
    "blue": ("Geometry B — Blue candy disc volume", "Blue currently reads as a thin circular cabochon with rim-heavy reflections. Compare the shallow disc with a fuller lens and organic superellipse/cushion variants while the shader and rig stay fixed."),
    "orange": ("Geometry C — Orange lozenge proportions", "Orange is currently ~2:1 wide and reads as a flattened flying saucer. Width stays constant while height is raised through aspect 2.00 / 1.70 / 1.50 / 1.35."),
    "red": ("Geometry D — Red jelly bean concavity", "Red is recognizable but the deep kidney bend reads like a chili/crescent. Compare the deep 115° arc with plumper 90° / 65° and an oval 45° bean."),
    "purple": ("Geometry E — Purple flower lobe definition", "Purple has a flower silhouette but lobes merge into one blob. Outer radius stays constant while five-lobe radial modulation increases 0.04 → 0.28 to deepen valleys."),
    "yellow": ("Geometry F — Yellow lemon-drop plumpness", "Yellow already has the strongest current form. These minor variants test whether a shorter, broader teardrop adds weight without losing the recognizable drop silhouette."),
}
FOOTER = (
    "Geometry-first study: fixed hard-candy shader parameters (roughness 0.21, coat 0.35/0.13, SSS 0.05, transmission 0.03), "
    "fixed three-light Cycles rig and orthographic 2.45-unit camera; only silhouette/topology varies. Base hue = current texture median. "
    "Current Blender meshes were unavailable; these are representative geometry reconstructions, not recovered production meshes."
)


def current_stats() -> dict[str, dict[str, float]]:
    import numpy as np

    stats: dict[str, dict[str, float]] = {}
    for family in ORDER:
        image = Image.open(ROOT / "public/assets/images" / BASELINE_FILES[family]).convert("RGBA")
        alpha = np.array(image)[:, :, 3]
        mask = alpha > 16
        ys, xs = np.where(mask)
        width = int(xs.max() - xs.min() + 1)
        height = int(ys.max() - ys.min() + 1)
        stats[family] = {
            "coverage": float(mask.mean()),
            "width": width,
            "height": height,
            "aspect": round(width / height, 2),
        }
    return stats


def build_family_sheet(metadata: dict, family: str, out_path: Path) -> None:
    shots = [shot for shot in metadata["shots"] if shot["experiment"] == family]
    if not shots:
        return
    title, subtitle = STUDY_TITLES[family]
    columns = len(shots)
    card_w = 250
    gap = 16
    margin = 32
    width = margin * 2 + columns * card_w + (columns - 1) * gap
    image_h = 200
    probe = Image.new("RGBA", (width, 10), BG)
    probe_draw = ImageDraw.Draw(probe)
    label_lines = [wrap(probe_draw, shot["label"], font(16, bold=True), card_w - 24) for shot in shots]
    setting_lines = [sum((wrap(probe_draw, line, font(12), card_w - 24) for line in shot["settings_lines"]), []) for shot in shots]
    card_h = 14 + max(len(lines) for lines in label_lines) * 20 + 8 + image_h + 10 + max(len(lines) for lines in setting_lines) * 16 + 30
    header_h = 124
    height = header_h + card_h + 64
    canvas = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width, title, subtitle)
    for index, shot in enumerate(shots):
        x = margin + index * (card_w + gap)
        y = header_h
        draw.rounded_rectangle((x, y, x + card_w, y + card_h), radius=16, fill=CARD, outline=CARD_LINE, width=2)
        cursor = y + 14
        for line in label_lines[index]:
            draw.text((x + 12, cursor), line, font=font(16, bold=True), fill=INK)
            cursor += 20
        cursor += 6
        paste_art(canvas, Path(metadata["renderDir"]) / shot["image"], (x + 12, cursor, card_w - 24, image_h))
        cursor += image_h + 8
        for line in setting_lines[index]:
            draw.text((x + 12, cursor), line, font=font(12), fill=MUTED)
            cursor += 16
    draw_footer(draw, width, height, FOOTER)
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"wrote {out_path}")


def coverage_bar(draw: ImageDraw.ImageDraw, x: int, y: int, width: int, value: float, color: tuple[int, int, int], label: str) -> None:
    draw.text((x, y), label, font=font(11), fill=MUTED)
    value_text = f"{value * 100:.1f}%"
    value_width = draw.textlength(value_text, font=font(12, bold=True))
    draw.text((x + width - value_width, y), value_text, font=font(12, bold=True), fill=INK)
    bar_y = y + 16
    draw.rounded_rectangle((x, bar_y, x + width, bar_y + 9), radius=4, fill=(52, 42, 78, 255))
    fill_w = max(4, int(width * min(1.0, value)))
    draw.rounded_rectangle((x, bar_y, x + fill_w, bar_y + 9), radius=4, fill=color)


def build_normalized_sheet(metadata: dict, stats: dict[str, dict[str, float]], out_path: Path) -> None:
    shots = {shot["name"]: shot for shot in metadata["shots"] if shot["experiment"] == "normalized"}
    width, height = 1180, 1320
    canvas = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    y = draw_header(
        draw, width,
        "Geometry-first result — normalized optical weight",
        "Selected revised forms from each geometry study, then scaled so every family occupies the same ~38% projected pixel coverage. "
        "Current textures range from 27.3% (orange) to 66.1% (green) coverage, so green dominates the cell while orange/red feel undersized.",
    )
    draw.rounded_rectangle((32, y, width - 32, y + 290), radius=18, fill=CARD, outline=CARD_LINE, width=2)
    lineup = shots.get("normalized-lineup")
    if lineup:
        paste_art(canvas, Path(metadata["renderDir"]) / lineup["image"], (48, y + 12, width - 96, 230))
    draw.text((48, y + 250), "green 3.4 · blue organic 2.35 · orange 1.50 · red arc 90° · purple lobes 0.12 · yellow plumper  |  all scaled to ~38% coverage", font=font(12), fill=MUTED)
    y += 312
    draw.text((32, y), "Current texture vs normalized geometry", font=font(20, bold=True), fill=INK)
    y += 34
    col_w = (width - 64 - 2 * 14) // 3
    row_h = 304
    for index, family in enumerate(ORDER):
        row, col = divmod(index, 3)
        x = 32 + col * (col_w + 14)
        cy = y + row * (row_h + 14)
        draw.rounded_rectangle((x, cy, x + col_w, cy + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((x + 14, cy + 12), metadata["familyLabels"][family], font=font(15, bold=True), fill=INK)
        current = stats[family]
        paste_art(canvas, ROOT / "public/assets/images" / BASELINE_FILES[family], (x + 14, cy + 42, 140, 140), CARD)
        normalized_shot = shots.get(f"normalized-{family}")
        if normalized_shot:
            paste_art(canvas, Path(metadata["renderDir"]) / normalized_shot["image"], (x + col_w - 154, cy + 42, 140, 140), CARD)
        draw.text((x + 14, cy + 188), "Current", font=font(12), fill=MUTED)
        draw.text((x + col_w - 154, cy + 188), "Normalized geometry", font=font(12), fill=SUCCESS)
        draw.text((x + 14, cy + 206), f"{current['width']}×{current['height']} bbox · aspect {current['aspect']:.2f}", font=font(11), fill=MUTED)
        info = metadata["opticalWeight"].get(family, {})
        normalized_cov = float(info.get("finalCoverage", 0.0))
        coverage_bar(draw, x + 14, cy + 228, col_w - 28, current["coverage"], ACCENT, "Current coverage")
        coverage_bar(draw, x + 14, cy + 264, col_w - 28, normalized_cov, SUCCESS, "Normalized geometry")
    draw_footer(
        draw, width, height,
        "Coverage = alpha-covered share of the canvas (current 256×256 PNGs; normalized 420×420 Cycles renders, orthographic 2.45 units). "
        "Optical-weight target 38% leaves sprite margin; normalization is a lookdev decision, not yet applied to production textures.",
    )
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"wrote {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--renders", default=str(ROOT / "docs/artwork/lookdev/geometry/renders"))
    parser.add_argument("--out", default=str(ROOT / "docs/artwork/lookdev/geometry"))
    args = parser.parse_args()
    renders = Path(args.renders).resolve()
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    metadata = json.loads((renders / "metadata.json").read_text(encoding="utf-8"))
    metadata["renderDir"] = str(renders)
    (out / "geometry-experiments.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    stats = current_stats()
    (out / "current-optical-weight.json").write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")
    for family in ORDER:
        build_family_sheet(metadata, family, out / f"{family}-geometry.png")
    build_normalized_sheet(metadata, stats, out / "geometry-normalized-six.png")


if __name__ == "__main__":
    main()
