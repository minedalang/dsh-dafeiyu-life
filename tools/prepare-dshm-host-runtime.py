"""Stage offline, target-specific Bili/MCP wheel dependencies for the DSHM host builder.

This is not a device installer and does not sign files or modify an installed
Python. Only run with a trusted, release-pinned wheelhouse built for the actual
DSHM SDK / CPython ABI. The host packager must sign and package all native code.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def manifest(root):
    files = []
    for p in sorted(root.rglob("*")):
        if p.is_symlink():
            raise ValueError("unexpected symlink in staged wheel: " + p.name)
        if not p.is_file():
            continue
        with p.open("rb") as f:
            header = f.read(20)
        native = header.startswith(b"\x7fELF")
        if native and (len(header) != 20 or header[4:6] != b"\x02\x01" or
                       int.from_bytes(header[18:20], "little") != 183):
            raise ValueError("not ELF64 little-endian AArch64: " + p.name)
        if not native and (".so" in p.suffixes or p.suffix.lower() in {".dll", ".pyd", ".dylib", ".exe"}):
            raise ValueError("unsupported native file: " + p.name)
        with p.open("rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        files.append({"path": p.relative_to(root).as_posix(), "sha256": digest, "native": native})
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheelhouse", type=Path, required=True)
    parser.add_argument("--dest", type=Path, required=True, help="new staging directory; not an installed runtime")
    parser.add_argument("--platform", required=True, help="actual OHOS AArch64 wheel platform tag from the host toolchain")
    parser.add_argument("--requirements", type=Path, default=Path(__file__).resolve().parents[1] / "vendor/bilibili-mcp/requirements-dshm.txt")
    parser.add_argument("--with-embedding", action="store_true",
                        help="also stage the optional host llama.cpp Python binding and its dependencies")
    args = parser.parse_args()
    if not re.fullmatch(r"(?:ohos|harmonyos)_[A-Za-z0-9_]*arm64(?:_v8a)?|(?:ohos|harmonyos)_[A-Za-z0-9_]*aarch64", args.platform):
        parser.error("provide an OHOS ARM64 platform tag verified on the target toolchain, not a desktop Linux tag")
    if not args.wheelhouse.is_dir() or not args.requirements.is_file() or not args.dest.parent.is_dir() or args.dest.exists() or args.dest.is_symlink():
        parser.error("wheelhouse/requirements must exist; destination parent must exist and destination must be new")
    stage = Path(tempfile.mkdtemp(prefix=".dshm-wheels-", dir=args.dest.parent))
    try:
        # --isolated ignores local pip configuration. No source builds, network
        # index or bytecode compilation. The builder owns wheel provenance.
        subprocess.run([sys.executable, "-m", "pip", "--isolated", "install",
                        "--no-index", "--no-cache-dir", "--disable-pip-version-check",
                        "--find-links", str(args.wheelhouse.resolve()), "--only-binary=:all:",
                        "--platform", args.platform, "--python-version", "3.12",
                        "--implementation", "cp", "--abi", "cp312", "--no-compile",
                        "--target", str(stage), "-r", str(args.requirements.resolve()),
                        *(["llama-cpp-python==0.3.38"] if args.with_embedding else [])],
                       check=True)
        rows = manifest(stage)
        if args.with_embedding and not ((stage / "llama_cpp" / "__init__.py").is_file() and
                                        any(row["native"] and row["path"] == "llama_cpp/lib/libllama.so"
                                            for row in rows)):
            raise ValueError("missing bundled ARM64 llama_cpp binding or libllama")
        (stage / "DSHM-WHEEL-MANIFEST.json").write_text(
            json.dumps({"platform": args.platform, "abi": "cp312", "files": rows}, indent=2) + "\n",
            encoding="utf-8")
        if args.dest.exists() or args.dest.is_symlink():
            raise ValueError("destination appeared during staging")
        stage.rename(args.dest)
        print(f"Staged {len(rows)} files, {sum(r['native'] for r in rows)} ELF files. "
              "NOT signed or device-verified; integrate into the host signing pipeline.")
    finally:
        if stage.exists():
            shutil.rmtree(stage)


if __name__ == "__main__":
    main()
