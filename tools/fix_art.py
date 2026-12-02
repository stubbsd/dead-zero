#!/usr/bin/env python3
"""Recolour blood.png and de-fringe magenta chroma-key edges on zombie art.

Run from the repo root:  python3 tools/fix_art.py
Then rebuild walk sheets: python3 tools/rig_walk.py
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import convolve, binary_erosion

ROOT = Path("assets")

# Dark arterial red stops, dusk-grade (near-black to muted brick, no magenta).
BLOOD_STOPS = np.array(
    [
        [0.00, 14, 3, 3],
        [0.18, 36, 7, 6],
        [0.40, 74, 12, 10],
        [0.62, 110, 20, 16],
        [0.82, 142, 30, 22],
        [1.00, 168, 44, 32],
    ],
    dtype=np.float32,
)


def recolour_blood(img: Image.Image) -> Image.Image:
    a = np.asarray(img.convert("RGBA")).astype(np.float32)
    rgb, alpha = a[..., :3], a[..., 3]
    # Intensity from the existing splat (R-heavy, so R is the shape).
    # Compress highlights so nothing stays neon.
    t = np.clip(rgb[..., 0] / 255.0, 0, 1)
    t = np.power(t, 1.12)
    stops, cols = BLOOD_STOPS[:, 0], BLOOD_STOPS[:, 1:4]
    # Vectorised piecewise lerp along the gradient.
    idx = np.searchsorted(stops, t, side="right") - 1
    idx = np.clip(idx, 0, len(stops) - 2)
    t0, t1 = stops[idx], stops[idx + 1]
    u = np.clip((t - t0) / np.maximum(t1 - t0, 1e-6), 0, 1)[..., None]
    out = cols[idx] * (1 - u) + cols[idx + 1] * u
    # Keep a hint of the original grain (tiny G channel variation) as brown noise.
    grain = (rgb[..., 1] - 4.0) / 180.0
    out[..., 1] = np.clip(out[..., 1] + grain * 8, 0, 255)
    out[..., 2] = np.clip(out[..., 2] + grain * 2, 0, 255)
    rgba = np.concatenate([out, alpha[..., None]], -1)
    return Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")


def is_magenta(rgb: np.ndarray, alpha: np.ndarray, a_lo=8) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (alpha >= a_lo) & (r - g > 18) & (b - g > 16) & (r + b > 2 * g + 20)


def defringe(img: Image.Image, passes: int = 20) -> Image.Image:
    """Replace chroma-key magenta (and thin matte fringes) with colours bled
    from nearby solid, non-magenta pixels. Alpha is left unchanged except for
    isolated one-pixel magenta specks with no opaque neighbour."""
    a = np.asarray(img.convert("RGBA")).astype(np.float32)
    rgb, alpha = a[..., :3].copy(), a[..., 3].copy()
    magenta = is_magenta(rgb, alpha)
    # Solid interior we can trust as a colour source.
    solid = (alpha >= 230) & ~magenta
    # Also accept mid-alpha non-magenta as a source once we have some solid.
    fringe = (magenta & (alpha > 0)) | ((alpha > 8) & (alpha < 230) & magenta)
    if not fringe.any() and not magenta.any():
        return img

    kernel = np.ones((3, 3), np.float32)
    kernel[1, 1] = 0  # neighbours only
    known = solid.copy()
    color = rgb.copy()
    weight = known.astype(np.float32)
    acc = color * weight[..., None]
    for _ in range(passes):
        sw = convolve(weight, kernel, mode="constant")
        sc = np.stack([convolve(acc[..., c], kernel, mode="constant") for c in range(3)], -1)
        fill = (sw > 0) & (alpha > 0) & ~known
        if not fill.any():
            break
        color = np.where(fill[..., None], sc / np.maximum(sw, 1e-6)[..., None], color)
        known = known | fill
        weight = known.astype(np.float32)
        acc = color * weight[..., None]

    # Any remaining magenta (no reachable solid neighbour) gets a dark desat
    # of itself so it cannot read as a key colour, then we drop tiny specks.
    still = is_magenta(color, alpha)
    if still.any():
        grey = color[still].mean(-1, keepdims=True) * 0.45
        dark = np.concatenate([grey * 1.05, grey * 0.55, grey * 0.5], -1)
        color[still] = dark
        # Isolated fully-magenta wisps: fade them out so they don't halo.
        erode = binary_erosion(alpha > 40, iterations=1)
        isolated = still & ~erode & (alpha < 200)
        alpha[isolated] = alpha[isolated] * 0.15

    out = np.concatenate([np.clip(color, 0, 255), alpha[..., None]], -1)
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def magenta_count(path: Path) -> int:
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.int16)
    return int(is_magenta(a[..., :3], a[..., 3]).sum())


def main() -> None:
    blood = ROOT / "blood.png"
    Image.open(blood).convert("RGBA")
    recolour_blood(Image.open(blood)).save(blood, optimize=True)
    print(f"recoloured {blood}  magenta-ish now {magenta_count(blood)}")

    for name in ("shambler.png", "runner.png", "brute.png"):
        path = ROOT / name
        before = magenta_count(path)
        defringe(Image.open(path)).save(path, optimize=True)
        print(f"defringed {path}  magenta {before} -> {magenta_count(path)}")


if __name__ == "__main__":
    main()
