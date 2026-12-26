#!/usr/bin/env python3
"""Compose labeled lookdev comparison sheets from Cycles render output."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
BG = (23, 19, 34, 255)
CARD = (33, 27, 51, 255)
CARD_LINE = (67, 54, 94, 255)
INK = (246, 240, 255)
MUTED = (184, 169, 204)
ACCENT = (232, 108, 174)
SUCCESS = (112, 214, 165)
BASELINE_MAP = {
    "hard_candy": "candy-red-normal.png",
    "gummy_fish": "candy-blue-fish.png",
    "chocolate": "blocker-chocolate.png",
    "frosting": "blocker-frosting-1.png",
    "licorice": "blocker-licorice.png",
    "jelly": "underlay-jelly-1.png",
}


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial Bold.ttf" if bold else "/Library/Fonts/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def wrap(draw: ImageDraw.ImageDraw, text: str, face: ImageFont.FreeTypeFont, width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if draw.textlength(candidate, font=face) <= width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines or [""]


def paste_art(canvas: Image.Image, path: Path, box: tuple[int, int, int, int], card_color: tuple[int, int, int, int] = CARD) -> None:
    """Composite a transparent render or opaque PNG centered inside box without distortion."""
    left, top, width, height = box
    art = Image.open(path).convert("RGBA")
    art.thumbnail((width, height), Image.Resampling.LANCZOS)
    tile = Image.new("RGBA", (width, height), card_color)
    ox = (width - art.width) // 2
    oy = (height - art.height) // 2
    tile.alpha_composite(art, (ox, oy))
    canvas.alpha_composite(tile, (left, top))


def draw_header(draw: ImageDraw.ImageDraw, width: int, title: str, subtitle: str) -> int:
    draw.text((32, 26), title, font=font(30, bold=True), fill=INK)
    y = 68
    for line in wrap(draw, subtitle, font(14), width - 64):
        draw.text((32, y), line, font=font(14), fill=MUTED)
        y += 20
    return y + 10


def draw_footer(draw: ImageDraw.ImageDraw, width: int, height: int, text: str) -> None:
    face = font(12)
    lines = wrap(draw, text, face, width - 64)
    y = height - 18 - len(lines) * 16
    for line in lines:
        draw.text((32, y), line, font=face, fill=MUTED)
        y += 16


def build_experiment_sheet(metadata: dict, experiment: str, title: str, subtitle: str, columns: int, out_path: Path, image_h: int, image_w: int) -> None:
    shots = [shot for shot in metadata["shots"] if shot["experiment"] == experiment]
    if not shots:
        return
    card_w = max(image_w + 36, 250) if columns <= 2 else image_w + 28
    card_gap = 16
    margin = 32
    width = margin * 2 + columns * card_w + (columns - 1) * card_gap
    rows = (len(shots) + columns - 1) // columns
    # Estimate card content height dynamically.
    probe = Image.new("RGBA", (width, 10), BG)
    probe_draw = ImageDraw.Draw(probe)
    label_lines = [wrap(probe_draw, shot["label"], font(16, bold=True), card_w - 24) for shot in shots]
    setting_lines = [sum((wrap(probe_draw, line, font(12), card_w - 24) for line in shot["settings_lines"]), []) for shot in shots]
    note_lines = [wrap(probe_draw, shot.get("notes", ""), font(12), card_w - 24) if shot.get("notes") else [] for shot in shots]
    max_card_h = 0
    for index, shot in enumerate(shots):
        h = 14 + len(label_lines[index]) * 20 + 8 + image_h + 10 + len(setting_lines[index]) * 16 + 6 + len(note_lines[index]) * 15 + 12
        max_card_h = max(max_card_h, h)
    height = 130 + rows * (max_card_h + card_gap) + 46
    canvas = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    header_bottom = draw_header(draw, width, title, subtitle)
    for index, shot in enumerate(shots):
        row, col = divmod(index, columns)
        x = margin + col * (card_w + card_gap)
        y = header_bottom + row * (max_card_h + card_gap)
        draw.rounded_rectangle((x, y, x + card_w, y + max_card_h), radius=16, fill=CARD, outline=CARD_LINE, width=2)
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
        if note_lines[index]:
            cursor += 4
            for line in note_lines[index]:
                draw.text((x + 12, cursor), line, font=font(12), fill=(205, 190, 226))
                cursor += 15
    draw_footer(
        draw, width, height,
        f"Blender {metadata['blenderVersion']} | Cycles CPU | {metadata['defaultSamples']} samples | transparent film | 8-bit RGBA | "
        "orthographic camera | world neutral gray 0.15 (0.50 in Environment + key) | proposed experimental starting points, not verified King settings.",
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"wrote {out_path}")


def build_hero_sheet(metadata: dict, out_path: Path) -> None:
    shots = {shot["name"]: shot for shot in metadata["shots"]}
    hero = shots.get("hero-lineup")
    if not hero:
        return
    width, height = 1160, 980
    canvas = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    y = draw_header(draw, width, "Candy Match Puzzle — Cycles lookdev production start", "Canonical six-family studio scene with proposed starting materials, Khronos PBR Neutral view transform and the three-light rig. Compare against baseline artwork before adopting any material or pipeline change.")
    # Hero lineup
    draw.rounded_rectangle((32, y, width - 32, y + 360), radius=18, fill=CARD, outline=CARD_LINE, width=2)
    paste_art(canvas, Path(metadata["renderDir"]) / hero["image"], (48, y + 12, width - 96, 300))
    draw.text((48, y + 322), "Camera: orthographic 12.6 units | Main: 840x360 | Film transparent | Cycles 48 samples | Khronos PBR Neutral", font=font(12), fill=MUTED)
    y += 378
    # Material table cards
    draw.text((32, y), "Production starting materials", font=font(20, bold=True), fill=INK)
    y += 34
    cards = [
        ("hard_candy", "Hard candy", ACCENT),
        ("gummy_fish", "Gummy fish", (80, 175, 255)),
        ("chocolate", "Chocolate + sprinkles", (196, 132, 84)),
        ("frosting", "Piped frosting", (245, 226, 202)),
        ("licorice", "Licorice", (170, 140, 190)),
        ("jelly", "Jelly tile", (255, 140, 198)),
    ]
    col_w = (width - 64 - 2 * 14) // 3
    row_h = 150
    for index, (slot, label, color) in enumerate(cards):
        row, col = divmod(index, 3)
        x = 32 + col * (col_w + 14)
        cy = y + row * (row_h + 14)
        draw.rounded_rectangle((x, cy, x + col_w, cy + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.rectangle((x + 14, cy + 16, x + 20, cy + 40), fill=color)
        draw.text((x + 28, cy + 14), label, font=font(16, bold=True), fill=INK)
        material = metadata["materials"][slot]
        lines = [
            f"Base {material['base_hex']}  |  roughness {material['roughness']:.2f}  |  IOR {material['ior']}",
            f"Coat {material['coat']:.2f} / rough {material['coat_roughness']:.2f}  |  SSS {material['subsurface']:.2f}  |  transmission {material['transmission']:.2f}",
        ]
        ly = cy + 44
        for line in lines:
            for wrapped in wrap(draw, line, font(12), col_w - 28):
                draw.text((x + 14, ly), wrapped, font=font(12), fill=MUTED)
                ly += 16
    y += 2 * (row_h + 14) + 6
    for line in wrap(draw, "Caveats: settings are proposed experiments, not recovered King production values. The jelly tile uses a hybrid SSS + transmission starting point because pure transmission rendered dark/nearly opaque against transparent film; compare with composited passes or a runtime shader before production use. Baseline textures remain untouched.", font(12), width - 64):
        draw.text((32, y), line, font=font(12), fill=MUTED)
        y += 16
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"wrote {out_path}")


def build_baseline_sheet(metadata: dict, out_path: Path) -> None:
    images_dir = ROOT / "public/assets/images"
    shots = {shot["name"]: shot for shot in metadata["shots"] if shot["experiment"] == "hero_closeups"}
    order = ["hard_candy", "gummy_fish", "chocolate", "frosting", "licorice", "jelly"]
    width, height = 1160, 760
    canvas = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    y = draw_header(draw, width, "Baseline texture vs Cycles lookdev start", "Repository 256x256 EEVEE textures (left) compared with the new Cycles production-start closeups (right), object by object. This is look development, not a replacement asset pass.")
    card_w = (width - 64 - 2 * 14) // 3
    card_h = 260
    for index, slot in enumerate(order):
        row, col = divmod(index, 3)
        x = 32 + col * (card_w + 14)
        cy = y + row * (card_h + 14)
        draw.rounded_rectangle((x, cy, x + card_w, cy + card_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((x + 14, cy + 12), metadata["slotLabels"][slot], font=font(15, bold=True), fill=INK)
        paste_art(canvas, images_dir / BASELINE_MAP[slot], (x + 12, cy + 40, 150, 150), CARD)
        closeup = shots.get(f"production-{index + 1:02d}-{slot}")
        if closeup:
            paste_art(canvas, Path(metadata["renderDir"]) / closeup["image"], (x + 174, cy + 40, 150, 150), CARD)
        draw.text((x + 12, cy + 198), "Current texture", font=font(12), fill=MUTED)
        draw.text((x + 174, cy + 198), "Cycles lookdev", font=font(12), fill=SUCCESS if slot != "jelly" else (255, 209, 150))
        note = "Hybrid SSS + transmission start; revisit translucent pass." if slot == "jelly" else "Cycles: same geometry, camera and studio rig as the lineup."
        draw.text((x + 14, cy + 222), note, font=font(11), fill=MUTED)
    draw_footer(draw, width, height, "Cycles CPU | 48 samples | Khronos PBR Neutral | orthographic 2.45 units | transparent film | world neutral gray 0.15 | Background: repository originals. Lookdev renders are experimental and not wired into the game.")
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"wrote {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--renders", default=str(ROOT / "docs/artwork/lookdev/renders"))
    parser.add_argument("--out", default=str(ROOT / "docs/artwork/lookdev"))
    args = parser.parse_args()
    renders = Path(args.renders).resolve()
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    metadata = json.loads((renders / "metadata.json").read_text(encoding="utf-8"))
    metadata["renderDir"] = str(renders)
    # Keep a copy of the complete settings next to the sheets.
    (out / "lookdev-experiments.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")

    build_experiment_sheet(
        metadata, "lighting", "Experiment A — Lighting contributions",
        "Same production materials and geometry; key/fill/rim visibility and environment illumination vary. Watch highlight shape, ambient fill in shaded regions and edge separation.",
        columns=2, out_path=out / "lighting-study.png", image_w=380, image_h=163,
    )
    build_experiment_sheet(
        metadata, "roughness", "Experiment B — Hard candy roughness",
        "Hard candy closeup; roughness varies while coat 0.35, coat roughness 0.13, SSS 0.05 and transmission 0.03 are held constant. Watch highlight width and edge contrast.",
        columns=4, out_path=out / "roughness-study.png", image_w=200, image_h=200,
    )
    build_experiment_sheet(
        metadata, "coat", "Experiment C — Hard candy coat weight",
        "Hard candy closeup; coat weight varies while roughness 0.21, coat roughness 0.13, SSS 0.05 and transmission 0.03 are held constant. Separate shell gloss from body shading.",
        columns=4, out_path=out / "coat-study.png", image_w=200, image_h=200,
    )
    build_experiment_sheet(
        metadata, "subsurface", "Experiment D — Gummy fish subsurface",
        "Gummy fish closeup; subsurface weight varies while roughness 0.27, coat 0.22 and transmission 0.18 are held constant. Look for luminous edges versus glassy body tint.",
        columns=4, out_path=out / "subsurface-study.png", image_w=200, image_h=200,
    )
    build_experiment_sheet(
        metadata, "color", "Experiment E — Color management",
        "Same production materials and full studio rig; only the view transform changes. Compare saturation retention, highlight roll-off and readability at gameplay size.",
        columns=1, out_path=out / "color-management-study.png", image_w=520, image_h=223,
    )
    build_hero_sheet(metadata, out / "lookdev-hero.png")
    build_baseline_sheet(metadata, out / "baseline-vs-lookdev.png")


if __name__ == "__main__":
    main()
