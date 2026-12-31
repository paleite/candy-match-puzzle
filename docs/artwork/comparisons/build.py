"""Build comparison blends, review sheets, and quantitative metrics.

The metrics use only Pillow so the archive remains reproducible with the same
dependency as the review sheets.

- visualDelta: mean absolute RGB difference (0-100) between independently
  fitted 256px review canvases.
- silhouetteMismatch: 100 * (1 - intersection/union) of normalized binary
  alpha masks (alpha > 0.35, cropped and aspect-fitted to 254px).
- stripe.interiorVisualDelta: visualDelta restricted to the eroded overlapping
  silhouette, excluding outlines and background.
- stripe.profileCorrelation: Pearson correlation of the mean luminance profile
  along the stripe-normal axis (rows for horizontal stripes, columns for
  vertical stripes) inside the eroded intersection. 1.0 means matching band
  spacing/phase contrast; 0.0 means uncorrelated bands.
"""

from pathlib import Path
import json
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent
SIZE = 256
MARGIN = 12
BACKGROUND = (48, 45, 56, 255)
ALPHA_CROP_THRESHOLD = 32
SILHOUETTE_THRESHOLD = 0.35


def fitted_image(path):
    image = Image.open(path).convert("RGBA")
    # Ignore faint outer shadow when finding the crop, while retaining it
    # inside the crop. Each image is fitted independently to the same box.
    bounds = image.getchannel("A").point(lambda a: 255 if a >= ALPHA_CROP_THRESHOLD else 0).getbbox()
    if not bounds:
        raise ValueError(f"Empty image: {path}")
    image = image.crop(bounds)
    image.thumbnail((SIZE - 2 * MARGIN, SIZE - 2 * MARGIN), Image.Resampling.LANCZOS)
    scale = (SIZE - 2 * MARGIN) / max(image.size)
    image = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), BACKGROUND)
    canvas.alpha_composite(image, ((SIZE - image.width) // 2, (SIZE - image.height) // 2))
    return canvas.convert("RGB")


def silhouette_canvas(path):
    image = Image.open(path).convert("RGBA")
    cutoff = SILHOUETTE_THRESHOLD * 255.0
    alpha = image.getchannel("A").point(lambda a: 255 if a > cutoff else 0)
    bounds = alpha.getbbox()
    if not bounds:
        raise ValueError(f"Empty image: {path}")
    crop = image.crop(bounds)
    scale = min((SIZE - 2) / crop.width, (SIZE - 2) / crop.height)
    width = max(1, round(crop.width * scale))
    height = max(1, round(crop.height * scale))
    crop = crop.resize((width, height), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.alpha_composite(crop, ((SIZE - width) // 2, (SIZE - height) // 2))
    return canvas


def silhouette_mask(canvas):
    cutoff = SILHOUETTE_THRESHOLD * 255.0
    return canvas.getchannel("A").point(lambda a: 255 if a > cutoff else 0)


def visual_delta(original, recreation):
    difference = ImageChops.difference(original, recreation)
    return sum(ImageStat.Stat(difference).mean) / 3.0 / 255.0 * 100.0


def silhouette_mismatch(original_mask, recreation_mask):
    intersection = ImageChops.darker(original_mask, recreation_mask)
    union = ImageChops.lighter(original_mask, recreation_mask)
    inter_pixels = ImageStat.Stat(intersection).sum[0] / 255.0
    union_pixels = ImageStat.Stat(union).sum[0] / 255.0
    return 0.0 if union_pixels == 0 else (1.0 - inter_pixels / union_pixels) * 100.0


def normalize(values):
    mean = sum(values) / len(values)
    centered = [value - mean for value in values]
    magnitude = sum(value * value for value in centered) ** 0.5
    return centered, magnitude


def stripe_profile_correlation(original, recreation, mask, orientation):
    pixels_a = original.convert("L").load()
    pixels_b = recreation.convert("L").load()
    mask_pixels = mask.load()
    if orientation == "horizontal":
        sequences_a, sequences_b = [], []
        for y in range(SIZE):
            values_a = [pixels_a[x, y] for x in range(SIZE) if mask_pixels[x, y]]
            values_b = [pixels_b[x, y] for x in range(SIZE) if mask_pixels[x, y]]
            if values_a:
                sequences_a.append(sum(values_a) / len(values_a))
                sequences_b.append(sum(values_b) / len(values_b))
    else:
        sequences_a, sequences_b = [], []
        for x in range(SIZE):
            values_a = [pixels_a[x, y] for y in range(SIZE) if mask_pixels[x, y]]
            values_b = [pixels_b[x, y] for y in range(SIZE) if mask_pixels[x, y]]
            if values_a:
                sequences_a.append(sum(values_a) / len(values_a))
                sequences_b.append(sum(values_b) / len(values_b))
    if len(sequences_a) < 3:
        return 0.0
    a, magnitude_a = normalize(sequences_a)
    b, magnitude_b = normalize(sequences_b)
    if magnitude_a == 0 or magnitude_b == 0:
        return 0.0
    return sum(x * y for x, y in zip(a, b)) / (magnitude_a * magnitude_b)


def stripe_metrics(entry, original, recreation, original_mask, recreation_mask):
    orientation = entry["name"].rsplit("-", 1)[1]
    overlap = ImageChops.darker(original_mask, recreation_mask)
    interior = overlap.filter(ImageFilter.MinFilter(15))
    if interior.getbbox() is None:
        interior = overlap
    if interior.getbbox() is None:
        return None
    difference = ImageChops.difference(original, recreation)
    interior_delta = sum(ImageStat.Stat(difference, mask=interior).mean) / 3.0 / 255.0 * 100.0
    correlation = stripe_profile_correlation(original, recreation, interior, orientation)
    return {
        "axis": orientation,
        "interiorVisualDelta": round(interior_delta, 2),
        "profileCorrelation": round(correlation, 3),
    }


def main():
    entries = json.loads((ROOT / "manifest.json").read_text())
    blends = ROOT / "blends"
    blends.mkdir(exist_ok=True)
    metrics = []
    for entry in entries:
        if not entry["recreation"]:
            continue
        original = fitted_image(ROOT / entry["original"])
        recreation = fitted_image(ROOT / entry["recreation"])
        # Per-channel absolute difference, with identical pixels black.
        ImageChops.difference(original, recreation).save(blends / (entry["name"] + ".png"))
        original_canvas = silhouette_canvas(ROOT / entry["original"])
        recreation_canvas = silhouette_canvas(ROOT / entry["recreation"])
        original_mask = silhouette_mask(original_canvas)
        recreation_mask = silhouette_mask(recreation_canvas)
        record = {
            "name": entry["name"],
            "visualDelta": round(visual_delta(original, recreation), 2),
            "silhouetteMismatch": round(silhouette_mismatch(original_mask, recreation_mask), 2),
        }
        if entry["name"].rsplit("-", 1)[1] in ("horizontal", "vertical") and not entry["name"].startswith("booster-"):
            stripe = stripe_metrics(
                entry,
                original_canvas.convert("RGB"),
                recreation_canvas.convert("RGB"),
                original_mask,
                recreation_mask,
            )
            if stripe:
                record["stripe"] = stripe
        metrics.append(record)

    (ROOT / "metrics.json").write_text(json.dumps({
        "method": {
            "size": SIZE,
            "margin": MARGIN,
            "background": "#302D38",
            "visualDelta": "mean absolute RGB difference (0-100) between independently fitted review canvases",
            "silhouetteMismatch": "100 * (1 - IoU) of alpha > 0.35 masks cropped and aspect-fitted to 254px",
            "stripe": {
                "interiorVisualDelta": "visual delta inside the eroded overlapping silhouette",
                "profileCorrelation": "Pearson correlation of the mean luminance profile along the stripe-normal axis inside the eroded intersection",
            },
        },
        "pairs": metrics,
    }, indent=2) + "\n")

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
        label = 230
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
                    draw.text((x + 12, y + 60), "Reference only" if column == 0 else "Unavailable", font=font, fill="#aaa2b5")
        sheet.save(sheets / (group + ".png"))


if __name__ == "__main__":
    main()
