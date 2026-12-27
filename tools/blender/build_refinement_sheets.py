#!/usr/bin/env python3
"""Downsample candidate textures, measure optical weight and compose review sheets.

System-Python post-process for tools/blender/render_candy_refinement.py. Reads
1024px master renders and comparison views from docs/artwork/refinement/, writes
alpha-aware 256px candidate textures and labeled contact sheets. It never
touches public/assets/images/.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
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
    wrap,
)

ROOT = Path(__file__).resolve().parents[2]
FAMILIES = ['green', 'blue', 'orange', 'red', 'purple', 'yellow']
TRANSFORMS = [('standard', 'Standard'), ('agx', 'AgX'), ('khronos-pbr-neutral', 'Khronos PBR Neutral (selected)')]
SIZES = [256, 128, 64, 48, 32]
BACKGROUND = (23, 19, 34, 255)


def resize_premultiplied(image: Image.Image, size: int) -> Image.Image:
    """Alpha-aware Lanczos downsample using premultiplied RGB."""
    rgba = np.asarray(image.convert('RGBA'), dtype=np.float32) / 255.0
    alpha = rgba[..., 3]
    prem = [rgba[..., c] * alpha for c in range(3)]
    resize = Image.Resampling.LANCZOS
    alpha_out = np.asarray(Image.fromarray(alpha, mode='F').resize((size, size), resize), dtype=np.float32)
    prem_out = [np.asarray(Image.fromarray(channel, mode='F').resize((size, size), resize), dtype=np.float32) for channel in prem]
    out = np.zeros((size, size, 4), dtype=np.float32)
    safe = np.where(alpha_out > 1e-5, alpha_out, 1.0)
    for c in range(3):
        out[..., c] = np.clip(prem_out[c] / safe, 0.0, 1.0)
    out[..., 3] = np.clip(alpha_out, 0.0, 1.0)
    out8 = np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(out8, mode='RGBA')


def alpha_metrics(path: Path) -> dict[str, float]:
    image = Image.open(path).convert('RGBA')
    arr = np.asarray(image, dtype=np.float32)
    alpha = arr[..., 3] / 255.0
    total = float(alpha.sum())
    ys, xs = np.mgrid[0:arr.shape[0], 0:arr.shape[1]]
    if total > 0:
        cx = float((xs * alpha).sum() / total)
        cy = float((ys * alpha).sum() / total)
    else:
        cx = cy = 0.0
    mask = alpha > (16.0 / 255.0)
    if mask.any():
        my, mx = np.where(mask)
        min_x, max_x = int(mx.min()), int(mx.max())
        min_y, max_y = int(my.min()), int(my.max())
        width, height = max_x - min_x + 1, max_y - min_y + 1
    else:
        min_x = max_x = min_y = max_y = width = height = 0
    return {
        'size': [image.width, image.height],
        'occupiedAreaSumAlphaNorm': round(total / (image.width * image.height), 5),
        'coverageAlpha02': round(float((alpha > 0.02).mean()), 5),
        'bbox': [min_x, min_y, max_x, max_y],
        'bboxWidth': width,
        'bboxHeight': height,
        'aspect': round(width / height, 4) if height else 0.0,
        'visualCentroidX': round(cx, 2),
        'visualCentroidY': round(cy, 2),
        'centroidOffsetFromCanvasCenter': [round(cx - image.width / 2.0, 2), round(cy - image.height / 2.0, 2)],
        'occupiedArea': round(total, 1),
    }


def downsample_candidates(out: Path) -> None:
    masters = out / 'masters'
    candidates = out / 'candidates'
    candidates.mkdir(exist_ok=True)
    for path in sorted(masters.glob('candy-*.png')):
        image = Image.open(path)
        # Pillow loads 16-bit RGBA PNGs as 8-bit RGBA; the 16-bit masters remain
        # on disk, while this 4x downsample is dominated by Lanczos filtering.
        resized = resize_premultiplied(image, 256)
        dest = candidates / path.name
        resized.save(dest, optimize=True)
        print(f'[candidate] {dest.name}')


def load_metadata(out: Path) -> dict:
    return json.loads((out / 'renders' / 'metadata.json').read_text())


def paste_fit(canvas: Image.Image, path: Path, box: tuple[int, int, int, int], bg=CARD, nearest=False) -> None:
    left, top, width, height = box
    art = Image.open(path).convert('RGBA')
    if nearest:
        ratio = min(width / art.width, height / art.height)
        size = (max(1, int(round(art.width * ratio))), max(1, int(round(art.height * ratio))))
        art = art.resize(size, Image.Resampling.NEAREST)
    else:
        art.thumbnail((width, height), Image.Resampling.LANCZOS)
    tile = Image.new('RGBA', (width, height), bg)
    tile.alpha_composite(art, ((width - art.width) // 2, (height - art.height) // 2))
    canvas.alpha_composite(tile, (left, top))


def paste_exact(canvas: Image.Image, path: Path, center: tuple[int, int], size: int) -> None:
    art = resize_premultiplied(Image.open(path).convert('RGBA'), size)
    canvas.alpha_composite(art, (center[0] - size // 2, center[1] - size // 2))


def card(canvas: Image.Image, draw: ImageDraw.ImageDraw, rect: tuple[int, int, int, int], title: str | None = None,
         subtitle: str | None = None, title_size: int = 15, subtitle_size: int = 12) -> int:
    x0, y0, x1, y1 = rect
    draw.rounded_rectangle(rect, radius=14, fill=CARD, outline=CARD_LINE, width=2)
    cursor = y0 + 10
    if title:
        draw.text((x0 + 12, cursor), title, font=font(title_size, bold=True), fill=INK)
        cursor += title_size + 8
    if subtitle:
        for line in wrap(draw, subtitle, font(subtitle_size), x1 - x0 - 24):
            draw.text((x0 + 12, cursor), line, font=font(subtitle_size), fill=MUTED)
            cursor += subtitle_size + 5
        cursor += 4
    return cursor


def build_hero(meta: dict, out: Path) -> None:
    width = 1280
    height = 590
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    y = draw_header(
        draw, width,
        'Refined regular candy artwork — production candidates',
        'Six original parametric candy forms rendered in Blender 5.3 Cycles (Khronos PBR Neutral, '
        'transparent film, 1024px masters downsampled to 256px). Runtime artwork under public/assets/images/ is unchanged.',
    )
    card_w = (width - 64 - 5 * 12) // 6
    for index, family in enumerate(FAMILIES):
        x = 32 + index * (card_w + 12)
        rect = (x, y, x + card_w, y + 330)
        cursor = card(canvas, draw, rect, title=f'{family.title()}', subtitle='')
        paste_fit(canvas, out / 'candidates' / f'candy-{family}-normal.png', (x + 8, cursor, card_w - 16, 235))
        draw.text((x + 12, y + 292), f'candy-{family}-normal.png', font=font(11), fill=MUTED)
        draw.text((x + 12, y + 307), '256x256 RGBA · candidate', font=font(10), fill=MUTED)
    footer = (
        'Geometry: blue seam sphere · green waisted pillow · orange vertical oval ring · red diagonal jelly bean · '
        'purple 7-lobe gummy cluster · yellow rimmed teardrop. Lighting: key 680 W / fill 145 W / rim 55 W, neutral world 0.15. '
        'Material: dielectric sugar (roughness 0.23, coat 0.30/0.13, SSS 0.04, transmission 0.02); gummy for purple. '
        'Candidates are review artifacts and are not wired into the game.'
    )
    draw_footer(draw, width, height, footer)
    canvas.convert('RGB').save(out / 'refinement-hero.png', optimize=True)


def build_geometry_comparison(meta: dict, out: Path, reference_dir: Path | None = None, reference_out: Path | None = None) -> None:
    cols = 6 if reference_dir else 5
    col_w = 224
    gap = 14
    margin = 32
    width = margin * 2 + cols * col_w + (cols - 1) * gap
    row_h = 286
    header_h = 145
    height = header_h + 6 * (row_h + gap) + 72
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Geometry comparison — existing production vs refined candidates',
        'Rows: six regular candy families. Columns: existing 256px texture, existing mesh with neutral clay, '
        'refined mesh with the same clay, refined textured render, side profile (clay)'
        + (', local-only reference crop.' if reference_dir else '.') + ' Clay uses one uniform neutral material to isolate geometry.',
    )
    headers = ['Existing texture', 'Existing clay', 'Refined clay', 'Refined textured', 'Side profile']
    if reference_dir:
        headers.append('Reference (local only)')
    for i, label in enumerate(headers):
        draw.text((margin + i * (col_w + gap) + 6, header_h - 30), label, font=font(13, bold=True), fill=INK)
    for row, family in enumerate(FAMILIES):
        y0 = header_h + row * (row_h + gap)
        for col in range(cols):
            x0 = margin + col * (col_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((margin + 8, y0 + 8), family.title(), font=font(15, bold=True), fill=INK)
        files = [
            ROOT / 'public/assets/images' / f'candy-{family}-normal.png',
            out / 'comparison' / f'legacy-clay-{family}.png',
            out / 'comparison' / f'revised-clay-{family}.png',
            out / 'candidates' / f'candy-{family}-normal.png',
            out / 'comparison' / f'side-clay-{family}.png',
        ]
        if reference_dir:
            files.append(reference_dir / f'{family}.png')
        for col, path in enumerate(files):
            x0 = margin + col * (col_w + gap)
            if path.exists():
                paste_fit(canvas, path, (x0 + 10, y0 + 32, col_w - 20, row_h - 44))
            else:
                draw.text((x0 + 12, y0 + 80), 'missing', font=font(12), fill=MUTED)
    footer = (
        'Existing clay uses the legacy mesh builders with neutral clay under the refined studio rig. '
        'Refined clay/textured share the same camera framing target per family; textured candidates are 256px alpha-aware downscales of 1024px masters. '
        'Reference imagery is local-only and never committed; original layouts remain original 8x8 candy artwork.'
    )
    draw_footer(draw, width, height, footer)
    target = out / 'geometry-comparison.png'
    if reference_dir:
        target = (reference_out or out) / 'geometry-comparison-local-reference.png'
        target.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert('RGB').save(target, optimize=True)
    print(f'[sheet] {target}')


def build_geometry_qa(meta: dict, out: Path) -> None:
    cols = 6
    col_w = 240
    gap = 12
    margin = 32
    width = margin * 2 + cols * col_w + (cols - 1) * gap
    row_h = 274
    header_h = 148
    height = header_h + 6 * (row_h + gap) + 72
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Geometry QA views — selected refined forms',
        'Rows: six families. Columns: front textured candidate, three-quarter textured view, side clay profile, '
        'wireframe/topology, silhouette-only, and 64px gameplay-resolution preview.',
    )
    headers = ['Front textured', 'Three-quarter', 'Side profile (clay)', 'Wireframe', 'Silhouette', '64px gameplay preview']
    for i, label in enumerate(headers):
        draw.text((margin + i * (col_w + gap) + 6, header_h - 30), label, font=font(13, bold=True), fill=INK)
    for row, family in enumerate(FAMILIES):
        y0 = header_h + row * (row_h + gap)
        for col in range(cols):
            x0 = margin + col * (col_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((margin + 8, y0 + 8), family.title(), font=font(15, bold=True), fill=INK)
        paths = [
            out / 'candidates' / f'candy-{family}-normal.png',
            out / 'comparison' / f'three-quarter-{family}.png',
            out / 'comparison' / f'side-clay-{family}.png',
            out / 'comparison' / f'wireframe-{family}.png',
            out / 'comparison' / f'silhouette-{family}.png',
        ]
        for col, path in enumerate(paths):
            x0 = margin + col * (col_w + gap)
            if path.exists():
                paste_fit(canvas, path, (x0 + 8, y0 + 32, col_w - 16, row_h - 42))
        x0 = margin + 5 * (col_w + gap)
        preview_path = out / 'candidates' / f'candy-{family}-normal.png'
        if preview_path.exists():
            art = resize_premultiplied(Image.open(preview_path).convert('RGBA'), 64)
            canvas.alpha_composite(art, (x0 + (col_w - 64) // 2, y0 + (row_h - 64) // 2 + 8))
            draw.rectangle((x0 + (col_w - 64) // 2 - 1, y0 + (row_h - 64) // 2 + 7,
                            x0 + (col_w + 64) // 2, y0 + (row_h + 64) // 2 + 8), outline=CARD_LINE)
    footer = (
        'Wireframe view uses the actual mesh through a Blender Wireframe modifier; silhouette view uses an emissive mask with lighting removed. '
        'Side profile is rendered in neutral clay to expose thickness and molded relief without material distraction.'
    )
    draw_footer(draw, width, height, footer)
    canvas.convert('RGB').save(out / 'geometry-qa-views.png', optimize=True)
    print('[sheet] geometry-qa-views.png')


def build_variant_sheets(meta: dict, out: Path) -> None:
    for color in ['blue', 'green', 'orange']:
        variants = [s for s in meta['shots'] if s.get('stage') == 'variants' and s.get('family') == color]
        suffixes = []
        for shot in variants:
            v = shot.get('variant')
            if v not in suffixes:
                suffixes.append(v)
        priority = {
            'blue': ['subtle-ridge', 'medium-ridge', 'pronounced-ridge'],
            'green': ['waist-02', 'waist-04', 'waist-06'],
            'orange': ['aspect-065', 'aspect-072', 'aspect-080'],
        }[color]
        suffixes = [s for s in priority if s in suffixes] + [s for s in sorted(suffixes) if s not in priority]
        col_w = 330
        gap = 16
        margin = 32
        width = margin * 2 + 3 * col_w + 2 * gap
        height = 830
        canvas = Image.new('RGBA', (width, height), BG)
        draw = ImageDraw.Draw(canvas)
        title = {
            'blue': 'Geometry variants — blue equatorial ridge',
            'green': 'Geometry variants — green lateral waist',
            'orange': 'Geometry variants — orange oval aspect',
        }[color]
        draw_header(
            draw, width, title,
            'One principal geometry parameter varied at a time; all other geometry, camera framing target, '
            'studio rig and material settings held constant. Top row: neutral clay. Bottom row: refined textured material.',
        )
        for i, suffix in enumerate(suffixes):
            x0 = margin + i * (col_w + gap)
            clay = out / 'variants' / f'{color}-{suffix}-clay.png'
            tex = out / 'variants' / f'{color}-{suffix}-textured.png'
            shot = next((s for s in variants if s.get('variant') == suffix and s.get('view') == 'front-textured'), None)
            label = shot.get('label', suffix) if shot else suffix
            params = shot.get('parameters', {}) if shot else {}
            draw.rounded_rectangle((x0, 130, x0 + col_w, 700), radius=16, fill=CARD, outline=CARD_LINE, width=2)
            draw.text((x0 + 14, 142), label, font=font(16, bold=True), fill=INK)
            if clay.exists():
                paste_fit(canvas, clay, (x0 + 14, 174, col_w - 28, 230))
            draw.text((x0 + 16, 412), 'Neutral clay', font=font(12), fill=MUTED)
            if tex.exists():
                paste_fit(canvas, tex, (x0 + 14, 434, col_w - 28, 220))
            draw.text((x0 + 16, 660), 'Refined textured', font=font(12), fill=MUTED)
        # parameter table lines below cards
        suffix = suffixes[0] if suffixes else ''
        params = next((s.get('parameters', {}) for s in variants if s.get('variant') == suffix), {})
        lines = []
        if color == 'blue':
            lines = ['Ridge protrusion: 0.025 / 0.050 (selected) / 0.065', 'Fixed: body radius 1.00, half-height 0.96, ridge FWHM 0.105, offset -0.04, inclination 16°']
        elif color == 'green':
            lines = ['Waist depth: 2% / 4% / 6% of width (selected 5.5%)', 'Fixed: width 1.90, height 2.00, thickness 0.50, superellipse n = 3.8, front exponent 0.62']
        else:
            lines = ['Width/height: 0.65 / 0.72 / 0.80 (selected 0.75)', 'Fixed: height 1.333, thickness 0.50 of width, ridge/groove radii 0.84/0.69, relief 0.045']
        for j, line in enumerate(lines):
            draw.text((margin, 718 + j * 18), line, font=font(12), fill=MUTED)
        draw_footer(draw, width, height, 'Variant renders use actual Blender geometry; no painted highlights. Selected parameters are recorded in renders/metadata.json.')
        canvas.convert('RGB').save(out / f'geometry-variants-{color}.png', optimize=True)
        print(f'[sheet] geometry-variants-{color}.png')


def build_lighting_sheet(meta: dict, out: Path) -> None:
    order = ['key-only', 'key-fill', 'key-fill-rim', 'key-environment', 'existing-rig']
    by_name = {s.get('config', s.get('name')): s for s in meta['shots'] if s.get('stage') == 'lighting'}
    cfg = {
        'key-only': ('Key only', 'Key 680 W, world 0.15'),
        'key-fill': ('Key + fill', 'Key 680 W + disk fill 145 W, world 0.15'),
        'key-fill-rim': ('Key + fill + rim (selected)', 'Key 680 W · fill 145 W · rim 55 W · world 0.15'),
        'key-environment': ('Key + environment', 'Key 680 W · neutral world 0.50'),
        'existing-rig': ('Existing production-style rig', 'Four colored lights + dark world, legacy placement'),
    }
    col_w = 252
    gap = 14
    margin = 32
    width = margin * 2 + 5 * col_w + 4 * gap
    height = 600
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Lighting ablation — refined blue geometry and material',
        'Same refined blue mesh, camera, material and Khronos PBR Neutral transform under each lighting configuration. '
        'The selected rig keeps one dominant upper-left key, broad soft fill, and a restrained rim.',
    )
    for i, key in enumerate(order):
        x0 = margin + i * (col_w + gap)
        draw.rounded_rectangle((x0, 136, x0 + col_w, 510), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        title, desc = cfg[key]
        draw.text((x0 + 12, 146), title, font=font(14, bold=True), fill=INK)
        path = out / 'lighting' / f'lighting-{key}.png'
        if path.exists():
            paste_fit(canvas, path, (x0 + 10, 174, col_w - 20, 252))
        for j, line in enumerate(wrap(draw, desc, font(12), col_w - 24)):
            draw.text((x0 + 12, 440 + j * 16), line, font=font(12), fill=MUTED)
    draw_footer(draw, width, height, 'Cycles CPU, transparent film, orthographic camera; key uses rectangle 3.2x2.2, fill disk 3.6, rim rectangle 0.9x2.4 in the production XZ-facing convention.')
    canvas.convert('RGB').save(out / 'lighting-comparison.png', optimize=True)
    print('[sheet] lighting-comparison.png')


def build_material_sheet(meta: dict, out: Path) -> None:
    rows = [
        ('roughness', 'Roughness', ['0.15', '0.23 (selected)', '0.30']),
        ('coat', 'Coat weight', ['0.00', '0.25', '0.45']),
        ('subsurface', 'Subsurface weight', ['0.00', '0.05', '0.10']),
        ('transmission', 'Transmission weight', ['0.00', '0.04', '0.08']),
    ]
    shots = {s.get('name'): s for s in meta['shots'] if s.get('stage') == 'material'}
    col_w = 292
    row_h = 270
    gap = 12
    margin = 32
    label_w = 180
    width = margin * 2 + label_w + 3 * col_w + 2 * gap
    height = 150 + 4 * (row_h + gap) + 64
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Material comparison — refined blue geometry',
        'Controlled Principled BSDF studies on identical geometry, studio rig and camera. '
        'Selected defaults: roughness 0.23, coat 0.30 (coat roughness 0.13), SSS 0.04, transmission 0.02, IOR 1.47.',
    )
    for r, (variable, label, values) in enumerate(rows):
        y0 = 140 + r * (row_h + gap)
        draw.text((margin, y0 + 12), label, font=font(15, bold=True), fill=INK)
        draw.text((margin, y0 + 36), 'blue sphere', font=font(11), fill=MUTED)
        for c, value_label in enumerate(values):
            x0 = margin + label_w + c * (col_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
            name = f'material-{variable}-{value_label}'
            path = None
            for candidate in sorted((out / 'material').glob(f'material-{variable}-*.png')):
                idx = values.index(value_label) + 1
                if candidate.name.startswith(f'material-{variable}-{idx:02d}-'):
                    path = candidate
                    break
            if path and path.exists():
                paste_fit(canvas, path, (x0 + 10, y0 + 12, col_w - 20, 208))
            draw.text((x0 + 14, y0 + 232), value_label, font=font(14, bold=True), fill=INK)
    draw_footer(draw, width, height, 'All renders use the refined studio rig, Khronos PBR Neutral and 1024-equivalent camera framing target; material variations change one property at a time.')
    canvas.convert('RGB').save(out / 'material-comparison.png', optimize=True)
    print('[sheet] material-comparison.png')


def build_color_management_sheet(meta: dict, out: Path) -> None:
    col_w = 300
    row_h = 266
    gap = 12
    margin = 32
    label_w = 104
    width = margin * 2 + label_w + 3 * col_w + 2 * gap
    height = 158 + 6 * (row_h + gap) + 62
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Color-management comparison — Standard / AgX / Khronos PBR Neutral',
        'Same geometry, camera, studio rig, material and exposure; only the Blender view transform changes. '
        'Khronos PBR Neutral is selected for production candidates: it preserves strong candy saturation with softer highlight roll-off than Standard.',
    )
    for c, (suffix, label) in enumerate(TRANSFORMS):
        x0 = margin + label_w + c * (col_w + gap)
        draw.text((x0 + 6, 126), label, font=font(13, bold=True), fill=INK)
    for r, family in enumerate(FAMILIES):
        y0 = 158 + r * (row_h + gap)
        draw.text((margin, y0 + 100), family.title(), font=font(15, bold=True), fill=INK)
        for c, (suffix, _label) in enumerate(TRANSFORMS):
            x0 = margin + label_w + c * (col_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
            path = out / 'color' / f'color-{family}-{suffix}.png'
            if path.exists():
                paste_fit(canvas, path, (x0 + 10, y0 + 10, col_w - 20, row_h - 20))
    draw_footer(draw, width, height, 'View transform comparison uses identical Cycles samples, exposure 0 EV and gamma 1.0; 360px square renders of the selected refined geometry.')
    canvas.convert('RGB').save(out / 'color-management-comparison.png', optimize=True)
    print('[sheet] color-management-comparison.png')


def build_readability_sheet(out: Path) -> None:
    margin = 32
    family_w = 92
    size_boxes = {256: 264, 128: 140, 64: 80, 48: 64, 32: 50}
    sub_gap = 5
    ring_gap = 10
    group_w = {size: size_boxes[size] * 2 + sub_gap for size in SIZES}
    width = margin * 2 + family_w + sum(group_w[s] for s in SIZES) + ring_gap * (len(SIZES) - 1)
    row_h = 276
    header_h = 178
    height = header_h + 6 * (row_h + 10) + 78
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Readability comparison — existing vs refined regular candies',
        'Actual-pixel alpha-aware resamples at 256 / 128 / 64 / 48 / 32 px. Each family row pairs existing production texture '
        '(purple card) with refined candidate (green card) at every size. Same downsampling method and display scale for both.',
    )
    x = margin + family_w
    for size in SIZES:
        gx = x
        draw.text((gx + 4, header_h - 42), f'{size} x {size}', font=font(14, bold=True), fill=INK)
        for j, label in enumerate(['old', 'new']):
            sx = gx + j * (size_boxes[size] + sub_gap)
            draw.text((sx + 4, header_h - 20), label, font=font(11), fill=MUTED)
        x += group_w[size] + ring_gap
    for row, family in enumerate(FAMILIES):
        y = header_h + row * (row_h + 10)
        draw.text((margin, y + row_h // 2 - 8), family.title(), font=font(15, bold=True), fill=INK)
        x = margin + family_w
        for size in SIZES:
            box = size_boxes[size]
            for j, kind in enumerate(['existing', 'revised']):
                bx = x + j * (box + sub_gap)
                draw.rounded_rectangle((bx, y, bx + box, y + row_h), radius=10, fill=CARD, outline=CARD_LINE, width=1)
                path = (ROOT / 'public/assets/images' / f'candy-{family}-normal.png') if kind == 'existing' else (out / 'candidates' / f'candy-{family}-normal.png')
                if path.exists():
                    paste_exact(canvas, path, (bx + box // 2, y + row_h // 2), size)
                if size == 256:
                    draw.rectangle((bx + (box - 256) // 2 - 1, y + (row_h - 256) // 2 - 1,
                                    bx + (box + 256) // 2, y + (row_h + 256) // 2), outline=CARD_LINE)
            x += group_w[size] + ring_gap
    draw_footer(draw, width, height, 'At 32-64px the refined silhouettes remain distinguishable: blue band, green waist, vertical orange ring, diagonal red bean, purple lobes and yellow rimmed drop.')
    canvas.convert('RGB').save(out / 'readability-comparison.png', optimize=True)
    print('[sheet] readability-comparison.png')


def build_board_comparison(out: Path) -> None:
    cell = 88
    grid = 8
    board_px = cell * grid
    margin = 36
    gap = 48
    width = margin * 2 + board_px * 2 + gap
    height = 150 + board_px + 96
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Board comparison — existing vs refined production textures',
        'Identical 8x8 tile grid, board background, cell size, candy positions and display dimensions. '
        'Left: existing public textures. Right: refined 256px candidates (regular, striped, wrapped). '
        'Both boards are texture composites, not gameplay captures.',
    )
    tile = Image.open(ROOT / 'public/assets/images/board-tile.png').convert('RGBA').resize((cell, cell), Image.Resampling.LANCZOS)
    # Deterministic pattern using all six families, striped orientations and wrapped forms.
    pattern = [
        [('green', 'normal'), ('blue', 'horizontal'), ('yellow', 'normal'), ('red', 'vertical'), ('purple', 'normal'), ('orange', 'horizontal'), ('blue', 'normal'), ('green', 'vertical')],
        [('orange', 'normal'), ('purple', 'wrapped'), ('red', 'normal'), ('yellow', 'vertical'), ('green', 'normal'), ('orange', 'normal'), ('yellow', 'wrapped'), ('blue', 'vertical')],
        [('red', 'wrapped'), ('green', 'horizontal'), ('blue', 'normal'), ('purple', 'horizontal'), ('orange', 'vertical'), ('yellow', 'normal'), ('green', 'wrapped'), ('purple', 'vertical')],
        [('yellow', 'horizontal'), ('red', 'normal'), ('purple', 'wrapped'), ('green', 'normal'), ('blue', 'horizontal'), ('red', 'normal'), ('orange', 'wrapped'), ('yellow', 'normal')],
        [('blue', 'vertical'), ('orange', 'normal'), ('green', 'normal'), ('yellow', 'wrapped'), ('purple', 'normal'), ('red', 'horizontal'), ('blue', 'normal'), ('orange', 'vertical')],
        [('purple', 'normal'), ('yellow', 'normal'), ('red', 'wrapped'), ('blue', 'normal'), ('green', 'horizontal'), ('purple', 'vertical'), ('yellow', 'horizontal'), ('green', 'normal')],
        [('green', 'wrapped'), ('blue', 'normal'), ('orange', 'horizontal'), ('purple', 'normal'), ('red', 'vertical'), ('yellow', 'normal'), ('green', 'normal'), ('blue', 'wrapped')],
        [('orange', 'vertical'), ('purple', 'normal'), ('yellow', 'wrapped'), ('green', 'normal'), ('blue', 'normal'), ('red', 'wrapped'), ('purple', 'horizontal'), ('orange', 'normal')],
    ]
    existing_root = ROOT / 'public/assets/images'
    candidate_root = out / 'candidates'
    for side, label, root in [(0, 'Existing production textures', existing_root), (1, 'Refined candidate textures', candidate_root)]:
        bx = margin + side * (board_px + gap)
        by = 132
        draw.text((bx, by - 22), label, font=font(14, bold=True), fill=INK)
        draw.rounded_rectangle((bx - 8, by - 8, bx + board_px + 8, by + board_px + 8), radius=14, fill=(31, 27, 46, 255), outline=CARD_LINE, width=2)
        for r in range(grid):
            for c in range(grid):
                cx = bx + c * cell
                cy = by + r * cell
                canvas.alpha_composite(tile, (cx, cy))
                color, suffix = pattern[r][c]
                filename = f'candy-{color}-{suffix}.png'
                path = root / filename
                if not path.exists():
                    continue
                art = Image.open(path).convert('RGBA')
                ratio = (cell * 0.82) / max(art.width, art.height)
                art = resize_premultiplied(art, max(8, int(round(art.width * ratio)))) if art.width == art.height else art
                if art.width != art.height:
                    art.thumbnail((cell, cell), Image.Resampling.LANCZOS)
                canvas.alpha_composite(art, (cx + (cell - art.width) // 2, cy + (cell - art.height) // 2))
    draw_footer(draw, width, height, 'Board backgrounds are identical board-tile PNGs; candies use the actual 256px textures from each set. Candidate textures are not wired into the game until review.')
    canvas.convert('RGB').save(out / 'board-comparison.png', optimize=True)
    print('[sheet] board-comparison.png')


def build_candidate_sheet(out: Path) -> None:
    suffixes = ['normal', 'horizontal', 'vertical', 'wrapped']
    col_w = 210
    row_h = 214
    gap = 12
    margin = 32
    width = margin * 2 + 6 * col_w + 5 * gap
    height = 140 + 4 * (row_h + gap) + 70
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Production-compatible candidates — regular, striped and wrapped',
        'All 24 candidate files are 256x256 RGBA PNGs derived from 1024px Cycles masters with alpha-aware premultiplied downsampling. '
        'Wrapped candies retain their wrapper silhouette and use the revised inner body. Runtime files are untouched.',
    )
    for r, suffix in enumerate(suffixes):
        y0 = 136 + r * (row_h + gap)
        draw.text((margin, y0 + 8), suffix.title(), font=font(15, bold=True), fill=INK)
        for c, family in enumerate(FAMILIES):
            x0 = margin + c * (col_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=12, fill=CARD, outline=CARD_LINE, width=2)
            path = out / 'candidates' / f'candy-{family}-{suffix}.png'
            if path.exists():
                paste_fit(canvas, path, (x0 + 8, y0 + 26, col_w - 16, row_h - 36))
            draw.text((x0 + 10, y0 + 6), f'{family} - {suffix}', font=font(11, bold=True), fill=INK)
    draw_footer(draw, width, height, 'Candidate directory: docs/artwork/refinement/candidates/. Existing runtime inventory remains public/assets/images/.')
    canvas.convert('RGB').save(out / 'candidate-textures.png', optimize=True)
    print('[sheet] candidate-textures.png')


def build_optical_weight_sheet(metrics: dict, out: Path) -> None:
    cur = metrics['current']
    cand = metrics['candidates']['normal']
    width = 1220
    row_h = 178
    height = 170 + 6 * (row_h + 12) + 78
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Optical-weight diagnostics — current vs refined candidates',
        'Metrics measured from final 256px RGBA images: occupiedArea = sum(alpha/255), coverage = alpha > 2% pixels, '
        'centroid weighted by alpha on the 256px canvas (centre 128,128). Hierarchy follows the reference board sample; equal area is not forced.',
    )
    for i, family in enumerate(FAMILIES):
        y0 = 154 + i * (row_h + 12)
        draw.rounded_rectangle((32, y0, width - 32, y0 + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((48, y0 + 12), family.title(), font=font(17, bold=True), fill=INK)
        paste_fit(canvas, ROOT / 'public/assets/images' / f'candy-{family}-normal.png', (48, y0 + 40, 120, 120))
        draw.text((54, y0 + 152), 'existing', font=font(10), fill=MUTED)
        paste_fit(canvas, out / 'candidates' / f'candy-{family}-normal.png', (180, y0 + 40, 120, 120))
        draw.text((186, y0 + 152), 'refined', font=font(10), fill=MUTED)
        x = 330
        bw = 390
        draw.text((x, y0 + 18), 'Alpha coverage (alpha > 2%)', font=font(12), fill=MUTED)
        for k, (label, val, color) in enumerate([
            ('existing', cur[family]['coverageAlpha02'], (160, 122, 202, 255)),
            ('refined', cand[family]['coverageAlpha02'], SUCCESS),
        ]):
            yy = y0 + 42 + k * 34
            draw.text((x, yy), label, font=font(11, bold=True), fill=INK)
            draw.rounded_rectangle((x + 74, yy + 2, x + 74 + bw, yy + 13), radius=5, fill=(54, 44, 80, 255))
            draw.rounded_rectangle((x + 74, yy + 2, x + 74 + int(bw * val), yy + 13), radius=5, fill=color)
            draw.text((x + 74 + bw + 10, yy - 2), f'{val * 100:.1f}%', font=font(12, bold=True), fill=INK)
        draw.text((x, y0 + 116), 'sum(alpha/255):', font=font(11), fill=MUTED)
        draw.text((x + 105, y0 + 116),
                  f"existing {cur[family]['occupiedAreaSumAlphaNorm'] * 100:.1f}% -> refined {cand[family]['occupiedAreaSumAlphaNorm'] * 100:.1f}%",
                  font=font(12, bold=True), fill=INK)
        draw.text((x, y0 + 138),
                  f"bbox existing {cur[family]['bboxWidth']}x{cur[family]['bboxHeight']} -> refined {cand[family]['bboxWidth']}x{cand[family]['bboxHeight']}",
                  font=font(11), fill=MUTED)
        cx0 = 900
        draw.text((cx0, y0 + 24), 'Visual centroid (x,y)', font=font(12), fill=MUTED)
        draw.text((cx0, y0 + 50), f"existing  ({cur[family]['visualCentroidX']:.1f}, {cur[family]['visualCentroidY']:.1f})", font=font(12), fill=INK)
        draw.text((cx0, y0 + 72), f"refined   ({cand[family]['visualCentroidX']:.1f}, {cand[family]['visualCentroidY']:.1f})", font=font(12), fill=INK)
        draw.text((cx0, y0 + 100), f"offset from centre: {cand[family]['centroidOffsetFromCanvasCenter']}", font=font(11), fill=MUTED)
        draw.text((cx0, y0 + 124), f"aspect {cur[family]['aspect']:.2f} -> {cand[family]['aspect']:.2f}", font=font(11), fill=MUTED)
    draw_footer(draw, width, height, 'Different silhouettes naturally have different area ratios; transparency padding and animation pivots are retained by centering each texture on its canvas and keeping the hierarchy close to the reference board sample.')
    canvas.convert('RGB').save(out / 'optical-weight-comparison.png', optimize=True)
    print('[sheet] optical-weight-comparison.png')


def build_special_compatibility_sheet(out: Path) -> None:
    margin = 32
    card_w = 190
    gap = 12
    width = margin * 2 + 7 * card_w + 6 * gap
    row_h = 246
    height = 150 + 2 * (row_h + 18) + 76
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(
        draw, width,
        'Special candy compatibility — preserved forms with refined look',
        'Fish geometry is preserved and receives the refined gummy material and studio rig. The color bomb keeps its chocolate sphere and sugar decorations. '
        'Candidates are review artifacts; runtime special textures remain untouched.',
    )
    existing_root = ROOT / 'public/assets/images'
    candidate_root = out / 'candidates'
    items = [(family, f'candy-{family}-fish.png', f'Fish {family}') for family in FAMILIES] + [
        ('color-bomb', 'candy-color-bomb.png', 'Color bomb'),
    ]
    for r, (kind, root, label) in enumerate([
        ('existing', existing_root, 'Existing production textures'),
        ('refined', candidate_root, 'Refined compatibility candidates'),
    ]):
        y0 = 138 + r * (row_h + 18)
        draw.text((margin, y0 - 22), label, font=font(14, bold=True), fill=INK)
        for c, (_family, filename, title) in enumerate(items):
            x0 = margin + c * (card_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + card_w, y0 + row_h), radius=14, fill=CARD, outline=CARD_LINE, width=2)
            draw.text((x0 + 10, y0 + 8), title, font=font(13, bold=True), fill=INK)
            path = root / filename
            if path.exists():
                paste_fit(canvas, path, (x0 + 8, y0 + 32, card_w - 16, row_h - 40))
    draw_footer(draw, width, height, 'Fish and color-bomb geometry is intentionally not replaced with regular-candy meshes; only material/lighting improvements from this look-development pass are applied in candidates.')
    canvas.convert('RGB').save(out / 'special-compatibility.png', optimize=True)
    print('[sheet] special-compatibility.png')


def write_metrics(out: Path) -> dict:
    current = {family: alpha_metrics(ROOT / 'public/assets/images' / f'candy-{family}-normal.png') for family in FAMILIES}
    candidates_normal = {family: alpha_metrics(out / 'candidates' / f'candy-{family}-normal.png') for family in FAMILIES}
    candidates_all = {}
    for suffix in ['normal', 'horizontal', 'vertical', 'wrapped', 'fish']:
        for family in FAMILIES:
            path = out / 'candidates' / f'candy-{family}-{suffix}.png'
            if path.exists():
                candidates_all[f'{family}-{suffix}'] = alpha_metrics(path)
    color_bomb = out / 'candidates' / 'candy-color-bomb.png'
    if color_bomb.exists():
        candidates_all['color-bomb'] = alpha_metrics(color_bomb)
    def rel(d):
        base = d['green']['occupiedAreaSumAlphaNorm'] or 1.0
        return {f: round(d[f]['occupiedAreaSumAlphaNorm'] / base, 4) for f in FAMILIES}
    metrics = {
        'definition': {
            'occupiedArea': 'sum(alpha/255), normalized by canvas area in the stored field suffix',
            'coverageAlpha02': 'fraction of pixels with alpha > 0.02',
            'centroid': 'sum(pixel * alpha) / sum(alpha) in 256px image coordinates',
        },
        'current': current,
        'candidates': {
            'normal': candidates_normal,
            'all': candidates_all,
        },
        'hierarchyRelativeToGreen': {
            'current': rel(current),
            'candidates': rel(candidates_normal),
        },
    }
    (out / 'metrics.json').write_text(json.dumps(metrics, indent=2) + '\n')
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', default=str(ROOT / 'docs/artwork/refinement'))
    parser.add_argument('--reference-dir', default='', help='Optional local-only reference crops for an extra comparison sheet')
    parser.add_argument('--reference-out', default='/private/tmp/candy-refinement-reference', help='Directory for the local reference sheet')
    parser.add_argument('--no-downsample', action='store_true')
    args = parser.parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = ROOT / out
    out.mkdir(parents=True, exist_ok=True)
    if not args.no_downsample:
        downsample_candidates(out)
    meta = load_metadata(out)
    metrics = write_metrics(out)
    build_hero(meta, out)
    build_geometry_comparison(meta, out)
    if args.reference_dir:
        build_geometry_comparison(meta, out, Path(args.reference_dir), Path(args.reference_out))
    build_geometry_qa(meta, out)
    build_variant_sheets(meta, out)
    build_lighting_sheet(meta, out)
    build_material_sheet(meta, out)
    build_color_management_sheet(meta, out)
    build_readability_sheet(out)
    build_board_comparison(out)
    build_candidate_sheet(out)
    build_special_compatibility_sheet(out)
    build_optical_weight_sheet(metrics, out)


if __name__ == '__main__':
    main()
