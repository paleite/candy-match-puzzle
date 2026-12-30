#!/usr/bin/env python3
"""Build review sheets for the procedural victory star exploration.

Reads the Blender master renders from `docs/artwork/victory-stars/masters/`
and metadata from `renders/metadata.json`, writes alpha-aware 256px candidate
sprites under `candidates/`, and composes the design-review contact sheets.

Run: python3 tools/build_victory_star_sheets.py
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from build_sprites import resize_premultiplied  # noqa: E402

OUT = ROOT / 'docs' / 'artwork' / 'victory-stars'
SOURCE = ROOT / 'docs' / 'artwork' / 'source'
FONT_BOLD = '/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf'
FONT_BODY = '/System/Library/Fonts/Supplemental/Arial.ttf'

BG = '#FFF6FC'
CARD = '#FFFFFF'
CARD_BORDER = '#E8D3F0'
INK = '#4E2859'
MUTED = '#7D4A86'
ACCENT = '#6B2A75'

# Keep in sync with src/ui/victory-star-layout.ts (PR #16).
VICTORY_STAR_LAYOUT = [
    {'x': 66, 'y': 133, 'scale': 0.78, 'rotation': -30},
    {'x': 173, 'y': 103, 'scale': 1.08, 'rotation': 19.5},
    {'x': 280, 'y': 73, 'scale': 1.38, 'rotation': -13.5},
]
REFERENCE = (360, 205)
BASE_STAR_UNITS = 94

# CSS at a 390 x 540 viewport: modal width 374, border 4, padding 17.28 each,
# `.victory-stars` width = min(100%, 360px, 42vh) = 226.8px.
NARROW_STARS_WIDTH = 226.8
DESKTOP_STARS_WIDTH = 360.0


def font(size: int, bold: bool = False):
    path = FONT_BOLD if bold else FONT_BODY
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def load_meta():
    return json.loads((OUT / 'renders' / 'metadata.json').read_text())


def rounded_card(draw, box, radius=18, fill=CARD, outline=CARD_BORDER, width=2):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def text_center(draw, cx, y, text, fnt, fill=INK):
    width = draw.textbbox((0, 0), text, font=fnt)[2]
    draw.text((cx - width / 2, y), text, font=fnt, fill=fill)


def alpha_stats(image: Image.Image):
    alpha = np.asarray(image.getchannel('A'), dtype=np.float32)
    ys, xs = np.where(alpha > 8)
    if len(xs) == 0:
        return {'bbox': None, 'center': None}
    bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
    cx = (bbox[0] + bbox[2]) / 2
    cy = (bbox[1] + bbox[3]) / 2
    w, h = image.size
    return {
        'bbox': bbox,
        'bboxWidthFraction': round((bbox[2] - bbox[0]) / w, 4),
        'bboxHeightFraction': round((bbox[3] - bbox[1]) / h, 4),
        'centerOffsetFromCanvas': [round(cx - w / 2, 2), round(cy - h / 2, 2)],
        'coverage': round(float((alpha > 8).mean()), 4),
    }


def prepare_candidates(meta):
    """Downsample masters to 256px candidate sprites and report alpha stats."""
    cand_dir = OUT / 'candidates'
    cand_dir.mkdir(parents=True, exist_ok=True)
    images = {}
    stats = {}
    for shot in meta['shots']:
        master = Image.open(OUT / shot['file']).convert('RGBA')
        image = resize_premultiplied(master, 256, 256)
        rel = Path('candidates') / f'{shot["slug"]}-{shot["state"]}.png'
        image.save(OUT / rel)
        images[(shot['id'], shot['state'])] = image
        stats[f'{shot["id"]}-{shot["state"]}'] = {
            'file': str(rel),
            **alpha_stats(image),
        }
    return images, stats


def contact_sheet(meta, images):
    candidates = meta['candidates']
    cols = 4
    rows = math.ceil(len(candidates) / cols)
    tile_w, tile_h = 360, 424
    margin, gap, header = 28, 16, 78
    width = margin * 2 + cols * tile_w + (cols - 1) * gap
    height = header + margin + rows * tile_h + (rows - 1) * gap
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 20), 'Victory reward stars — geometry exploration', font=font(30, True), fill=INK)
    draw.text((margin, 55), 'Eight inflated candy candidates under the shared authentic yellow-candy material, lighting rig and orthographic camera. VS-01…VS-08 are stable explorer IDs.',
              font=font(14), fill=MUTED)
    for index, candidate in enumerate(candidates):
        col, row = index % cols, index // cols
        x = margin + col * (tile_w + gap)
        y = header + row * (tile_h + gap)
        rounded_card(draw, (x, y, x + tile_w, y + tile_h))
        sprite = resize_premultiplied(images[(candidate['id'], 'filled')], 236, 236)
        canvas.paste(sprite, (x + (tile_w - 236) // 2, y + 14), sprite)
        p = candidate['params']
        text_center(draw, x + tile_w / 2, y + 258, f"{candidate['id']} | {candidate['label']}", font(20, True), INK)
        lines = [
            f"inner {p['inner_radius']:.2f} | arm full {p['arm_fullness']:.2f} | tip {p['outer_tip_roundness']:.2f} | corner {p['inner_corner_roundness']:.2f}",
            f"thickness {p['thickness']:.2f} | front/back {p['front_inflation']:.2f}/{p['back_inflation']:.2f} | arm bulge {p['arm_surface_bulge']:.2f}",
            f"orientation x/y/z {p['orientation']['x']:g}° / {p['orientation']['y']:g}° / {p['orientation']['z']:g}°",
        ]
        for line_index, line in enumerate(lines):
            text_center(draw, x + tile_w / 2, y + 294 + line_index * 21, line, font(11), MUTED)
    canvas.save(OUT / 'candidate-contact-sheet.png')


def filled_empty_sheet(meta, images):
    production_filled = Image.open(SOURCE / 'ui-star-filled.png').convert('RGBA')
    production_empty = Image.open(SOURCE / 'ui-star-empty.png').convert('RGBA')
    entries = [
        (c['id'], c['label'], images[(c['id'], 'filled')], images[(c['id'], 'empty')])
        for c in meta['candidates']
    ]
    entries.append(('Current', 'Production baseline', production_filled, production_empty))
    cols = 3
    rows = math.ceil(len(entries) / cols)
    tile_w, tile_h = 330, 258
    margin, gap, header = 28, 16, 78
    width = margin * 2 + cols * tile_w + (cols - 1) * gap
    height = header + margin + rows * tile_h + (rows - 1) * gap
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 20), 'Filled / empty state parity', font=font(30, True), fill=INK)
    draw.text((margin, 55), 'Every pair shares identical geometry, orientation, camera framing, pivot and 256px sprite dimensions. Only the material changes.',
              font=font(15), fill=MUTED)
    for index, (cid, label, filled, empty) in enumerate(entries):
        col, row = index % cols, index // cols
        x = margin + col * (tile_w + gap)
        y = header + row * (tile_h + gap)
        rounded_card(draw, (x, y, x + tile_w, y + tile_h))
        for state_index, (sprite, state_label) in enumerate(((filled, 'FILLED'), (empty, 'EMPTY'))):
            thumb = resize_premultiplied(sprite, 132, 132)
            sx = x + 20 + state_index * 150
            canvas.paste(thumb, (sx + 9, y + 18), thumb)
            text_center(draw, sx + 75, y + 158, state_label, font(12, True), ACCENT if state_index == 0 else MUTED)
        text_center(draw, x + tile_w / 2, y + 192, f'{cid} | {label}', font(18, True), INK)
        text_center(draw, x + tile_w / 2, y + 220, 'same silhouette | same pivot', font(11), MUTED)
    canvas.save(OUT / 'filled-empty-comparison.png')


def context_sheet(meta, images):
    existing = [
        ('Yellow normal', 'candy-yellow-normal.png'),
        ('Yellow striped H', 'candy-yellow-horizontal.png'),
        ('Yellow striped V', 'candy-yellow-vertical.png'),
        ('Yellow wrapped', 'candy-yellow-wrapped.png'),
        ('Yellow fish', 'candy-yellow-fish.png'),
        ('Color bomb', 'candy-color-bomb.png'),
        ('Hammer', 'booster-hammer.png'),
        ('Free switch', 'booster-free-switch.png'),
        ('Stripe brush', 'booster-stripe-brush.png'),
        ('Extra moves', 'booster-extra-moves.png'),
        ('Start color bomb', 'booster-start-color-bomb.png'),
        ('Start striped+wrapped', 'booster-start-striped-wrapped.png'),
        ('Current star filled', 'ui-star-filled.png'),
        ('Current star empty', 'ui-star-empty.png'),
    ]
    tile_w, tile_h = 150, 154
    margin, gap = 28, 10
    cols = 7
    rows_existing = math.ceil(len(existing) / cols)
    header = 70
    width = margin * 2 + cols * tile_w + (cols - 1) * gap
    height = header + rows_existing * tile_h + 120 + 2 * tile_h + 80
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 18), 'Star candidates alongside the existing candy, booster and UI artwork', font=font(27, True), fill=INK)
    draw.text((margin, 50), 'All artwork below is shown at the same 112px runtime display size. Existing candy, booster and current-star files come from docs/artwork/source/.',
              font=font(13), fill=MUTED)

    def draw_grid(items, start_y, label_key):
        for index, item in enumerate(items):
            col, row = index % cols, index // cols
            x = margin + col * (tile_w + gap)
            y = start_y + row * tile_h
            rounded_card(draw, (x, y, x + tile_w, y + tile_h), radius=14)
            label, sprite = item
            if sprite.width > 112 or sprite.height > 112:
                sprite = resize_premultiplied(sprite.convert('RGBA'), 112, 112)
            else:
                sprite = sprite.convert('RGBA')
            canvas.paste(sprite, (x + (tile_w - 112) // 2, y + 8), sprite)
            text_center(draw, x + tile_w / 2, y + 126, label, font(10, True), MUTED)

    existing_items = [(label, Image.open(SOURCE / filename).convert('RGBA')) for label, filename in existing]
    draw_grid(existing_items, header, 'existing')
    section2_y = header + rows_existing * tile_h + 24
    draw.text((margin, section2_y), 'Proposed star candidates (filled, 112px display size)', font=font(18, True), fill=INK)
    candidate_items = [(f"{c['id']} | {c['label']}", images[(c['id'], 'filled')]) for c in meta['candidates']]
    draw_grid(candidate_items, section2_y + 34, 'candidate')
    canvas.save(OUT / 'candidates-with-candies-boosters.png')


def cover_image(image: Image.Image, size):
    return ImageOps.fit(image, size, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))


def transform_sprite(sprite: Image.Image, size: tuple[float, float], rotation_deg: float):
    """Premultiplied-alpha resize + CSS-equivalent Z rotation."""
    target_w, target_h = int(round(size[0])), int(round(size[1]))
    scaled = resize_premultiplied(sprite, target_w, target_h)
    if abs(rotation_deg) < 1e-6:
        return scaled
    arr = np.asarray(scaled, dtype=np.float32) / 255.0
    alpha = arr[..., 3]
    prem = [arr[..., c] * alpha for c in range(3)]
    # PIL rotates counter-clockwise for positive angles; CSS rotates clockwise.
    angle = -rotation_deg
    rotated_alpha = np.asarray(
        Image.fromarray(alpha, mode='F').rotate(angle, resample=Image.Resampling.BICUBIC, expand=True),
        dtype=np.float32,
    )
    rotated_prem = [
        np.asarray(Image.fromarray(channel, mode='F').rotate(angle, resample=Image.Resampling.BICUBIC, expand=True),
                   dtype=np.float32)
        for channel in prem
    ]
    out = np.zeros((*rotated_alpha.shape, 4), dtype=np.float32)
    safe = np.where(rotated_alpha > 1e-5, rotated_alpha, 1.0)
    for c in range(3):
        out[..., c] = np.clip(rotated_prem[c] / safe, 0.0, 1.0)
    out[..., 3] = np.clip(rotated_alpha, 0.0, 1.0)
    out8 = np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(out8, mode='RGBA')


def compose_panel(images, candidate_id, stars, panel_size, panel_source):
    panel = cover_image(panel_source, panel_size).convert('RGBA')
    # Scale composition mapping from the 360 x 205 reference.
    sx = panel_size[0] / REFERENCE[0]
    sy = panel_size[1] / REFERENCE[1]
    base_px = panel_size[0] * BASE_STAR_UNITS / REFERENCE[0]
    for index, slot in enumerate(VICTORY_STAR_LAYOUT):
        state = 'filled' if index < stars else 'empty'
        size_px = base_px * slot['scale']
        sprite = transform_sprite(images[(candidate_id, state)], (size_px, size_px), slot['rotation'])
        cx = slot['x'] * sx
        cy = slot['y'] * sy
        px = int(round(cx - sprite.width / 2))
        py = int(round(cy - sprite.height / 2))
        panel.alpha_composite(sprite, (px, py))
    return panel.convert('RGB')


def composition_sheet(meta, images, shortlist=False):
    panel_source = Image.open(SOURCE / 'ui-panel.png').convert('RGBA')
    candidates = meta['candidates'] if not shortlist else [c for c in meta['candidates'] if c['id'] in {'VS-01', 'VS-06', 'VS-07', 'VS-08'}]
    if shortlist:
        panel_w, panel_h = 360, 205
        cols, gap, margin, header = len(candidates), 22, 28, 96
    else:
        panel_w, panel_h = 300, 171
        cols, gap, margin, header = len(candidates), 12, 24, 96
    row_label_w = 72
    total_w = margin * 2 + row_label_w + cols * panel_w + (cols - 1) * gap
    row_h = panel_h + 38
    total_h = header + 3 * row_h + margin
    canvas = Image.new('RGB', (total_w, total_h), BG)
    draw = ImageDraw.Draw(canvas)
    title = 'Ascending victory composition (1, 2 and 3 earned stars)' if shortlist else 'Ascending victory composition — all eight candidates'
    draw.text((margin, 18), title, font=font(28, True), fill=INK)
    draw.text((margin, 54), 'PR #16 reference: 360 × 205, centers (66,133)/(173,103)/(280,73), scales .78/1.08/1.38, Z rotations −30°/+19.5°/−13.5°. Unearned slots show the empty state.',
              font=font(12), fill=MUTED)
    for col, candidate in enumerate(candidates):
        x = margin + row_label_w + col * (panel_w + gap)
        text_center(draw, x + panel_w / 2, header - 18, f"{candidate['id']} | {candidate['label']}", font(14, True), INK)
    for row, stars in enumerate((1, 2, 3)):
        y = header + row * row_h
        label = f'{stars} star' + ('' if stars == 1 else 's')
        draw.text((margin, y + panel_h / 2 - 10), label, font=font(16, True), fill=ACCENT)
        for col, candidate in enumerate(candidates):
            x = margin + row_label_w + col * (panel_w + gap)
            panel = compose_panel(images, candidate['id'], stars, (panel_w, panel_h), panel_source)
            canvas.paste(panel, (x, y))
            draw.rectangle((x - 1, y - 1, x + panel_w, y + panel_h), outline='#E2C2EC', width=1)
    name = 'ascending-composition-shortlist.png' if shortlist else 'ascending-composition-all-candidates.png'
    canvas.save(OUT / name)


def actual_sizes_sheet(meta, images):
    margin, header = 28, 106
    row_h = 112
    width = 920
    height = header + len(meta['candidates']) * row_h + 44
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 18), 'Candidates at actual in-game display sizes', font=font(27, True), fill=INK)
    draw.text((margin, 52), 'PR #16 composition at a 390 × 540 viewport: star display widths 46 / 64 / 82 px. Empties shown at the same sizes.',
              font=font(12), fill=MUTED)
    x_label, x_filled, x_empty = margin, margin + 210, margin + 470
    draw.text((x_filled, 78), 'FILLED  46 / 64 / 82 px', font=font(11, True), fill=ACCENT)
    draw.text((x_empty, 78), 'EMPTY  46 / 64 / 82 px', font=font(11, True), fill=MUTED)
    sizes = [BASE_STAR_UNITS * slot['scale'] / REFERENCE[0] * NARROW_STARS_WIDTH
             for slot in VICTORY_STAR_LAYOUT]
    for index, candidate in enumerate(meta['candidates']):
        y = header + index * row_h
        draw.text((x_label, y + 42), f"{candidate['id']}\n{candidate['label']}", font=font(14, True), fill=INK, spacing=4)
        for state, start_x in (('filled', x_filled), ('empty', x_empty)):
            cursor = start_x
            for size in sizes:
                sprite = resize_premultiplied(images[(candidate['id'], state)], int(round(size)), int(round(size)))
                canvas.paste(sprite, (cursor, y + (row_h - sprite.height) // 2), sprite)
                cursor += int(round(size)) + 22
        draw.line((margin, y + row_h - 1, width - margin, y + row_h - 1), fill='#F0DDEE', width=1)
    draw.text((margin, height - 32),
              'Desktop 900px height uses 360px composition width: 73 / 102 / 130 px. Assets contain transparent padding around the visual pivot.',
              font=font(11), fill=MUTED)
    canvas.save(OUT / 'actual-sizes.png')


def main():
    meta = load_meta()
    images, stats = prepare_candidates(meta)
    contact_sheet(meta, images)
    filled_empty_sheet(meta, images)
    context_sheet(meta, images)
    composition_sheet(meta, images, shortlist=False)
    composition_sheet(meta, images, shortlist=True)
    actual_sizes_sheet(meta, images)
    summary = {
        'candidateSprites': stats,
        'filledEmptyParity': {
            c['id']: {
                'bboxMatch': stats[f"{c['id']}-filled"]['bbox'] == stats[f"{c['id']}-empty"]['bbox'],
                'centerMatch': stats[f"{c['id']}-filled"]['centerOffsetFromCanvas'] == stats[f"{c['id']}-empty"]['centerOffsetFromCanvas'],
            }
            for c in meta['candidates']
        },
        'actualDisplaySizes390x540': [
            round(BASE_STAR_UNITS * slot['scale'] / REFERENCE[0] * NARROW_STARS_WIDTH, 2)
            for slot in VICTORY_STAR_LAYOUT
        ],
        'actualDisplaySizesDesktop': [
            round(BASE_STAR_UNITS * slot['scale'] / REFERENCE[0] * DESKTOP_STARS_WIDTH, 2)
            for slot in VICTORY_STAR_LAYOUT
        ],
    }
    (OUT / 'renders' / 'sheet-metadata.json').write_text(json.dumps(summary, indent=2) + '\n')
    # Compact printed summary for verification logs.
    print('filled/empty bbox parity:', all(v['bboxMatch'] for v in summary['filledEmptyParity'].values()))
    print('actual sizes 390x540:', summary['actualDisplaySizes390x540'])
    print('actual sizes desktop:', summary['actualDisplaySizesDesktop'])
    for c in meta['candidates']:
        s = stats[f"{c['id']}-filled"]
        print(c['id'], 'bbox', s['bbox'], 'coverage', s['coverage'], 'center', s['centerOffsetFromCanvas'])
    print('wrote sheets to', OUT)


if __name__ == '__main__':
    main()
