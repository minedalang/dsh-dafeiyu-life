"""Exercise the offline host builder with metadata and ELF headers only."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile


class EmbeddingStage(unittest.TestCase):
    def run_stage(self, filename, machine=183, enabled=True):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        req = root / "empty.txt"
        req.write_text("", encoding="utf-8")
        dest = root / "stage"
        tag = "cp312-cp312-ohos_aarch64"
        stem = "llama_cpp_python-0.3.38"
        info = stem + ".dist-info/"
        with ZipFile(root / (stem + "-" + tag + ".whl"), "w") as whl:
            whl.writestr(info + "METADATA", "Metadata-Version: 2.1\nName: llama-cpp-python\nVersion: 0.3.38\n")
            whl.writestr(info + "WHEEL", f"Wheel-Version: 1.0\nRoot-Is-Purelib: false\nTag: {tag}\n")
            whl.writestr(info + "RECORD", "")
            whl.writestr("llama_cpp/__init__.py", "")
            whl.writestr("llama_cpp/lib/" + filename,
                         b"\x7fELF\x02\x01" + bytes(12) + machine.to_bytes(2, "little"))
        script = Path(__file__).resolve().parents[1] / "tools/prepare-dshm-host-runtime.py"
        result = subprocess.run([sys.executable, str(script), "--wheelhouse", str(root),
                                 "--dest", str(dest), "--platform", "ohos_aarch64",
                                 "--requirements", str(req), *(["--with-embedding"] if enabled else [])],
                                capture_output=True, text=True, timeout=30)
        self.assertFalse(list(root.glob(".dshm-wheels-*")))
        return dest, result

    def test_explicit_only(self):
        for enabled in (False, True):
            dest, result = self.run_stage("libllama.so", enabled=enabled)
            self.assertEqual(result.returncode, 0, result.stderr)
            manifest = json.loads((dest / "DSHM-WHEEL-MANIFEST.json").read_text(encoding="utf-8"))
            native = [x["path"] for x in manifest["files"] if x["native"]]
            self.assertEqual(native, ["llama_cpp/lib/libllama.so"] if enabled else [])

    def test_wrong_abi_or_missing_loadable_name_never_published(self):
        for name, machine, error in (("libllama.so", 62, "AArch64"),
                                     ("libllama.so.backup", 183, "missing bundled")):
            dest, result = self.run_stage(name, machine)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(error, result.stderr)
            self.assertFalse(dest.exists())
