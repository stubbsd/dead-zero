#!/usr/bin/env python3
"""Download the playable art, then Git LFS stores it in the repo."""
import subprocess
import sys
from pathlib import Path

FILES = {
    Path("assets/street.jpg"): (
        "https://tmpfiles.org/dl/1796076461.8ad2f5189681d2cc/wQAj1qUCcr1U/street.jpg",
        191007,
    ),
    Path("assets/shambler.png"): (
        "https://tmpfiles.org/dl/1796076462.216171dfcef962c5/wRAD1oUrco99/shambler.png",
        349439,
    ),
    Path("assets/runner.png"): (
        "https://tmpfiles.org/dl/1796076462.d10fba74ce402bb2/wIAB1tU2cTiA/runner.png",
        543847,
    ),
    Path("assets/brute.png"): (
        "https://tmpfiles.org/dl/1796076462.da9cc63d4a4762a1/wfAv1qUOcTFc/brute.png",
        348332,
    ),
    Path("assets/blood.png"): (
        "https://tmpfiles.org/dl/1796076463.74822978d8872134/w5AT1eUvcnCh/blood.png",
        383801,
    ),
    Path("icons/icon-192.png"): (
        "https://tmpfiles.org/dl/1796076463.20e7b4a1ff884096/w0AO13U6c227/icon-192.png",
        1800,
    ),
    Path("icons/icon-512.png"): (
        "https://tmpfiles.org/dl/1796076464.4d67a98701e2e58e/wjAq1SU5cKsD/icon-512.png",
        5000,
    ),
    Path("icons/icon-maskable-512.png"): (
        "https://tmpfiles.org/dl/1796076464.61431ae0cacfd009/wJAK1CUFclqh/icon-maskable-512.png",
        4693,
    ),
    Path("icons/apple-touch-icon.png"): (
        "https://tmpfiles.org/dl/1796076464.7f7d0859c5e13fd0/wmAA1nU1cxxS/apple-touch-icon.png",
        1643,
    ),
}

ATTRS = (
    "assets/*.png filter=lfs diff=lfs merge=lfs -text\n"
    "assets/*.jpg filter=lfs diff=lfs merge=lfs -text\n"
    "assets/*.jpeg filter=lfs diff=lfs merge=lfs -text\n"
)


def ok(path: Path, size: int) -> bool:
    if not path.exists() or path.stat().st_size != size:
        return False
    head = path.read_bytes()[:8]
    if path.suffix == ".png":
        return head.startswith(b"\x89PNG")
    if path.suffix == ".jpg":
        return head.startswith(b"\xff\xd8")
    return True


def present(path: Path) -> bool:
    """True when the checkout already has the real image (LFS materialised), whatever its size."""
    if not path.exists():
        return False
    head = path.read_bytes()[:8]
    return head.startswith(b"\x89PNG") or head.startswith(b"\xff\xd8")


def main() -> None:
    Path(".gitattributes").write_text(ATTRS)
    if all(present(path) for path in FILES):
        print("art already present")
        return
    for path, (url, size) in FILES.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        subprocess.check_call(["curl", "-fsSL", "--retry", "3", "-m", "90", "-o", str(path), url])
        actual = path.stat().st_size
        print(f"wrote {path} {actual}")
        if not ok(path, size):
            sys.exit(f"{path} is {actual} bytes, expected {size}")


if __name__ == "__main__":
    main()
