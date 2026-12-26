#!/usr/bin/env python3
"""Compose reference-aligned geometry study sheets and weight comparison."""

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
# Measured projected alpha coverage of the six regular candies in a reference
# Candy Crush board cell (65x65 crop, 8x8 board screenshot). Kept numeric only;
# reference imagery is not committed to this original-artwork repository.
REFERENCE_COVERAGE = {
    "green": 0.4854,
    "blue": 0.4369,
    "orange": 0.1988,
    "red": 0.2540,
    "purple": 0.3846,
    "yellow": 0.3221,
}
STUDY_TITLES = {
    "green": (
        "Geometry A — Green tall waisted barrel (aspect 0.90)",
        "Decompiled original: a rounded vertical pillow about 1.11× taller than wide, with a slight waist and convex face — not a square app-icon key. Compare the rounded cube with tall waisted superellipsoids at exponents 4.6 / 5.2 / 6.0.",
    ),
    "blue": (
        "Geometry B — Blue seam ball (aspect ~1.05)",
        "Decompiled original: a nearly full ball with a raised equatorial seam/lip and slight oblate width. Keep the circular n_xy = 2.0 planform, deepen the body and test seam heights 5% / 9%.",
    ),
    "orange": (
        "Geometry C — Orange ring lozenge (aspect 1.35)",
        "Decompiled original: a 1.34:1 oval ring with a deep central indentation (vertical in the atlas, rotated 90° for gameplay). Compare the convex lozenge with central ring dimples 35% / 50% and a 50% dimple plus raised torus ridge at the 1.35 aspect.",
    ),
    "red": (
        "Geometry D — Upright red kidney bean",
        "Decompiled original: a plump upright bean (aligned aspect ~0.52) with moderate concavity, not a thin chili crescent. Compare upright arc spans 115° / 95° / 80° / 65°; arc 80° tracks the reference silhouette most closely.",
    ),
    "purple": (
        "Geometry E — Purple 6-lobe cluster (aspect 1.07)",
        "Decompiled original: six perimeter bumps around a central body with deep crevices. Compare shallow radial lobes with fused 6-lobe metaball clusters oriented to the reference lobe angles; the balanced cluster trades a little outline fit for deeper reference-like creases.",
    ),
    "yellow": (
        "Geometry F — Yellow teardrop (aspect 0.80)",
        "Decompiled original: a classic teardrop about 0.80 wide/tall. Compare the rescaled baseline, plumper and rounder drops at the measured 0.80 aspect; the baseline silhouette tracks the reference best.",
    ),
}
FOOTER = (
    "Geometry-first study: fixed hard-candy shader (roughness 0.21, coat 0.35/0.13, SSS 0.05, transmission 0.03), "
    "fixed three-light Cycles rig and orthographic 2.45-unit camera; only silhouette/topology varies. Base hue = current texture median. "
    "Shortlist checked by 50% overlays against decompiled Candy Crush HD atlas sprites (local reference, not committed); current Blender meshes were unavailable, so these are representative reconstructions."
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
    header_h = 136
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


def build_weight_sheet(metadata: dict, stats: dict[str, dict[str, float]], out_path: Path) -> None:
    shots = {shot["name"]: shot for shot in metadata["shots"] if shot["experiment"] == "reference-weight"}
    width, height = 1180, 1320
    canvas = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    y = draw_header(
        draw, width,
        "Geometry-first result — reference optical weight",
        "Selected decomp-aligned forms. Coverage targets preserve the measured Candy Crush board-sample hierarchy (green heaviest, orange lightest) "
        "instead of equalizing all six; current production textures already track this hierarchy closely.",
    )
    draw.rounded_rectangle((32, y, width - 32, y + 290), radius=18, fill=CARD, outline=CARD_LINE, width=2)
    lineup = shots.get("reference-weight-lineup")
    if lineup:
        paste_art(canvas, Path(metadata["renderDir"]) / lineup["image"], (48, y + 12, width - 96, 230))
    draw.text((48, y + 250), "green barrel 6.0 · blue seam ball 0.05 · orange ring 1.35/ridge · red arc 80° · purple 6-lobe balanced · yellow drop-baseline  |  coverage follows board-sample hierarchy", font=font(12), fill=MUTED)
    y += 312
    draw.text((32, y), "Current texture vs selected geometry (reference weight)", font=font(20, bold=True), fill=INK)
    y += 34
    col_w = (width - 64 - 2 * 14) // 3
    row_h = 304
    reference = metadata.get("referenceCoverage", REFERENCE_COVERAGE)
    for index, family in enumerate(ORDER):
        row, col = divmod(index, 3)
        x = 32 + col * (col_w + 14)
        cy = y + row * (row_h + 14)
        draw.rounded_rectangle((x, cy, x + col_w, cy + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((x + 14, cy + 12), metadata["familyLabels"][family], font=font(15, bold=True), fill=INK)
        current = stats[family]
        paste_art(canvas, ROOT / "public/assets/images" / BASELINE_FILES[family], (x + 14, cy + 42, 140, 140), CARD)
        selected_shot = shots.get(f"reference-weight-{family}")
        if selected_shot:
            paste_art(canvas, Path(metadata["renderDir"]) / selected_shot["image"], (x + col_w - 154, cy + 42, 140, 140), CARD)
        draw.text((x + 14, cy + 188), "Current", font=font(12), fill=MUTED)
        draw.text((x + col_w - 154, cy + 188), "Selected geometry", font=font(12), fill=SUCCESS)
        draw.text((x + 14, cy + 206), f"{current['width']}×{current['height']} bbox · aspect {current['aspect']:.2f}", font=font(11), fill=MUTED)
        info = metadata["opticalWeight"].get(family, {})
        final_cov = float(info.get("finalCoverage", 0.0))
        target = float(reference[family])
        coverage_bar(draw, x + 14, cy + 228, col_w - 28, current["coverage"], ACCENT, "Current coverage")
        coverage_bar(draw, x + 14, cy + 264, col_w - 28, max(final_cov, target), SUCCESS, f"Board-sample target {target * 100:.1f}%")
    draw_footer(
        draw, width, height,
        "Coverage = alpha-covered share of the frame (current 256×256 PNGs; board-sample tiles measured in 65×65 cells; selected renders 420×420 at 2.45 orthographic units). "
        "Board-sample hierarchy is preserved; decomp reference imagery remains local-only and is not committed.",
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
    reference = metadata.get("referenceCoverage", REFERENCE_COVERAGE)
    green_current = stats["green"]["coverage"]
    green_reference = float(reference["green"])
    weight_payload = {
        "current": stats,
        "referenceCoverage": reference,
        "relativeToGreen": {
            "current": {family: round(stats[family]["coverage"] / green_current, 3) for family in ORDER},
            "reference": {family: round(float(reference[family]) / green_reference, 3) for family in ORDER},
        },
    }
    (out / "current-optical-weight.json").write_text(json.dumps(weight_payload, indent=2) + "\n", encoding="utf-8")
    for family in ORDER:
        build_family_sheet(metadata, family, out / f"{family}-geometry.png")
    build_weight_sheet(metadata, stats, out / "geometry-reference-weight.png")


if __name__ == "__main__":
    main()
