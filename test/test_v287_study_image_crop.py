"""Real Pillow crops using generated geometry only; no network or inference."""
import io
import os
import tempfile
import json
import runpy
import subprocess
import sys
import unittest
from pathlib import Path
from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "lib" / "study-image-crop.py"
crop = runpy.run_path(str(SCRIPT))["crop"]


def board():
    image = Image.new("RGB", (200, 100), (220, 10, 10))
    image.paste((10, 10, 220), (100, 0, 200, 100))
    data = io.BytesIO()
    image.save(data, "JPEG", quality=96)
    return data.getvalue()


class RegionTest(unittest.TestCase):
    def test_process_rejects_misrouted_temp_and_exclusive_write_failure(self):
        with tempfile.TemporaryDirectory() as root:
            env = dict(os.environ, TMP=root, TEMP=root, TMPDIR=root)
            def run(**override):
                return subprocess.run([sys.executable, "-I", "-B", str(SCRIPT),
                    json.dumps({"box": [0, 0, 1000, 1000]}), "--scratch"],
                    cwd=root, env={**env, **override}, input=board(), capture_output=True, timeout=8)
            self.assertEqual(run(TEMP=str(Path(root).parent)).returncode, 3)
            marker = Path(root) / "access.tmp"
            marker.write_bytes(b"existing")
            denied = run()
            self.assertEqual((denied.returncode, denied.stdout, denied.stderr), (3, b"", b""))
            self.assertEqual(marker.read_bytes(), b"existing")
            marker.unlink()
            self.assertEqual(run().returncode, 0)
            self.assertEqual(list(Path(root).iterdir()), [])


    def test_crop_real_jpeg_cell_and_region(self):
        jpg = board()
        selection = dict(grid=[2, 1], cell=2, box=[100, 200, 900, 800])
        data = crop(jpg, selection)
        with Image.open(io.BytesIO(data)) as result:
            self.assertEqual(result.size, (80, 60))
            r, g, b = result.getpixel((40, 30))
            self.assertGreater(b, 190)
            self.assertLess(r, 40)
        self.assertEqual(jpg, board())

    def test_program_order_geometry_and_colour(self):
        box = dict(box=[0, 0, 1000, 1000])
        steps = ["mirror", "right", {"op": "border", "width": 12, "rgb": [20, 215, 20]}]
        raw = crop(board(), dict(box, effects=steps))
        with Image.open(io.BytesIO(raw)) as image:
            self.assertEqual(image.size, (124, 224))
            self.assertGreater(image.getpixel((6, 70))[1], 170)
            self.assertGreater(image.getpixel((60, 60))[2], 180)
            self.assertGreater(image.getpixel((60, 168))[0], 180)
        for name in ("contrast", "brightness", "color"):
            mixed = ["left", "flip", "invert", {"op": name, "percent": 80}, "gray"]
            with Image.open(io.BytesIO(crop(board(), dict(box, effects=mixed)))) as image:
                self.assertEqual(len(set(image.getpixel((20, 20)))), 1)
        self.assertEqual(raw, crop(board(), dict(box, effects=steps)))

    def test_program_rejects_malformed_or_public_inputs(self):
        box = dict(box=[0, 0, 1000, 1000])
        for bad in ([], ["gray"] * 9, ["exec"], [{"op": "border", "width": 1, "rgb": [1, 2, 256]}],
                    [{"op": "brightness", "percent": True}], [{"op": "contrast", "percent": 120, "path": "/"}]):
            with self.assertRaises(ValueError):
                crop(board(), dict(box, effects=bad))
        with self.assertRaises(ValueError):
            crop(board(), dict(box, publicMime="image/jpeg", effects=["gray"]))

    def test_fixed_helper_subprocess_and_failure(self):
        result = subprocess.run([sys.executable, "-I", "-B", str(SCRIPT), json.dumps(dict(box=[0, 0, 500, 1000]))],
                                input=board(), capture_output=True, timeout=6)
        self.assertEqual(result.returncode, 0)
        with Image.open(io.BytesIO(result.stdout)) as image:
            self.assertEqual(image.size, (100, 100))
            self.assertGreater(image.getpixel((10, 10))[0], 190)
        failure = subprocess.run([sys.executable, "-I", "-B", str(SCRIPT), json.dumps(dict(box=[0, 0, 1000, 1000]))],
                                 input=b"not a JPEG", capture_output=True, timeout=6)
        self.assertNotEqual(failure.returncode, 0)
        self.assertEqual(failure.stdout, b"")

    def test_caption_is_below_the_selected_cell(self):
        data = crop(board(), dict(grid=[2, 1], cell=2, box=[0, 0, 1000, 1000], caption="Oh!"))
        with Image.open(io.BytesIO(data)) as result:
            self.assertGreater(result.height, result.width)
            self.assertGreater(result.getpixel((80, 80))[2], 180)
            below = result.crop((0, result.width, result.width, result.height)).convert("L")
            self.assertLess(below.getextrema()[0], 80)
        for text in ["bad\ntext", "a"*25, None]:
            with self.assertRaises(ValueError):
                crop(board(), dict(box=[0, 0, 1000, 1000], caption=text))

    def test_pixel_registers_masks_coordinates_and_determinism(self):
        code = [["gt", "x", 127], ["if", "v1", "b", "r"], ["diff", "g", "b"],
                ["mul", "x", 100], ["max", "v3", "v4"], ["min", "y", 180]]
        step = dict(op="pixels", code=code, rgb=["v2", "v5", "v6"])
        apply = runpy.run_path(str(SCRIPT))["apply_effects"]
        image = Image.new("RGB", (3, 2), (200, 10, 30))
        result = apply(image, [step])
        self.assertEqual(result.getpixel((0, 0)), (200, 20, 0))
        self.assertEqual(result.getpixel((1, 1)), (200, 49, 180))
        self.assertEqual(result.getpixel((2, 1)), (30, 100, 180))
        self.assertEqual(image.getpixel((0, 0)), (200, 10, 30))
        opts = dict(box=[0, 0, 1000, 1000], effects=[step])
        self.assertEqual(crop(board(), opts), crop(board(), opts))
        self.assertNotEqual(crop(board(), opts), crop(board(), dict(box=opts["box"])))

    def test_pixels_reject_invalid_operands_unknown_code_and_combined_overrun(self):
        opts = dict(box=[0, 0, 1000, 1000])
        good = dict(op="pixels", code=[["add", "x", 1]], rgb=["v1", "y", 0])
        for bad in (dict(good, rgb=[1, 2, "v2"]), dict(good, code=[]), dict(good, code=[["sub", True, 2]]),
                    dict(good, code=[["gt", "v1", 5]]), dict(good, code=[["read", "x", "y"]]),
                    dict(good, code=[["if", "g", 2, -1]]), dict(good, path="/"), dict(good, rgb=[1, 2, 256])):
            with self.assertRaises(ValueError):
                crop(board(), dict(opts, effects=[bad]))
        full = dict(good, code=good["code"] * 16)
        self.assertTrue(crop(board(), dict(opts, effects=[full])))
        with self.assertRaises(ValueError):
            crop(board(), dict(opts, effects=[full, good]))

    def test_invalid_box_and_grid(self):
        for loc in (dict(box=[0, 0, 1001, 1000]), dict(box=[1, 0, 1, 1000]), dict(box=[0, 0, True, 1000]),
                    dict(grid=[2, 1], cell=3, box=[0, 0, 1000, 1000]), dict(grid=[5, 1], cell=1, box=[0, 0, 1000, 1000])):
            with self.subTest(loc=loc), self.assertRaises(ValueError):
                crop(board(), loc)


if __name__ == "__main__":
    unittest.main()
