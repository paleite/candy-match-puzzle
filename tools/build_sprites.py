#!/usr/bin/env python3
"""Build runtime sprite atlases from the canonical artwork sources.

Inputs:
- `src/assets/manifest.ts` — asset ids, source filenames and full-tier-only markers.
- `docs/artwork/source/*.png` — canonical source artwork (original master PNGs,
  including the refined regular candy artwork).

Outputs:
- `public/assets/sprites/{standard,full}.webp` — primary runtime atlases.
- `public/assets/sprites/{standard,full}.png` — lossless fallback atlases.
- `public/assets/sprites/ui-panel.webp` / `.png` — the one non-sprite background
  that CSS stretches with `background-size: cover`.
- `src/assets/sprite-atlas.ts` — generated frame metadata imported by the runtime.

WebP is the primary format; the PNG atlas is a fallback for browsers or decoding
paths that reject WebP. Keep both tiers because the runtime selects `standard` up
to DPR 2 and `full` above it.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'src/assets/manifest.ts'
DEFAULT_SOURCE = ROOT / 'docs/artwork/source'
OUTPUT = ROOT / 'public/assets/sprites'
GENERATED_META = ROOT / 'src/assets/sprite-atlas.ts'

# The victory panel is stretched with `background-size: cover` over a non-square
# panel, so it cannot be cropped from a square atlas with CSS background sizing.
# It is emitted as a standalone WebP + PNG pair instead.
STANDALONE = {'ui-panel'}

ATLAS_WIDTH = 2048
PADDING = 2
WEBP_QUALITY = 92


def parse_manifest() -> tuple[list[tuple[str, str, int, int]], set[str]]:
    text = MANIFEST.read_text()
    entries = re.findall(
        r"'([^']+)': \{ file: 'images/([^']+)', width: (\d+), height: (\d+), purpose: '[^']*' \}",
        text,
    )
    if not entries:
        raise SystemExit('No image assets found in src/assets/manifest.ts')
    full_only_match = re.search(r'const FULL_TIER_ONLY[^=]*= \{(.*?)\n\}', text, re.S)
    full_only = set(re.findall(r"'([^']+)': true", full_only_match.group(1))) if full_only_match else set()
    parsed = [(asset_id, filename, int(width), int(height)) for asset_id, filename, width, height in entries]
    ids = {asset_id for asset_id, _, _, _ in parsed}
    missing = full_only - ids
    if missing:
        raise SystemExit(f'FULL_TIER_ONLY references unknown ids: {sorted(missing)}')
    return parsed, full_only


def resize_premultiplied(image: Image.Image, width: int, height: int) -> Image.Image:
    """Alpha-aware Lanczos downsample using premultiplied RGB."""
    if image.size == (width, height):
        return image.convert('RGBA')
    rgba = np.asarray(image.convert('RGBA'), dtype=np.float32) / 255.0
    alpha = rgba[..., 3]
    prem = [rgba[..., c] * alpha for c in range(3)]
    resample = Image.Resampling.LANCZOS
    alpha_out = np.asarray(
        Image.fromarray(alpha, mode='F').resize((width, height), resample), dtype=np.float32
    )
    prem_out = [
        np.asarray(Image.fromarray(channel, mode='F').resize((width, height), resample), dtype=np.float32)
        for channel in prem
    ]
    out = np.zeros((height, width, 4), dtype=np.float32)
    safe = np.where(alpha_out > 1e-5, alpha_out, 1.0)
    for c in range(3):
        out[..., c] = np.clip(prem_out[c] / safe, 0.0, 1.0)
    out[..., 3] = np.clip(alpha_out, 0.0, 1.0)
    out8 = np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(out8, mode='RGBA')


def load_images(
    entries: list[tuple[str, str, int, int]], full_only: set[str], source: Path, tier: str
) -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {}
    for asset_id, filename, width, height in entries:
        path = source / filename
        if not path.exists():
            raise SystemExit(f'Missing source artwork: {path}')
        image = Image.open(path).convert('RGBA')
        if image.size != (width, height):
            raise SystemExit(
                f'Source size mismatch for {filename}: expected {width}x{height}, got {image.width}x{image.height}'
            )
        if tier == 'standard' and asset_id not in full_only:
            image = resize_premultiplied(image, width // 2, height // 2)
        images[asset_id] = image
    return images


def pack(images: dict[str, Image.Image], width: int = ATLAS_WIDTH, padding: int = PADDING):
    """Deterministic height-sorted shelf packing with transparent padding."""
    order = sorted(images.items(), key=lambda item: (-item[1].height, -item[1].width, item[0]))
    placements: dict[str, tuple[int, int, int, int]] = {}
    x = 0
    y = 0
    row_height = 0
    for asset_id, image in order:
        w, h = image.size
        if w > width:
            raise SystemExit(f'{asset_id} is wider than atlas width {width}')
        if x > 0 and x + w > width:
            x = 0
            y += row_height + padding
            row_height = 0
        placements[asset_id] = (x, y, w, h)
        x += w + padding
        row_height = max(row_height, h)
    return placements, width, y + row_height


def build_atlas(images: dict[str, Image.Image], out_stem: Path) -> tuple[int, int, dict[str, tuple[int, int, int, int]]]:
    placements, width, height = pack(images)
    atlas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    for asset_id, (x, y, w, h) in placements.items():
        atlas.alpha_composite(images[asset_id], (x, y))
    out_stem.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(out_stem.with_suffix('.png'), optimize=True)
    atlas.save(out_stem.with_suffix('.webp'), quality=WEBP_QUALITY, method=6)
    return width, height, placements


def write_metadata(
    sizes: dict[str, tuple[int, int]], frames: dict[str, dict[str, tuple[int, int, int, int]]],
    standalone: dict[str, tuple[int, int]],
) -> None:
    lines = [
        '// Generated by tools/build_sprites.py. Do not edit by hand.',
        '',
        'export type SpriteRect = Readonly<{ x: number; y: number; width: number; height: number }>',
        'export type SpriteAtlasLayout = Readonly<{ width: number; height: number; frames: Readonly<Record<string, SpriteRect>> }>',
        '',
        "export const SPRITE_ATLAS: Readonly<Record<'standard' | 'full', SpriteAtlasLayout>> = {",
    ]
    for tier in ('standard', 'full'):
        width, height = sizes[tier]
        lines.append(f'  {tier}: {{')
        lines.append(f'    width: {width},')
        lines.append(f'    height: {height},')
        lines.append('    frames: {')
        for asset_id in sorted(frames[tier]):
            x, y, w, h = frames[tier][asset_id]
            lines.append(f"      '{asset_id}': {{ x: {x}, y: {y}, width: {w}, height: {h} }},")
        lines.append('    },')
        lines.append('  },')
    lines.append('}')
    lines.append('')
    lines.append('export const STANDALONE_IMAGES = {')
    for asset_id in sorted(standalone):
        width, height = standalone[asset_id]
        lines.append(f"  '{asset_id}': {{ width: {width}, height: {height} }},")
    lines.append('} as const')
    lines.append('')
    GENERATED_META.write_text('\n'.join(lines))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=DEFAULT_SOURCE)
    parser.add_argument('--out', type=Path, default=OUTPUT)
    args = parser.parse_args()

    entries, full_only = parse_manifest()
    all_images = load_images(entries, full_only, args.source, 'full')
    standard_images = load_images(entries, full_only, args.source, 'standard')

    atlas_ids = [asset_id for asset_id, _, _, _ in entries if asset_id not in STANDALONE]
    standalone_ids = [asset_id for asset_id, _, _, _ in entries if asset_id in STANDALONE]
    sizes: dict[str, tuple[int, int]] = {}
    frames: dict[str, dict[str, tuple[int, int, int, int]]] = {}
    for tier, images in (('standard', standard_images), ('full', all_images)):
        width, height, placements = build_atlas(
            {asset_id: images[asset_id] for asset_id in atlas_ids}, args.out / tier
        )
        sizes[tier] = (width, height)
        frames[tier] = placements

    standalone_sizes: dict[str, tuple[int, int]] = {}
    for asset_id in standalone_ids:
        image = all_images[asset_id]
        image.save(args.out / f'{asset_id}.png', optimize=True)
        image.save(args.out / f'{asset_id}.webp', quality=WEBP_QUALITY, method=6)
        standalone_sizes[asset_id] = image.size

    write_metadata(sizes, frames, standalone_sizes)

    for tier in ('standard', 'full'):
        webp = args.out / f'{tier}.webp'
        png = args.out / f'{tier}.png'
        print(
            f'{tier}: {sizes[tier][0]}x{sizes[tier][1]}, {len(frames[tier])} frames, '
            f'webp {webp.stat().st_size / 1024:.1f} KiB, png {png.stat().st_size / 1024:.1f} KiB'
        )
    for asset_id in standalone_ids:
        webp = args.out / f'{asset_id}.webp'
        png = args.out / f'{asset_id}.png'
        print(
            f'{asset_id}: {standalone_sizes[asset_id][0]}x{standalone_sizes[asset_id][1]}, '
            f'webp {webp.stat().st_size / 1024:.1f} KiB, png {png.stat().st_size / 1024:.1f} KiB'
        )


if __name__ == '__main__':
    sys.exit(main())
