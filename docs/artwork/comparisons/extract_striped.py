"""Extract and composite complete striped candy reference layers.

In CandyCrushGame.swf each striped candy is split across two lossless bitmap
layers: a colored stripe layer and a complementary white stripe layer. Both
bitmaps are registered to the same sprite placement origin, so the complete
reference is produced by alpha-compositing the white layer first and the
colored layer second at (0, 0).

Usage:
    python3 extract_striped.py /path/to/CandyCrushSaga/swf/CandyCrushGame.swf
    python3 extract_striped.py /path/to/CandyCrushSaga --out /tmp/striped

The default output directory is `originals/` beside this script.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

from extract import extract

ROOT = Path(__file__).resolve().parent

# name -> (colored bitmap id, complementary white bitmap id)
STRIPED_LAYERS = {
    'red-horizontal': (170, 167),
    'orange-horizontal': (121, 124),
    'yellow-horizontal': (177, 174),
    'green-horizontal': (360, 363),
    'blue-horizontal': (163, 160),
    'purple-horizontal': (193, 190),
    'red-vertical': (98, 95),
    'orange-vertical': (197, 200),
    'yellow-vertical': (356, 353),
    'green-vertical': (320, 323),
    'blue-vertical': (316, 313),
    'purple-vertical': (85, 82),
}


def resolve_swf(path: Path) -> Path:
    if path.is_dir():
        candidates = [path / 'CandyCrushGame.swf', path / 'swf' / 'CandyCrushGame.swf']
        for candidate in candidates:
            if candidate.exists():
                return candidate
        raise FileNotFoundError(f'CandyCrushGame.swf not found under {path}')
    return path


def composite_striped(swf: Path, colored_id: int, white_id: int) -> Image.Image:
    colored = extract(swf, colored_id).convert('RGBA')
    white = extract(swf, white_id).convert('RGBA')
    width = max(colored.width, white.width)
    height = max(colored.height, white.height)
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    canvas.alpha_composite(white, (0, 0))
    canvas.alpha_composite(colored, (0, 0))
    return canvas


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('swf', type=Path, help='CandyCrushGame.swf or a checkout with swf/')
    parser.add_argument('--out', type=Path, default=ROOT / 'originals')
    args = parser.parse_args()
    swf = resolve_swf(args.swf)
    args.out.mkdir(parents=True, exist_ok=True)
    for name, (colored_id, white_id) in STRIPED_LAYERS.items():
        image = composite_striped(swf, colored_id, white_id)
        target = args.out / f'{name}.png'
        image.save(target)
        print(f'{name}: colored={colored_id} white={white_id} size={image.size} -> {target}')


if __name__ == '__main__':
    main()
