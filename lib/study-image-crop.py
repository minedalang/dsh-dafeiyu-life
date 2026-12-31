"""Crop verified in-memory skills JPEGs or normalize a static public reaction. No path or network input."""
import io
import json
import sys
from PIL import Image, ImageFont, ImageDraw, ImageEnhance, ImageOps, ImageChops

LIMIT = 600000
Image.MAX_IMAGE_PIXELS = 8_000_000


def letter(image, text):
    # A fixed local font, never a path from the caller. Keep lettering outside
    # the picture so a short caption cannot obscure the face being practiced.
    if not isinstance(text, str) or not text.isprintable() or not 1 <= len(text.strip()) <= len(text) <= 24:
        raise ValueError("invalid caption")
    fonts = {
        "win32": ("msyhbd.ttc", "msyh.ttc", "simhei.ttf"),
        "darwin": ("/System/Library/Fonts/PingFang.ttc",),
    }.get(sys.platform, ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
                        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
                        "/system/fonts/NotoSansCJK-Regular.ttc"))
    if text.isascii():
        fonts += ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",)
    w = max(320, image.width)
    font = None
    for name in fonts:
        try:
            font = ImageFont.truetype(name, min(64, w // 10))
            break
        except OSError:
            continue
    if font is None:
        raise ValueError("no local caption font")
    while font.getlength(text) > w - 28 and font.size > 12:
        font = font.font_variant(size=font.size - 1)
    left, top, right, bottom = font.getbbox(text)
    if right - left > w - 16:
        raise ValueError("caption overflow")
    h = max(1, round(image.height * min(w / image.width, 1024 / image.height)))
    line_height = bottom - top + 24
    canvas = Image.new("RGB", (w, h + line_height), "white")
    width = max(1, min(w, round(image.width * h / image.height)))
    canvas.paste(image.resize((width, h)), ((w - width) // 2, 0))
    ImageDraw.Draw(canvas).text(((w - right - left) // 2, h + 12 - top), text, fill="#182532", font=font)
    return canvas


def pixels(image, step):
    """Run a bounded straight-line program on 8-bit planes, with no eval."""
    code, rgb = step["code"], step["rgb"]
    if type(code) is not list or not 1 <= len(code) <= 16 or type(rgb) is not list or len(rgb) != 3:
        raise ValueError("invalid pixel program")
    planes = dict(zip("rgb", image.split()))

    def plane(arg):
        if type(arg) is int and 0 <= arg <= 255:
            return Image.new("L", image.size, arg)
        if type(arg) is not str or arg not in planes and arg not in ("x", "y"):
            raise ValueError("invalid register")
        if arg not in planes:
            n = image.width if arg == "x" else image.height
            axis = Image.new("L", (n, 1) if arg == "x" else (1, n))
            axis.putdata([i * 255 // max(1, n - 1) for i in range(n)])
            planes[arg] = axis.resize(image.size, Image.Resampling.NEAREST)
        return planes[arg]

    mask = [0] + [255] * 255
    ops = {"add": ImageChops.add, "sub": ImageChops.subtract, "mul": ImageChops.multiply,
           "diff": ImageChops.difference, "min": ImageChops.darker, "max": ImageChops.lighter,
           "gt": lambda a, b: ImageChops.subtract(a, b).point(mask),
           "if": lambda a, b, c: Image.composite(b, c, a.point(mask))}
    for index, line in enumerate(code, 1):
        if (type(line) is not list or not line or type(line[0]) is not str or line[0] not in ops
                or len(line) != (4 if line[0] == "if" else 3)):
            raise ValueError("invalid instruction")
        planes["v" + str(index)] = ops[line[0]](*(plane(x) for x in line[1:]))
    return Image.merge("RGB", tuple(plane(x) for x in rgb))


def apply_effects(image, steps):
    # Input already fits 1024 square. Bound each intermediate too, even for
    # repeated borders. No Python source or external input.
    if type(steps) is not list or not 1 <= len(steps) <= 8:
        raise ValueError("invalid steps")
    transforms = {"mirror": ImageOps.mirror, "flip": ImageOps.flip,
                  "left": lambda im: im.transpose(Image.Transpose.ROTATE_90),
                  "right": lambda im: im.transpose(Image.Transpose.ROTATE_270),
                  "gray": lambda im: ImageOps.grayscale(im).convert("RGB"), "invert": ImageOps.invert}
    adjustments = {"brightness": ImageEnhance.Brightness, "contrast": ImageEnhance.Contrast,
                   "color": ImageEnhance.Color}
    remaining = 16
    for step in steps:
        if type(step) is str and step in transforms:
            image = transforms[step](image)
        elif type(step) is dict and set(step) == {"op", "code", "rgb"} and step["op"] == "pixels":
            if type(step["code"]) is not list or len(step["code"]) > remaining:
                raise ValueError("pixel instruction budget")
            remaining -= len(step["code"])
            image = pixels(image, step)
        elif type(step) is dict and set(step) == {"op", "percent"} and step["op"] in adjustments:
            percent = step["percent"]
            if type(percent) is not int or not 0 <= percent <= 200:
                raise ValueError("invalid percent")
            image = adjustments[step["op"]](image).enhance(percent / 100)
        elif type(step) is dict and set(step) == {"op", "width", "rgb"} and step["op"] == "border":
            width, rgb = step["width"], step["rgb"]
            if (type(width) is not int or not 1 <= width <= 64 or type(rgb) is not list or
                    len(rgb) != 3 or any(type(n) is not int or not 0 <= n <= 255 for n in rgb)):
                raise ValueError("invalid border")
            image = ImageOps.expand(image, border=width, fill=tuple(rgb))
            image.thumbnail((1024, 1024))
        else:
            raise ValueError("unknown effect")
    return image


def crop(raw, loc):
    public = loc.get('publicMime')
    fmt = {'image/jpeg':'JPEG', 'image/png':'PNG', 'image/webp':'WEBP'}[public] if public else 'JPEG'
    if public:
        if len(raw) > 3000000 or set(loc) != {'box','publicMime'} or loc['box'] != [0,0,1000,1000]:
            raise ValueError("invalid public input")
    elif len(raw) > LIMIT or not raw.startswith(b"\xff\xd8") or not raw.endswith(b"\xff\xd9"):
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
    with Image.open(io.BytesIO(raw), formats=[fmt]) as image:
        if public and (getattr(image, "n_frames", 1) != 1 or min(image.size) < 32):
            raise ValueError("static sticker required")
        if image.width * image.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("oversized JPEG")
        # Use exact grid edges as in the preview and round outward to retain
        # the intended boundary. The grid is provided by the verified ledger.
        i = cell - 1
        w, h = image.width / cols, image.height / rows
        from math import floor, ceil
        if public:
            layer = image.convert("RGBA")
            part = Image.new("RGB", layer.size, "white")
            part.paste(layer, mask=layer.getchannel("A"))
        else:
            part = image.crop((floor(w * (i % cols + x1 / 1000)), floor(h * (i // cols + y1 / 1000)),
                           ceil(w * (i % cols + x2 / 1000)), ceil(h * (i // cols + y2 / 1000)))).convert("RGB")
        part.thumbnail((1024, 1024))
        if "effects" in loc:
            part = apply_effects(part, loc["effects"])
        if "caption" in loc:
            part = letter(part, loc["caption"])
        out = io.BytesIO()
        part.save(out, format="JPEG", quality=90)
        result = out.getvalue()
        if len(result) > LIMIT:
            raise ValueError("oversized crop")
        return result


def verify_scratch():
    # Test the actual interpreter, not just the host. Never fall through to
    # tempfile's search path or write any image data to the probe file.
    import os
    from pathlib import Path
    root = Path.cwd()
    if not all(os.path.samefile(root, os.environ[k]) for k in ("TMP", "TEMP", "TMPDIR")):
        raise OSError("unexpected scratch")
    probe = root / "access.tmp"
    renamed = root / "access.done"
    with probe.open("xb") as f:
        f.write(b"ok")
        f.flush()
        os.fsync(f.fileno())
    probe.rename(renamed)
    if renamed.read_bytes() != b"ok":
        raise OSError("readback")
    renamed.unlink()


if __name__ == "__main__":
    try:
        if sys.argv[2:] == ["--scratch"]:
            try:
                verify_scratch()
            except OSError:
                sys.exit(3)
        sys.stdout.buffer.write(crop(sys.stdin.buffer.read(3000001), json.loads(sys.argv[1])))
    except Exception:
        sys.exit(1)
