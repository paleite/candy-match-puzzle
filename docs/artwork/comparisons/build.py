"""Build full-color comparison images from the adjacent unmodified PNG sources."""
from pathlib import Path
import json
from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SIZE = 256
MARGIN = 12
BACKGROUND = (48, 45, 56, 255)


def fitted_image(path):
    image = Image.open(path).convert("RGBA")
    # Ignore faint outer shadow when finding the crop, while retaining it
    # inside the crop. Each image is fitted independently to the same box.
    bounds = image.getchannel("A").point(lambda a: 255 if a >= 32 else 0).getbbox()
    if not bounds:
        raise ValueError(f"Empty image: {path}")
    image = image.crop(bounds)
    image.thumbnail((SIZE - 2 * MARGIN, SIZE - 2 * MARGIN), Image.Resampling.LANCZOS)
    scale = (SIZE - 2 * MARGIN) / max(image.size)
    image = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), BACKGROUND)
    canvas.alpha_composite(image, ((SIZE - image.width) // 2, (SIZE - image.height) // 2))
    return canvas.convert("RGB")


def main():
    entries = json.loads((ROOT / "manifest.json").read_text())
    blends = ROOT / "blends"
    blends.mkdir(exist_ok=True)
    for entry in entries:
        if not entry["recreation"]:
            continue
        original = fitted_image(ROOT / entry["original"])
        recreation = fitted_image(ROOT / entry["recreation"])
        # Per-channel absolute difference, with identical pixels black.
        ImageChops.difference(original, recreation).save(blends / (entry["name"] + ".png"))

    # Three-column review sheets, using the exact same fitted inputs as the blends.
    sheets = ROOT / "sheets"
    sheets.mkdir(exist_ok=True)
    groups = {}
    for entry in entries:
        name = entry["name"]
        group = "boosters" if name.startswith("booster-") else name.rsplit("-", 1)[1]
        groups.setdefault(group, []).append(entry)
    font = ImageFont.load_default(size=17)
    for group, items in groups.items():
        tile = 160
        label = 150
        sheet = Image.new("RGB", (label + tile * 3, 48 + tile * len(items)), (24, 22, 30))
        draw = ImageDraw.Draw(sheet)
        for column, title in enumerate(("Original", "Difference", "Recreation")):
            draw.text((label + column * tile + 8, 12), title, font=font, fill="white")
        for row, entry in enumerate(items):
            y = 48 + row * tile
            draw.text((8, y + 60), entry["name"], font=font, fill="white")
            paths = [ROOT / entry["original"], blends / (entry["name"] + ".png"), ROOT / entry["recreation"] if entry["recreation"] else None]
            for column, path in enumerate(paths):
                x = label + column * tile
                if path and path.exists() and (column == 0 or entry["recreation"]):
                    image = Image.open(path).convert("RGB") if column == 1 else fitted_image(path)
                    sheet.paste(image.resize((tile, tile), Image.Resampling.LANCZOS), (x, y))
                else:
                    draw.text((x + 12, y + 60), "Unavailable", font=font, fill="#aaa2b5")
        sheet.save(sheets / (group + ".png"))


if __name__ == "__main__":
    main()
