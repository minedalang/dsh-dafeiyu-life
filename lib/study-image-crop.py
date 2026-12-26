"""Crop only verified in-memory workbench JPEGs. No path or network input."""
import io
import json
import sys
from PIL import Image

LIMIT = 600000
Image.MAX_IMAGE_PIXELS = 8_000_000


def crop(raw, loc):
    if len(raw) > LIMIT or not raw.startswith(b"\xff\xd8") or not raw.endswith(b"\xff\xd9"):
        raise ValueError("invalid JPEG")
    box = loc["box"]
    if not isinstance(box, list) or len(box) != 4 or not all(type(v) is int and 0 <= v <= 1000 for v in box):
        raise ValueError("invalid region")
    x1, y1, x2, y2 = box
    if x1 >= x2 or y1 >= y2:
        raise ValueError("empty region")
    cols, rows = loc.get("grid", [1, 1])
    cell = loc.get("cell", 1)
    if not all(type(v) is int and 1 <= v <= 4 for v in (cols, rows)) or type(cell) is not int or not 1 <= cell <= cols * rows:
        raise ValueError("invalid cell")
    with Image.open(io.BytesIO(raw), formats=["JPEG"]) as image:
        if image.width * image.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("oversized JPEG")
        # Use exact grid edges as in the preview and round outward to retain
        # the intended boundary. The grid is provided by the verified ledger.
        i = cell - 1
        w, h = image.width / cols, image.height / rows
        from math import floor, ceil
        part = image.crop((floor(w * (i % cols + x1 / 1000)), floor(h * (i // cols + y1 / 1000)),
                           ceil(w * (i % cols + x2 / 1000)), ceil(h * (i // cols + y2 / 1000)))).convert("RGB")
        part.thumbnail((1024, 1024))
        out = io.BytesIO()
        part.save(out, format="JPEG", quality=90)
        result = out.getvalue()
        if len(result) > LIMIT:
            raise ValueError("oversized crop")
        return result


if __name__ == "__main__":
    try:
        sys.stdout.buffer.write(crop(sys.stdin.buffer.read(LIMIT + 1), json.loads(sys.argv[1])))
    except Exception:
        sys.exit(1)
