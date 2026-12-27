#!/usr/bin/env python3
"""Build 256px candidates, metrics and comparison sheets for the authentic pass."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
# Previous production baseline (refinement pass candidates). Using this
# directory rather than docs/artwork/source keeps before/after sheets
# reproducible after the authentic candidates are adopted into source/.
BASELINE = ROOT / 'docs/artwork/refinement/candidates'
FAMILIES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple']
SIZE_COLUMNS = [256, 128, 64, 48, 32]
BG = (24, 20, 36, 255)
CARD = (32, 28, 48, 255)
CARD_LINE = (72, 64, 98, 255)
INK = (246, 244, 252, 255)
MUTED = (174, 168, 194, 255)
FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'
FONT_BOLD = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'


def font(size: int, bold: bool = False):
    path = FONT_BOLD if bold else FONT
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def resize_premultiplied(image: Image.Image, size: int) -> Image.Image:
    image = image.convert('RGBA')
    if image.size == (size, size):
        return image
    rgba = np.asarray(image, dtype=np.float32) / 255.0
    alpha = rgba[..., 3]
    prem = [rgba[..., c] * alpha for c in range(3)]
    resample = Image.Resampling.LANCZOS
    a_out = Image.fromarray(alpha, mode='F').resize((size, size), resample)
    out = np.zeros((size, size, 4), dtype=np.float32)
    alpha_out = np.asarray(a_out, dtype=np.float32)
    safe = np.where(alpha_out > 1e-5, alpha_out, 1.0)
    for c in range(3):
        ch = Image.fromarray(prem[c], mode='F').resize((size, size), resample)
        out[..., c] = np.clip(np.asarray(ch, dtype=np.float32) / safe, 0.0, 1.0)
    out[..., 3] = np.clip(alpha_out, 0.0, 1.0)
    return Image.fromarray(np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8), mode='RGBA')


def downsample_candidates(out: Path) -> None:
    masters = out / 'masters'
    candidates = out / 'candidates'
    candidates.mkdir(parents=True, exist_ok=True)
    count = 0
    for source in sorted(masters.glob('candy-*.png')):
        image = Image.open(source).convert('RGBA')
        resized = resize_premultiplied(image, 256)
        resized.save(candidates / source.name, optimize=True)
        count += 1
    print(f'[candidates] wrote {count} 256px candidates')


def _srgb_to_linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def analyze_image(path: Path) -> dict:
    arr = np.asarray(Image.open(path).convert('RGBA'), dtype=np.float32) / 255.0
    alpha = arr[..., 3]
    coverage = float((alpha > 0.02).mean())
    occupied = float(alpha.mean())
    ys, xs = np.where(alpha > 0.02)
    if len(xs) == 0:
        return {}
    width = int(xs.max() - xs.min() + 1)
    height = int(ys.max() - ys.min() + 1)
    h, w = alpha.shape
    weights = alpha[ys, xs]
    cx = float((xs * weights).sum() / weights.sum())
    cy = float((ys * weights).sum() / weights.sum())

    linear = _srgb_to_linear(arr[..., :3])
    # sRGB luminance (Rec. 709 linear coefficients).
    lum = 0.2126 * linear[..., 0] + 0.7152 * linear[..., 1] + 0.0722 * linear[..., 2]
    opaque = alpha > 0.5
    if opaque.any():
        p5, p50, p95 = [float(np.percentile(lum[opaque], p)) for p in (5, 50, 95)]
    else:
        p5 = p50 = p95 = 0.0

    # OKLab / OKLCH for perceptual chroma on opaque midtones.
    r, g, b = linear[..., 0], linear[..., 1], linear[..., 2]
    l_ = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m_ = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s_ = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_ = np.cbrt(np.maximum(l_, 0.0))
    m_ = np.cbrt(np.maximum(m_, 0.0))
    s_ = np.cbrt(np.maximum(s_, 0.0))
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    b_ = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    C = np.sqrt(a * a + b_ * b_)
    mid = opaque & (L > 0.25) & (L < 0.85)
    mid_chroma = float(np.median(C[mid])) if mid.any() else 0.0
    mid_L = float(np.median(L[mid])) if mid.any() else 0.0
    # Highlight distribution: bright opaque pixels and their principal axis.
    highlights = opaque & (lum > 0.55)
    highlight_frac = float(highlights.sum() / max(opaque.sum(), 1))
    highlight_angle = None
    highlight_elongation = None
    if highlights.sum() >= 8:
        hy, hx = np.where(highlights)
        mx, my = hx.mean(), hy.mean()
        cov = np.cov(np.vstack([hx - mx, hy - my]))
        eigvals, eigvecs = np.linalg.eigh(cov)
        major = eigvecs[:, int(np.argmax(eigvals))]
        highlight_angle = float(np.degrees(np.arctan2(major[1], major[0])) % 180.0)
        highlight_elongation = float(np.sqrt(max(eigvals[-1], 1e-6) / max(eigvals[0], 1e-6)))
    # Neutral-white stripe pixels: bright, low-chroma pixels in opaque area.
    neutral = opaque & (arr[..., :3].max(axis=2) > 0.72) & (C < 0.055)
    if neutral.any():
        mean_rgb = arr[..., :3][neutral].mean(axis=0)
        white_rgb = [float(v) for v in mean_rgb]
        white_br = float(mean_rgb[2] / max(mean_rgb[0], 1e-4))
    else:
        white_rgb = []
        white_br = None
    return {
        'coverageAlpha02': round(coverage, 4),
        'occupiedAreaSumAlphaNorm': round(occupied, 4),
        'bboxWidth': width,
        'bboxHeight': height,
        'aspect': round(width / max(height, 1), 4),
        'visualCentroidX': round(cx, 2),
        'visualCentroidY': round(cy, 2),
        'luminanceP05': round(p5, 4),
        'luminanceP50': round(p50, 4),
        'luminanceP95': round(p95, 4),
        'midtoneOklchChroma': round(mid_chroma, 4),
        'midtoneOklchLightness': round(mid_L, 4),
        'neutralWhiteRGB': [round(v, 4) for v in white_rgb],
        'neutralWhiteBlueRedRatio': round(white_br, 4) if white_br is not None else None,
        'highlightAreaFraction': round(highlight_frac, 4),
        'highlightPrincipalAngleDeg': round(highlight_angle, 2) if highlight_angle is not None else None,
        'highlightElongation': round(highlight_elongation, 3) if highlight_elongation is not None else None,
    }


def _normalized_alpha(path: Path, size: int = 256) -> np.ndarray:
    """Crop to alpha bbox and fit into a square canvas, preserving aspect."""
    im = Image.open(path).convert('RGBA')
    alpha = np.asarray(im, dtype=np.float32)[..., 3] / 255.0
    ys, xs = np.where(alpha > 0.02)
    if len(xs) == 0:
        return np.zeros((size, size), dtype=np.float32)
    crop = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    scale = min((size - 2) / crop.width, (size - 2) / crop.height)
    nw = max(1, round(crop.width * scale))
    nh = max(1, round(crop.height * scale))
    crop = crop.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(crop, ((size - nw) // 2, (size - nh) // 2))
    return np.asarray(canvas, dtype=np.float32)[..., 3] / 255.0


def silhouette_iou(a: Path, b: Path) -> float:
    ma = _normalized_alpha(a) > 0.35
    mb = _normalized_alpha(b) > 0.35
    union = np.logical_or(ma, mb).sum()
    return float(np.logical_and(ma, mb).sum() / union) if union else 0.0


def write_metrics(out: Path, reference_dir: Path | None) -> dict:
    base = BASELINE
    cand = out / 'candidates'
    kinds = [('normal', 1), ('horizontal', 1), ('vertical', 1), ('wrapped', 1), ('fish', 1)]
    current = {}
    candidates = {}
    for suffix, _ in kinds:
        for family in FAMILIES:
            name = f'candy-{family}-{suffix}.png'
            if (base / name).exists():
                current[f'{family}-{suffix}'] = analyze_image(base / name)
            if (cand / name).exists():
                candidates[f'{family}-{suffix}'] = analyze_image(cand / name)
    if (base / 'candy-color-bomb.png').exists():
        current['color-bomb'] = analyze_image(base / 'candy-color-bomb.png')
    if (cand / 'candy-color-bomb.png').exists():
        candidates['color-bomb'] = analyze_image(cand / 'candy-color-bomb.png')
    metrics = {
        'definition': {
            'baselineDirectory': 'docs/artwork/refinement/candidates (previous production baseline)',
            'coverageAlpha02': 'fraction of pixels with alpha > 0.02 at 256x256',
            'occupiedAreaSumAlphaNorm': 'sum(alpha)/255 normalized by 256x256 canvas',
            'aspect': 'alpha bbox width / height',
            'midtoneOklchChroma': 'median OKLCH chroma for opaque pixels with OKLab L in 0.25..0.85',
            'neutralWhiteBlueRedRatio': 'mean blue/red ratio of bright low-chroma pixels; 1.0 is neutral',
        },
        'current': current,
        'candidates': candidates,
    }
    if reference_dir is not None and reference_dir.exists():
        ref = {}
        for family in FAMILIES:
            p = reference_dir / f'{family}.png'
            if p.exists():
                ref[family] = analyze_image(p)
        metrics['localReferenceRegular'] = ref
        for family in FAMILIES:
            cand_path = cand / f'candy-{family}-normal.png'
            ref_path = reference_dir / f'{family}.png'
            if family in ref and cand_path.exists() and ref_path.exists():
                ref[family]['normalizedSilhouetteIoU'] = round(silhouette_iou(cand_path, ref_path), 4)
    (out / 'metrics.json').write_text(json.dumps(metrics, indent=2) + '\n')
    return metrics


def paste_fit(canvas: Image.Image, path: Path, box: tuple[int, int, int, int]) -> None:
    if not path.exists():
        return
    x0, y0, w, h = box
    im = Image.open(path).convert('RGBA')
    im.thumbnail((max(1, w), max(1, h)), Image.Resampling.LANCZOS)
    canvas.alpha_composite(im, (x0 + (w - im.width) // 2, y0 + (h - im.height) // 2))


def paste_exact(canvas: Image.Image, path: Path, cx: int, cy: int, size: int) -> None:
    if not path.exists():
        return
    im = Image.open(path).convert('RGBA')
    if im.size != (size, size):
        im = resize_premultiplied(im, size)
    canvas.alpha_composite(im, (cx - size // 2, cy - size // 2))


def draw_header(draw: ImageDraw.ImageDraw, width: int, title: str, subtitle: str) -> None:
    draw.text((32, 24), title, font=font(26, True), fill=INK)
    # wrap subtitle at roughly 110 characters
    words = subtitle.split()
    line = ''
    y = 62
    for word in words:
        if len(line) + len(word) + 1 > 128:
            draw.text((32, y), line, font=font(12), fill=MUTED)
            y += 17
            line = word
        else:
            line = (line + ' ' + word).strip()
    if line:
        draw.text((32, y), line, font=font(12), fill=MUTED)


def draw_footer(draw: ImageDraw.ImageDraw, width: int, height: int, text: str) -> None:
    draw.text((32, height - 42), text, font=font(11), fill=MUTED)


def build_hero(out: Path) -> None:
    margin = 32
    col_w = 212
    row_h = 258
    width = margin * 2 + 6 * col_w + 5 * 12
    height = 150 + row_h + 78
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width,
                'Authentic candy pass — regular candy candidates',
                'Original parametric Blender geometry rendered in Cycles CPU with differentiated confectionery materials, '
                'a higher key-to-fill studio rig and Khronos PBR Neutral. 1024px masters downsampled to 256px.')
    for i, family in enumerate(['green', 'blue', 'orange', 'red', 'purple', 'yellow']):
        x = margin + i * (col_w + 12)
        y = 138
        draw.rounded_rectangle((x, y, x + col_w, y + row_h), radius=12, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((x + 12, y + 10), family.title(), font=font(16, True), fill=INK)
        paste_fit(canvas, out / 'candidates' / f'candy-{family}-normal.png', (x + 10, y + 38, col_w - 20, 182))
        draw.text((x + 12, y + row_h - 28), f'candy-{family}-normal.png', font=font(10), fill=MUTED)
        draw.text((x + 12, y + row_h - 14), '256x256 RGBA candidate', font=font(10), fill=MUTED)
    draw_footer(draw, width, height,
                'Selected materials: red polished sugar; blue anisotropic hard sugar; green glossy gum; orange/yellow hard-boiled sugar; purple gummy.')
    canvas.convert('RGB').save(out / 'hero.png', optimize=True)


def _comparison_sheet(out: Path, filename: str, title: str, subtitle: str,
                      rows: list[tuple[str, str]], columns: list[tuple[str, Path]],
                      footer: str, reference_root: Path | None = None) -> None:
    margin = 32
    label_w = 126
    col_w = 226
    row_h = 252
    width = margin * 2 + label_w + len(columns) * col_w + (len(columns) - 1) * 10
    height = 154 + len(rows) * (row_h + 8) + 76
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width, title, subtitle)
    for j, (label, _) in enumerate(columns):
        x = margin + label_w + j * (col_w + 10)
        draw.text((x + 6, 126), label, font=font(13, True), fill=INK)
    for i, (label, suffix) in enumerate(rows):
        y = 152 + i * (row_h + 8)
        draw.text((margin, y + row_h // 2 - 8), label, font=font(14, True), fill=INK)
        for j, (_, root) in enumerate(columns):
            x = margin + label_w + j * (col_w + 10)
            draw.rounded_rectangle((x, y, x + col_w, y + row_h), radius=12, fill=CARD, outline=CARD_LINE, width=2)
            if reference_root is not None and root == reference_root:
                family = suffix.replace('candy-', '').split('-')[0]
                asset_path = root / f'{family}.png'
            else:
                asset_path = root / suffix
            paste_fit(canvas, asset_path, (x + 10, y + 10, col_w - 20, row_h - 20))
    draw_footer(draw, width, height, footer)
    canvas.convert('RGB').save(out / filename, optimize=True)
    print('[sheet]', filename)


def build_comparison_sheets(out: Path, reference_dir: Path | None,
                            reference_out: Path | None) -> None:
    base = BASELINE
    cand = out / 'candidates'
    # Regular
    rows = [(f.title(), f'candy-{f}-normal.png') for f in FAMILIES]
    cols = [('Current production', base), ('Authentic candidate', cand)]
    _comparison_sheet(out, 'comparison-regular.png',
                      'Regular candies — current vs authentic candidates',
                      'Rows: red, orange, yellow, green, blue, purple. Left: current production 256px textures. Right: candidate 256px textures '
                      'from the authentic geometry/material pass.',
                      rows, cols,
                      'Source products are original parametric renders; no King reference assets are stored in this repository.')
    if reference_dir is not None and reference_out is not None:
        reference_out.mkdir(parents=True, exist_ok=True)
        rcols = cols + [('Local reference (not committed)', reference_dir)]
        rrows = [(f.title(), f'candy-{f}-normal.png') for f in FAMILIES]
        _comparison_sheet(reference_out, 'comparison-regular-reference.png',
                          'Regular candies — local reference comparison',
                          'Local-only review sheet. Reference crops are from a local decomp reference atlas and remain outside the repository. '
                          'Reference differs in camera, lighting and compression; compare silhouette/material direction, not pixel identity.',
                          rrows, rcols,
                          'Reference imagery is not committed. This sheet exists only under the local reference output directory.',
                          reference_root=reference_dir)
    # Striped
    rows = []
    for suffix in ('horizontal', 'vertical'):
        for f in FAMILIES:
            rows.append((f'{f.title()} {suffix}', f'candy-{f}-{suffix}.png'))
    _comparison_sheet(out, 'comparison-striped.png',
                      'Striped candies — current vs authentic candidates',
                      'Rows: horizontal then vertical, in red/orange/yellow/green/blue/purple order. Stripes mix neutral white and family color '
                      'in the base color while sharing normals, roughness, coat and height.',
                      rows, cols,
                      'Stripe coordinates: per-shape geometry-aware attributes; no post-render white overlay or displacement.')
    # Specials
    rows = []
    for suffix in ('wrapped', 'fish'):
        for f in FAMILIES:
            rows.append((f'{f.title()} {suffix}', f'candy-{f}-{suffix}.png'))
    rows.append(('Color Bomb', 'candy-color-bomb.png'))
    _comparison_sheet(out, 'comparison-specials.png',
                      'Wrapped candies, gummy fish and Color Bomb — current vs candidates',
                      'Current left, candidate right. Wrapped uses conformal film shells with gathered/crimped ends (no decorative fasteners); '
                      'fish use streamlined integrated gummy bodies; Color Bomb uses Poisson-distributed embedded sugar pearls.',
                      rows, cols,
                      'Fish and wrapped designs preserve recognizability while adopting the selected confectionery material language.')


def build_candidate_overview(out: Path) -> None:
    suffixes = ['normal', 'horizontal', 'vertical', 'wrapped', 'fish']
    margin = 32
    col_w = 188
    row_h = 208
    gap = 10
    width = margin * 2 + 6 * col_w + 5 * gap + 26
    height = 144 + 6 * (row_h + gap) + 74
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width,
                'Authentic candidates — all 31 textures',
                '256x256 RGBA candidate textures from 1024px masters (regular, horizontal, vertical, wrapped, fish, Color Bomb). '
                'Current production textures remain unchanged until review/acceptance.')
    for r, suffix in enumerate(suffixes):
        y0 = 140 + r * (row_h + gap)
        draw.text((margin, y0 + 6), suffix.replace('normal', 'normal').title(), font=font(14, True), fill=INK)
        for c, family in enumerate(FAMILIES):
            x0 = margin + 26 + c * (col_w + gap)
            draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=10, fill=CARD, outline=CARD_LINE, width=2)
            paste_fit(canvas, out / 'candidates' / f'candy-{family}-{suffix}.png', (x0 + 8, y0 + 24, col_w - 16, row_h - 32))
            draw.text((x0 + 8, y0 + 5), f'{family} · {suffix}', font=font(10), fill=MUTED)
    # Color Bomb occupies the first cell of the final row.
    x0 = margin + 26
    y0 = 140 + 5 * (row_h + gap)
    draw.rounded_rectangle((x0, y0, x0 + col_w, y0 + row_h), radius=10, fill=CARD, outline=CARD_LINE, width=2)
    paste_fit(canvas, out / 'candidates' / 'candy-color-bomb.png', (x0 + 8, y0 + 24, col_w - 16, row_h - 32))
    draw.text((x0 + 8, y0 + 5), 'color bomb', font=font(10), fill=MUTED)
    draw_footer(draw, width, height, '31 total candidate textures · candidate directory: docs/artwork/authentic/candidates/')
    canvas.convert('RGB').save(out / 'candidate-overview.png', optimize=True)


def build_readability_sheets(out: Path, reference_dir: Path | None,
                             reference_out: Path | None) -> None:
    base = BASELINE
    cand = out / 'candidates'

    def readability_regular(target_out: Path, filename: str, include_reference: bool = False) -> None:
        sizes = [256, 128, 64, 48, 32]
        margin = 32
        label_w = 92
        boxes = {256: 260, 128: 134, 64: 76, 48: 62, 32: 46}
        gap = 8
        ncols = 2 if not include_reference else 3
        group_w = {s: boxes[s] * ncols + gap * (ncols - 1) for s in sizes}
        width = margin * 2 + label_w + sum(group_w.values()) + gap * (len(sizes) - 1)
        row_h = 276
        height = 170 + 6 * (row_h + 10) + 70
        canvas = Image.new('RGBA', (width, height), BG)
        draw = ImageDraw.Draw(canvas)
        draw_header(draw, width,
                    'Readability — regular candies at gameplay sizes',
                    'Actual-pixel alpha-aware resamples at 256 / 128 / 64 / 48 / 32 px. Each family row shows current (purple card) and candidate '
                    '(green card); local reference adds a third card for review only.')
        x = margin + label_w
        for s in sizes:
            draw.text((x + 2, 140), f'{s}px', font=font(12, True), fill=INK)
            x += group_w[s] + gap
        for row, family in enumerate(FAMILIES):
            y = 172 + row * (row_h + 10)
            draw.text((margin, y + row_h // 2 - 8), family.title(), font=font(14, True), fill=INK)
            x = margin + label_w
            for s in sizes:
                box = boxes[s]
                for j, root in enumerate([base, cand] + ([reference_dir] if include_reference else [])):
                    bx = x + j * (box + gap)
                    draw.rounded_rectangle((bx, y, bx + box, y + row_h), radius=10, fill=CARD, outline=CARD_LINE, width=1)
                    if root is not None:
                        name = f'candy-{family}-normal.png' if root != reference_dir else f'{family}.png'
                        p = root / name
                        if p.exists():
                            if root == reference_dir:
                                im = Image.open(p).convert('RGBA')
                                im.thumbnail((min(box - 8, s if s < 256 else 256), min(row_h - 8, s if s < 256 else 256)), Image.Resampling.LANCZOS)
                                canvas.alpha_composite(im, (bx + (box - im.width) // 2, y + (row_h - im.height) // 2))
                            else:
                                paste_exact(canvas, p, bx + box // 2, y + row_h // 2, s)
                x += group_w[s] + gap
        draw_footer(draw, width, height, 'At 32–64px the silhouettes stay distinguishable: red bend, blue flange, green waist, orange ring, purple lobes, yellow drop.')
        canvas.convert('RGB').save(target_out / filename, optimize=True)
        print('[sheet]', filename)

    readability_regular(out, 'readability-regular.png')
    if reference_dir is not None and reference_out is not None:
        reference_out.mkdir(parents=True, exist_ok=True)
        readability_regular(reference_out, 'readability-regular-reference.png', include_reference=True)

    # All 31 assets at 128/64/48/32 px, current vs candidate.
    assets = []
    for suffix in ('normal', 'horizontal', 'vertical', 'wrapped', 'fish'):
        for family in FAMILIES:
            assets.append((f'{family} {suffix}', f'candy-{family}-{suffix}.png'))
    assets.append(('color bomb', 'candy-color-bomb.png'))
    margin = 32
    label_w = 150
    sizes = [128, 64, 48, 32]
    boxes = {128: 136, 64: 74, 48: 60, 32: 44}
    gap = 10
    group_w = {s: boxes[s] * 2 + 4 for s in sizes}
    width = margin * 2 + label_w + sum(group_w.values()) + gap * (len(sizes) - 1)
    row_h = 142
    height = 152 + len(assets) * row_h + 64
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width,
                'Readability — all 31 candidate assets at 128 / 64 / 48 / 32 px',
                'Each row: current (purple cards) and candidate (green cards) at 128, 64, 48 and 32 pixels. '
                'Same downsampling and display scale.')
    x = margin + label_w
    for s in sizes:
        draw.text((x + 2, 128), f'{s}px old / new', font=font(11, True), fill=INK)
        x += group_w[s] + gap
    for i, (label, filename) in enumerate(assets):
        y = 152 + i * row_h
        draw.text((margin, y + row_h // 2 - 8), label, font=font(12, True), fill=INK)
        x = margin + label_w
        for s in sizes:
            box = boxes[s]
            for j, root in enumerate([base, cand]):
                bx = x + j * (box + 2)
                draw.rounded_rectangle((bx, y, bx + box, y + row_h - 4), radius=8, fill=CARD, outline=CARD_LINE, width=1)
                paste_exact(canvas, root / filename, bx + box // 2, y + (row_h - 4) // 2, s)
            x += group_w[s] + gap
    draw_footer(draw, width, height, 'Candidate directory: docs/artwork/authentic/candidates/. Selected candidates are adopted into docs/artwork/source/ and the runtime atlas.')
    canvas.convert('RGB').save(out / 'readability-all.png', optimize=True)
    print('[sheet] readability-all.png')


def build_master_comparison_sheet(out: Path) -> None:
    """1024px 1:1 comparison of regular candies: previous pass vs authentic."""
    old = ROOT / 'docs/artwork/refinement/masters'
    new = out / 'masters'
    cell = 1024
    margin = 32
    label_w = 104
    gap = 16
    header_h = 118
    row_h = cell + 16
    width = margin * 2 + label_w + 2 * cell + gap
    height = header_h + len(FAMILIES) * row_h + 54
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width,
                'Master-resolution comparison — regular candies (1024px, 1:1)',
                'Left: previous refinement pass master. Right: authentic pass master. Both rendered at 1024px 16-bit RGBA; '
                'displayed at native pixel scale. Local reference comparison is kept outside the repository.')
    for j, title in enumerate(('Previous pass', 'Authentic candidate')):
        x = margin + label_w + j * (cell + gap)
        draw.text((x, header_h - 18), title, font=font(15, True), fill=INK)
    for i, family in enumerate(FAMILIES):
        y = header_h + i * row_h
        draw.text((margin, y + cell // 2 - 8), family.title(), font=font(18, True), fill=INK)
        for j, root in enumerate((old, new)):
            x = margin + label_w + j * (cell + gap)
            draw.rounded_rectangle((x, y, x + cell, y + cell), radius=12, fill=CARD, outline=CARD_LINE, width=2)
            p = root / f'candy-{family}-normal.png'
            if p.exists():
                im = Image.open(p).convert('RGBA')
                if im.size != (cell, cell):
                    im = im.resize((cell, cell), Image.Resampling.LANCZOS)
                canvas.alpha_composite(im, (x, y))
    draw_footer(draw, width, height, 'All 31 authentic masters (regular, striped, wrapped, fish, Color Bomb) are stored at docs/artwork/authentic/masters/.')
    canvas.convert('RGB').save(out / 'master-regular-comparison.png', optimize=True)
    print('[sheet] master-regular-comparison.png')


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
    draw_header(draw, width,
                'Gameplay board preview — current vs authentic candidates',
                'Identical 8x8 tile grid, board tile, cell size, candy positions and display dimensions. '
                'Left: existing production textures. Right: authentic 256px candidates including fish and Color Bomb.')
    tile = Image.open(ROOT / 'docs/artwork/source/board-tile.png').convert('RGBA').resize((cell, cell), Image.Resampling.LANCZOS)
    pattern = [
        [('green', 'normal'), ('blue', 'horizontal'), ('yellow', 'normal'), ('red', 'vertical'), ('purple', 'normal'), ('orange', 'horizontal'), ('blue', 'normal'), ('green', 'vertical')],
        [('orange', 'normal'), ('purple', 'wrapped'), ('red', 'normal'), ('yellow', 'vertical'), ('green', 'normal'), ('orange', 'normal'), ('yellow', 'wrapped'), ('blue', 'vertical')],
        [('red', 'wrapped'), ('green', 'horizontal'), ('blue', 'fish'), ('purple', 'horizontal'), ('orange', 'vertical'), ('yellow', 'normal'), ('green', 'wrapped'), ('purple', 'vertical')],
        [('yellow', 'horizontal'), ('red', 'normal'), ('purple', 'wrapped'), ('green', 'normal'), ('blue', 'horizontal'), ('red', 'normal'), ('orange', 'wrapped'), ('yellow', 'normal')],
        [('blue', 'vertical'), ('orange', 'normal'), ('green', 'normal'), ('yellow', 'wrapped'), ('purple', 'normal'), ('red', 'horizontal'), ('blue', 'normal'), ('orange', 'vertical')],
        [('purple', 'normal'), ('yellow', 'normal'), ('red', 'wrapped'), ('blue', 'fish'), ('green', 'horizontal'), ('purple', 'vertical'), ('yellow', 'horizontal'), ('green', 'normal')],
        [('green', 'wrapped'), ('blue', 'normal'), ('orange', 'horizontal'), ('purple', 'normal'), ('red', 'vertical'), ('yellow', 'normal'), ('green', 'normal'), ('blue', 'wrapped')],
        [('orange', 'vertical'), ('purple', 'normal'), ('yellow', 'wrapped'), ('green', 'normal'), ('blue', 'normal'), ('red', 'wrapped'), ('purple', 'horizontal'), ('orange', 'normal')],
    ]
    special_bomb = (7, 4)
    roots = [(0, 'Previous production textures', BASELINE),
             (1, 'Authentic candidate textures', out / 'candidates')]
    for side, label, root in roots:
        bx = margin + side * (board_px + gap)
        by = 132
        draw.text((bx, by - 22), label, font=font(14, True), fill=INK)
        draw.rounded_rectangle((bx - 8, by - 8, bx + board_px + 8, by + board_px + 8), radius=14, fill=(31, 27, 46, 255), outline=CARD_LINE, width=2)
        for r in range(grid):
            for c in range(grid):
                cx = bx + c * cell
                cy = by + r * cell
                canvas.alpha_composite(tile, (cx, cy))
                if (r, c) == special_bomb:
                    path = root / 'candy-color-bomb.png'
                else:
                    color, suffix = pattern[r][c]
                    path = root / f'candy-{color}-{suffix}.png'
                if not path.exists():
                    continue
                art = Image.open(path).convert('RGBA')
                ratio = (cell * 0.82) / max(art.width, art.height)
                art = Image.open(path).convert('RGBA')
                art.thumbnail((int(cell * 0.86), int(cell * 0.86)), Image.Resampling.LANCZOS)
                canvas.alpha_composite(art, (cx + (cell - art.width) // 2, cy + (cell - art.height) // 2))
    draw_footer(draw, width, height,
                'Board tile is identical; candies use the actual 256px textures from each set. Authentic candidates are adopted into docs/artwork/source/ and the runtime atlas.')
    canvas.convert('RGB').save(out / 'board-comparison.png', optimize=True)
    print('[sheet] board-comparison.png')


def _experiment_meta(meta: dict) -> dict:
    return {s['name']: s for s in meta.get('shots', [])}


def build_experiment_sheets(out: Path, meta: dict) -> None:
    by = _experiment_meta(meta)
    exp = out / 'experiments'

    def sheet(filename: str, title: str, subtitle: str, names: list[str],
              cols: int, card_labels: bool = True, footer: str = '') -> None:
        margin = 32
        card_w = 236
        card_h = 266
        gap = 12
        rows = (len(names) + cols - 1) // cols
        width = margin * 2 + cols * card_w + (cols - 1) * gap
        height = 152 + rows * (card_h + gap) + 68
        canvas = Image.new('RGBA', (width, height), BG)
        draw = ImageDraw.Draw(canvas)
        draw_header(draw, width, title, subtitle)
        for i, name in enumerate(names):
            x = margin + (i % cols) * (card_w + gap)
            y = 148 + (i // cols) * (card_h + gap)
            draw.rounded_rectangle((x, y, x + card_w, y + card_h), radius=12, fill=CARD, outline=CARD_LINE, width=2)
            if card_labels:
                draw.text((x + 10, y + 8), name, font=font(11, True), fill=INK)
                desc = by.get(name, {}).get('description', '')
                if desc:
                    # short description wrapped to two lines
                    words = desc.split()
                    line = ''
                    yy = y + card_h - 38
                    for w in words:
                        if len(line) + len(w) + 1 > 36:
                            draw.text((x + 10, yy), line, font=font(9), fill=MUTED)
                            yy += 12
                            line = w
                        else:
                            line = (line + ' ' + w).strip()
                    draw.text((x + 10, min(yy, y + card_h - 12)), line, font=font(9), fill=MUTED)
            p = exp / f'{name}.png'
            if p.exists():
                paste_fit(canvas, p, (x + 8, y + (26 if card_labels else 8), card_w - 16, card_h - (64 if card_labels else 16)))
        if footer:
            draw_footer(draw, width, height, footer)
        canvas.convert('RGB').save(out / filename, optimize=True)
        print('[sheet]', filename)

    sheet('lighting-comparison.png',
          'Lighting ablation — isolated light contributions',
          'Same geometry, material, exposure (-0.40 EV) and Khronos PBR Neutral. New-rig cards add one source at a time: environment only, '
          'key only, key+fill, key+strip, key+strip+fill, then selected all-lights. Selected rig: key 850 W 2.6x1.5, strip 220 W 3.6x0.42, '
          'fill 35 W, rim 85 W, world 0.035.',
          ['lighting-baseline-rig', 'lighting-environment-only', 'lighting-key-only',
           'lighting-key-fill', 'lighting-key-strip', 'lighting-key-strip-fill',
           'lighting-strip-added'], 4,
          footer='Only the enabled light set changes within the new rig; the baseline card shows the previous pass rig for reference.')

    # Color management 3 rows × 6 families
    names = [f'color-{slug}-{c}' for slug in ('standard', 'agx', 'khronos-pbr-neutral') for c in FAMILIES]
    margin = 32
    card_w = 180
    card_h = 196
    gap = 8
    width = margin * 2 + 90 + 6 * card_w + 5 * gap
    height = 152 + 3 * (card_h + gap) + 68
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width,
                'Color management — Standard / AgX / Khronos PBR Neutral',
                'Same geometry, lighting, material and exposure; only Blender view transform changes. Khronos PBR Neutral preserves strong chroma '
                'and highlight roll-off better than Standard clipping and AgX desaturation for this candy palette.')
    for r, slug in enumerate(('standard', 'agx', 'khronos-pbr-neutral')):
        y = 148 + r * (card_h + gap)
        draw.text((margin, y + card_h // 2 - 10), {'standard': 'Standard', 'agx': 'AgX', 'khronos-pbr-neutral': 'Khronos PBR\nNeutral'}[slug],
                  font=font(13, True), fill=INK)
        for c, family in enumerate(FAMILIES):
            x = margin + 90 + c * (card_w + gap)
            draw.rounded_rectangle((x, y, x + card_w, y + card_h), radius=10, fill=CARD, outline=CARD_LINE, width=2)
            paste_fit(canvas, exp / f'color-{slug}-{family}.png', (x + 6, y + 22, card_w - 12, card_h - 28))
            draw.text((x + 8, y + 5), family, font=font(10), fill=MUTED)
    draw_footer(draw, width, height, 'Selected: Khronos PBR Neutral. Values are view-transform comparisons, not post-process saturation boosts.')
    canvas.convert('RGB').save(out / 'color-management-comparison.png', optimize=True)
    print('[sheet] color-management-comparison.png')

    names = ['mat-roughness-008', 'mat-roughness-014', 'mat-roughness-020',
             'mat-coat-weight-020', 'mat-coat-weight-035', 'mat-coat-weight-050',
             'mat-coat-roughness-003', 'mat-coat-roughness-010', 'mat-coat-roughness-020',
             'mat-transmission-000', 'mat-transmission-008', 'mat-transmission-018',
             'mat-sss-000', 'mat-sss-012', 'mat-sss-024',
             'mat-ior-145', 'mat-ior-152', 'mat-ior-160',
             'mat-specular-025', 'mat-specular-045', 'mat-specular-070',
             'mat-chroma-muted-red', 'mat-chroma-selected-red', 'mat-chroma-saturated-red',
             'mat-chroma-muted-blue', 'mat-chroma-selected-blue', 'mat-chroma-saturated-blue']
    sheet('material-comparison.png',
          'Material ablations — isolated single properties',
          'Rows: roughness 0.08/0.14/0.20; coat weight 0.20/0.35/0.50 at fixed coat roughness; coat roughness '
          '0.03/0.10/0.20 at fixed coat weight; orange transmission 0/0.08/0.18; purple subsurface 0/0.12/0.24; '
          'green IOR 1.45/1.52/1.60; red specular IOR level 0.25/0.45/0.70; red and blue chroma direction.',
          names, 3,
          footer='Each row varies one property only. Selected values balance gloss, translucency and saturated shadow separation without metallic shading.')

    sheet('blue-directional-comparison.png',
          'Blue directional surface finish — mechanism isolation',
          'Same geometry, camera, exposure and Khronos PBR Neutral. Strip-light changes are isolated from anisotropy and directional micro-normal variation.',
          ['blue-dir-isotropic', 'blue-dir-anisotropy-only', 'blue-dir-micro-only',
           'blue-dir-strip-only', 'blue-dir-combined'], 5,
          footer='Selected: circumferential anisotropy + elongated strip light; directional microtexture rejected as unnecessary complexity.')

    sheet('stripe-construction-comparison.png',
          'Stripe construction — mapping and white material ablations',
          'Blue horizontal: legacy planar cream, attribute cream, attribute with controlled 0.06 inclination, selected attribute neutral. '
          'Red vertical legacy planar vs selected geometry-aware neutral; purple horizontal geometry-aware selected.',
          ['stripe-planar-cream-blue-h', 'stripe-attr-cream-blue-h', 'stripe-attr-inclined-blue-h',
           'stripe-attr-neutral-blue-h', 'stripe-planar-cream-red-v', 'stripe-attr-neutral-red-v',
           'stripe-attr-neutral-purple-h'], 3,
          footer='Selected: geometry-aware vertex coordinates + neutral-white base-color mix; inclination rejected; normals, roughness, coat and height remain shared.')


def build_diagnostics_sheet(out: Path, meta: dict) -> None:
    diag = out / 'diagnostics'
    margin = 32
    card_w = 390
    card_h = 430
    width = margin * 2 + 2 * card_w + 16
    height = 160 + card_h + 80
    canvas = Image.new('RGBA', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw_header(draw, width,
                'Diagnostic passes — blue beauty and stripe mask',
                'Beauty render at 512px plus the emission-mask pass built from the geometry-aware stripe attribute. '
                'The companion multilayer EXR contains Diffuse Color, Diffuse/Glossy Direct and Indirect, Transmission, Ambient Occlusion and Normal passes.')
    for i, (title, p) in enumerate([
        ('Beauty (selected blue normal)', diag / 'blue-beauty.png'),
        ('Stripe mask (blue horizontal, stripe_h attribute)', diag / 'stripe-mask.png'),
    ]):
        x = margin + i * (card_w + 16)
        y = 150
        draw.rounded_rectangle((x, y, x + card_w, y + card_h), radius=12, fill=CARD, outline=CARD_LINE, width=2)
        draw.text((x + 12, y + 10), title, font=font(13, True), fill=INK)
        paste_fit(canvas, p, (x + 12, y + 38, card_w - 24, card_h - 54))
    draw_footer(draw, width, height,
                'Multilayer diagnostic EXR: docs/artwork/authentic/diagnostics/blue-diagnostic.exr. AO is not multiplied into the beauty pass.')
    canvas.convert('RGB').save(out / 'diagnostics-overview.png', optimize=True)
    print('[sheet] diagnostics-overview.png')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', default=str(ROOT / 'docs/artwork/authentic'))
    parser.add_argument('--reference-dir', default='', help='Optional local-only reference crops for extra comparison sheets')
    parser.add_argument('--reference-out', default='/private/tmp/authentic-reference-comparison')
    parser.add_argument('--no-downsample', action='store_true')
    args = parser.parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = ROOT / out
    out.mkdir(parents=True, exist_ok=True)
    reference_dir = Path(args.reference_dir) if args.reference_dir else None
    reference_out = Path(args.reference_out) if args.reference_out else None
    if not args.no_downsample:
        downsample_candidates(out)
    meta = json.loads((out / 'renders' / 'metadata.json').read_text())
    metrics = write_metrics(out, reference_dir)
    if reference_dir is not None and reference_out is not None and metrics.get('localReferenceRegular'):
        reference_out.mkdir(parents=True, exist_ok=True)
        (reference_out / 'metrics-reference.json').write_text(json.dumps(metrics['localReferenceRegular'], indent=2) + '\n')
    build_hero(out)
    build_comparison_sheets(out, reference_dir, reference_out)
    build_candidate_overview(out)
    build_readability_sheets(out, reference_dir, reference_out)
    build_master_comparison_sheet(out)
    build_board_comparison(out)
    build_experiment_sheets(out, meta)
    build_diagnostics_sheet(out, meta)


if __name__ == '__main__':
    main()
