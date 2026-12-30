#!/usr/bin/env python3
"""Build review sheets for the organic jelly victory star exploration.

Reads Blender masters from `docs/artwork/victory-stars/masters/` and metadata
from `renders/metadata.json`, writes alpha-aware 256px candidate sprites under
`candidates/`, and composes contact, state, context, composition and actual-size
review sheets.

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
NARROW_STARS_WIDTH = 226.8
DESKTOP_STARS_WIDTH = 360.0
SHORTLIST = {'JVS-01', 'JVS-03', 'JVS-05', 'JVS-06'}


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
            'faceVisible': shot['faceVisible'],
            'materialState': shot['materialState'],
            **alpha_stats(image),
        }
    return images, stats


def contact_sheet(meta, images):
    candidates = meta['candidates']
    cols = 4
    rows = math.ceil(len(candidates) / cols)
    tile_w, tile_h = 370, 448
    margin, gap, header = 28, 16, 86
    width = margin * 2 + cols * tile_w + (cols - 1) * gap
    height = header + margin + rows * tile_h + (rows - 1) * gap
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 18), 'Organic jelly victory stars | geometry and material studies', font=font(28, True), fill=INK)
    draw.text((margin, 52), 'Eight smiling candidates under the shared authentic lighting rig, camera and color management. JVS-01...JVS-08 are stable explorer IDs.',
              font=font(13), fill=MUTED)
    for index, candidate in enumerate(candidates):
        col, row = index % cols, index // cols
        x = margin + col * (tile_w + gap)
        y = header + row * (tile_h + gap)
        rounded_card(draw, (x, y, x + tile_w, y + tile_h))
        sprite = resize_premultiplied(images[(candidate['id'], 'filled-smile')], 236, 236)
        canvas.paste(sprite, (x + (tile_w - 236) // 2, y + 12), sprite)
        p = candidate['params']
        text_center(draw, x + tile_w / 2, y + 254, f"{candidate['id']} | {candidate['label']}", font(19, True), INK)
        text_center(draw, x + tile_w / 2, y + 281, candidate['study'], font(11), ACCENT)
        lines = [
            f"inner {p['inner_radius']:.2f} | arm full {p['arm_fullness']:.2f} | tip {p['arm_tip_curvature']:.2f} | valley {p['concave_valley_curvature']:.2f} | central {p['central_body_inflation']:.2f}",
            f"thickness {p['thickness']:.2f} | front/back {p['front_inflation']:.2f}/{p['back_inflation']:.2f} | arm bulge {p['arm_surface_bulge']:.2f} | asym {p['organic_asymmetry']:.2f}",
            f"rough {p['roughness']:.2f} | SSS {p['subsurface_scattering']:.2f} | trans {p['transmission']:.2f} | face depth {p['face_depth']:.3f} | orient {p['orientation']['x']:g}/{p['orientation']['y']:g}/{p['orientation']['z']:g}",
        ]
        for line_index, line in enumerate(lines):
            text_center(draw, x + tile_w / 2, y + 306 + line_index * 19, line, font(10), MUTED)
        text_center(draw, x + tile_w / 2, y + 380, 'smiling variant shown; faceless available from same body geometry', font(10), MUTED)
    canvas.save(OUT / 'candidate-contact-sheet.png')


def _pair_cards(meta, images, states, filename, title, subtitle, include_current=True):
    entries = [
        (c['id'], c['label'], [images[(c['id'], state)] for state in states])
        for c in meta['candidates']
    ]
    if include_current:
        current = [Image.open(SOURCE / 'ui-star-filled.png').convert('RGBA'),
                   Image.open(SOURCE / 'ui-star-empty.png').convert('RGBA')]
        entries.append(('Current', 'Production baseline', current[:len(states)] if len(states) == 2 else current))
    count = len(states)
    cols = 3 if count == 2 else 2
    rows = math.ceil(len(entries) / cols)
    tile_w, tile_h = 360, 272
    margin, gap, header = 28, 16, 82
    width = margin * 2 + cols * tile_w + (cols - 1) * gap
    height = header + margin + rows * tile_h + (rows - 1) * gap
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 18), title, font=font(28, True), fill=INK)
    draw.text((margin, 52), subtitle, font=font(13), fill=MUTED)
    thumb = 126 if count == 2 else 104
    for index, (cid, label, sprites) in enumerate(entries):
        col, row = index % cols, index // cols
        x = margin + col * (tile_w + gap)
        y = header + row * (tile_h + gap)
        rounded_card(draw, (x, y, x + tile_w, y + tile_h))
        total_w = count * thumb + (count - 1) * (tile_w - 24 * 2 - count * thumb) // max(1, count - 1)
        start_x = x + (tile_w - total_w) // 2
        for state_index, sprite in enumerate(sprites):
            small = resize_premultiplied(sprite, thumb, thumb)
            sx = start_x + state_index * (thumb + (total_w - count * thumb) // max(1, count - 1))
            canvas.paste(small, (sx, y + 16), small)
            caption = states[state_index].replace('-', ' ').upper() if cid != 'Current' else ('FILLED', 'EMPTY')[state_index]
            text_center(draw, sx + thumb / 2, y + 148, caption, font(11, True), ACCENT if state_index == 0 else MUTED)
        text_center(draw, x + tile_w / 2, y + 190, f'{cid} | {label}', font(18, True), INK)
        text_center(draw, x + tile_w / 2, y + 220, 'same base star geometry, framing, orientation and pivot', font(10), MUTED)
    canvas.save(OUT / filename)


def filled_empty_sheet(meta, images):
    _pair_cards(meta, images, ('filled-smile', 'empty-faceless'),
                'filled-empty-comparison.png',
                'Variant states | filled smiling vs unearned faceless',
                'Base star geometry, camera, orientation, dimensions and pivot are identical; only the material and face visibility change. Empty+faceless is the default smile-reveal pairing.')


def smiling_faceless_sheet(meta, images):
    _pair_cards(meta, images, ('filled-smile', 'filled-faceless'),
                'smiling-vs-faceless.png',
                'Smiling vs faceless | same underlying candy body',
                'Facial details are low-relief molded orange-gold geometry; disabling them leaves the inflated body and silhouette unchanged.',
                include_current=False)


def state_comparison_sheet(meta, images):
    states = ['filled-smile', 'filled-faceless', 'empty-faceless', 'empty-smile']
    margin, header = 28, 86
    label_w = 180
    thumb = 112
    cell_w = 136
    row_h = 140
    width = margin * 2 + label_w + len(states) * cell_w
    height = header + len(meta['candidates']) * row_h + 22
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 18), 'All states | smiling, faceless, filled and unearned', font=font(26, True), fill=INK)
    draw.text((margin, 52), 'Eight candidates x four states. Unearned variants use subdued lavender; empty-smile explores showing facial detail before activation.',
              font=font(12), fill=MUTED)
    for column, state in enumerate(states):
        text_center(draw, margin + label_w + column * cell_w + cell_w / 2, 66,
                    state.replace('-', ' ').upper(), font(11, True), ACCENT if 'filled' in state else MUTED)
    for row, candidate in enumerate(meta['candidates']):
        y = header + row * row_h
        if row % 2 == 0:
            draw.rectangle((margin, y, width - margin, y + row_h - 4), fill='#FFFBFE', outline='#F0DDEE', width=1)
        draw.text((margin + 12, y + 40), candidate['id'], font=font(15, True), fill=INK)
        draw.text((margin + 12, y + 64), candidate['label'], font=font(12), fill=MUTED)
        for column, state in enumerate(states):
            sprite = resize_premultiplied(images[(candidate['id'], state)], thumb, thumb)
            x = margin + label_w + column * cell_w + (cell_w - thumb) // 2
            canvas.paste(sprite, (x, y + (row_h - thumb) // 2 - 2), sprite)
    canvas.save(OUT / 'state-comparison.png')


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
    draw.text((margin, 18), 'Organic star candidates alongside existing candy, booster and UI artwork', font=font(26, True), fill=INK)
    draw.text((margin, 50), 'All artwork is shown at the same 112px runtime display size. Existing candy, booster and current-star files come from docs/artwork/source/.',
              font=font(13), fill=MUTED)

    def draw_grid(items, start_y):
        for index, (label, sprite) in enumerate(items):
            col, row = index % cols, index // cols
            x = margin + col * (tile_w + gap)
            y = start_y + row * tile_h
            rounded_card(draw, (x, y, x + tile_w, y + tile_h), radius=14)
            if sprite.width > 112 or sprite.height > 112:
                sprite = resize_premultiplied(sprite.convert('RGBA'), 112, 112)
            else:
                sprite = sprite.convert('RGBA')
            canvas.paste(sprite, (x + (tile_w - 112) // 2, y + 8), sprite)
            text_center(draw, x + tile_w / 2, y + 126, label, font(10, True), MUTED)

    draw_grid([(label, Image.open(SOURCE / filename).convert('RGBA')) for label, filename in existing], header)
    section2_y = header + rows_existing * tile_h + 24
    draw.text((margin, section2_y), 'Proposed organic jelly stars (filled smiling, 112px display size)', font=font(18, True), fill=INK)
    draw_grid([(f"{c['id']} | {c['label']}", images[(c['id'], 'filled-smile')]) for c in meta['candidates']],
              section2_y + 34)
    canvas.save(OUT / 'candidates-with-candies-boosters.png')


def cover_image(image: Image.Image, size):
    return ImageOps.fit(image, size, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))


def transform_sprite(sprite: Image.Image, size: tuple[float, float], rotation_deg: float):
    target_w, target_h = int(round(size[0])), int(round(size[1]))
    scaled = resize_premultiplied(sprite, target_w, target_h)
    if abs(rotation_deg) < 1e-6:
        return scaled
    arr = np.asarray(scaled, dtype=np.float32) / 255.0
    alpha = arr[..., 3]
    prem = [arr[..., c] * alpha for c in range(3)]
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
    sx = panel_size[0] / REFERENCE[0]
    sy = panel_size[1] / REFERENCE[1]
    base_px = panel_size[0] * BASE_STAR_UNITS / REFERENCE[0]
    for index, slot in enumerate(VICTORY_STAR_LAYOUT):
        # Earned slots smile; unearned slots stay faceless to support the
        # smile-reveal-on-activation direction.
        state = 'filled-smile' if index < stars else 'empty-faceless'
        size_px = base_px * slot['scale']
        sprite = transform_sprite(images[(candidate_id, state)], (size_px, size_px), slot['rotation'])
        cx = slot['x'] * sx
        cy = slot['y'] * sy
        panel.alpha_composite(sprite, (int(round(cx - sprite.width / 2)), int(round(cy - sprite.height / 2))))
    return panel.convert('RGB')


def composition_sheet(meta, images, shortlist=False):
    panel_source = Image.open(SOURCE / 'ui-panel.png').convert('RGBA')
    candidates = [c for c in meta['candidates'] if not shortlist or c['id'] in SHORTLIST]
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
    title = ('Ascending victory composition | shortlist' if shortlist
             else 'Ascending victory composition | all eight candidates')
    draw.text((margin, 18), title, font=font(28, True), fill=INK)
    draw.text((margin, 54), 'PR #16 reference: 360 x 205, centers (66,133)/(173,103)/(280,73), scales .78/1.08/1.38, Z rotations -30/+19.5/-13.5. Earned = smiling filled; unearned = faceless empty.',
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
    width = 1120
    height = header + len(meta['candidates']) * row_h + 44
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 18), 'Candidates at actual in-game display sizes', font=font(27, True), fill=INK)
    draw.text((margin, 52), 'PR #16 composition at a 390 x 540 viewport: star display widths 46 / 64 / 82 px. Shown at 1:1: filled smiling, filled faceless, empty faceless.',
              font=font(12), fill=MUTED)
    group_x = [200, 525, 850]
    groups = [('filled-smile', 'FILLED SMILING'), ('filled-faceless', 'FILLED FACELESS'), ('empty-faceless', 'EMPTY FACELESS')]
    for (state, label), x in zip(groups, group_x):
        draw.text((x, 78), f'{label} | 46 / 64 / 82 px', font=font(11, True), fill=ACCENT if 'filled-smile' == state else MUTED)
    sizes = [BASE_STAR_UNITS * slot['scale'] / REFERENCE[0] * NARROW_STARS_WIDTH
             for slot in VICTORY_STAR_LAYOUT]
    for index, candidate in enumerate(meta['candidates']):
        y = header + index * row_h
        draw.text((margin, y + 42), f"{candidate['id']}\n{candidate['label']}", font=font(14, True), fill=INK, spacing=4)
        for (state, _label), start_x in zip(groups, group_x):
            cursor = start_x
            for size in sizes:
                sprite = resize_premultiplied(images[(candidate['id'], state)], int(round(size)), int(round(size)))
                canvas.paste(sprite, (cursor, y + (row_h - sprite.height) // 2), sprite)
                cursor += int(round(size)) + 18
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
    smiling_faceless_sheet(meta, images)
    state_comparison_sheet(meta, images)
    context_sheet(meta, images)
    composition_sheet(meta, images, shortlist=False)
    composition_sheet(meta, images, shortlist=True)
    actual_sizes_sheet(meta, images)
    summary = {
        'candidateSprites': stats,
        'geometryParity': {
            c['id']: {
                'filledFacelessVsEmptyFacelessBbox': (
                    stats[f"{c['id']}-filled-faceless"]['bbox'] == stats[f"{c['id']}-empty-faceless"]['bbox']),
                'filledFacelessVsEmptyFacelessCenter': (
                    stats[f"{c['id']}-filled-faceless"]['centerOffsetFromCanvas'] == stats[f"{c['id']}-empty-faceless"]['centerOffsetFromCanvas']),
                'filledSmileVsEmptyFacelessBbox': (
                    stats[f"{c['id']}-filled-smile"]['bbox'] == stats[f"{c['id']}-empty-faceless"]['bbox']),
                'filledSmileVsEmptyFacelessCenter': (
                    stats[f"{c['id']}-filled-smile"]['centerOffsetFromCanvas'] == stats[f"{c['id']}-empty-faceless"]['centerOffsetFromCanvas']),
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
    print('filled-faceless/empty-faceless bbox parity:',
          all(v['filledFacelessVsEmptyFacelessBbox'] for v in summary['geometryParity'].values()))
    print('filled-smile/empty-faceless bbox parity:',
          all(v['filledSmileVsEmptyFacelessBbox'] for v in summary['geometryParity'].values()))
    print('actual sizes 390x540:', summary['actualDisplaySizes390x540'])
    print('actual sizes desktop:', summary['actualDisplaySizesDesktop'])
    for c in meta['candidates']:
        s = stats[f"{c['id']}-filled-smile"]
        print(c['id'], 'bbox', s['bbox'], 'coverage', s['coverage'], 'center', s['centerOffsetFromCanvas'])
    print('wrote sheets to', OUT)


if __name__ == '__main__':
    main()
