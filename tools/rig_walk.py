#!/usr/bin/env python3
"""Bake frontal walk-cycle sheets and hit-zone maps from the painted zombie art.

Each source figure is skinned with soft part masks (head, torso, arms, thighs,
shins) and posed per frame: legs stride (swing leg lifts, stance leg plants),
arms swing against the legs, the body bobs, sways over the stance foot and
leans. Output per kind:

  assets/<kind>-walk.png   8 frames, 4x2 grid of 384px cells, feet at 0.9
  assets/<kind>-zones.png  same grid at 96px cells, R = zone id
                           (0 none, 1 head, 2 torso, 3 arm, 4 leg), A = 255

Run from the repo root:  python3 tools/rig_walk.py
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

from fix_art import defringe

CELL = 384
ZCELL = 96
FRAMES = 8
COLS = 4
FEET_V = 0.9          # feet line as a fraction of the cell, matches game.js draw
FIG_H = 0.84          # figure height as a fraction of the cell

# Source art: the painted thin sprinting figure lives in brute.png and the
# bloated one in runner.png, so the runner gait is baked from brute.png and the
# brute gait from runner.png.
KINDS = {
    "shambler": dict(src="shambler.png", frame=0,
                     neck=0.155, head_w=0.075, shoulder=0.18, arm_in=0.125, hand=0.56, hip=0.50, knee=0.73,
                     lift=(0.08, 0.025), stance=0.012, knee_out=0.012, drag=0.02,
                     bob=0.016, sway=0.022, lean=0.045, arm_dy=0.025, arm_dx=0.012,
                     head_lag=0.012, fwd=0.0, limp=True),
    "runner": dict(src="brute.png", frame=2,
                   neck=0.165, head_w=0.08, shoulder=0.2, arm_in=0.15, hand=0.58, hip=0.50, knee=0.72,
                   lift=(0.105, 0.105), stance=0.02, knee_out=0.01, drag=0.0,
                   bob=0.03, sway=0.014, lean=0.03, arm_dy=0.085, arm_dx=0.025,
                   head_lag=0.008, fwd=0.02, limp=False),
    "brute": dict(src="runner.png", frame=0,
                  neck=0.17, head_w=0.09, shoulder=0.21, arm_in=0.215, hand=0.63, hip=0.60, knee=0.79,
                  lift=(0.05, 0.05), stance=0.018, knee_out=0.02, drag=0.0,
                  bob=0.032, sway=0.05, lean=0.065, arm_dy=0.03, arm_dx=0.03,
                  head_lag=0.016, fwd=0.0, limp=False),
}


def sig(t, w):
    return 1.0 / (1.0 + np.exp(-np.clip(t / w, -60, 60)))


def load_figure(name, frame):
    sheet = Image.open(Path("assets") / name).convert("RGBA")
    fw, fh = sheet.width // 2, sheet.height // 2
    col, row = frame % 2, frame // 2
    cell = np.asarray(sheet.crop((col * fw, row * fh, col * fw + fw, row * fh + fh))).astype(np.float32) / 255
    # Magenta chroma-key is removed on the source sheets by tools/fix_art.py;
    # run the same de-fringe here so a rebuild stays clean even if a source is raw.
    cleaned = defringe(Image.fromarray((cell * 255).astype(np.uint8), "RGBA"))
    cell = np.asarray(cleaned).astype(np.float32) / 255
    a = cell[..., 3]
    ys, xs = np.nonzero(a > 0.1)
    y0, y1 = ys.min(), ys.max()
    # Horizontal centre from the hip band so the stance stays put.
    band = (ys > y0 + 0.45 * (y1 - y0)) & (ys < y0 + 0.6 * (y1 - y0))
    cx = xs[band].mean()
    # Normalise into an output cell: figure height FIG_H, feet at FEET_V, centred.
    scale = (FIG_H * CELL) / (y1 - y0)
    out = Image.fromarray((cell * 255).astype(np.uint8), "RGBA")
    out = out.resize((round(fw * scale), round(fh * scale)), Image.LANCZOS)
    canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    ox = round(CELL / 2 - cx * scale)
    oy = round(FEET_V * CELL - y1 * scale)
    canvas.alpha_composite(out, (ox, oy)) if ox >= 0 and oy >= 0 else canvas.paste(out, (ox, oy), out)
    return np.asarray(canvas).astype(np.float32) / 255


def part_weights(u, v, p):
    """Soft skinning weights in rest-pose figure coords (u right, v down, units of figure height)."""
    head = (1 - sig(v - p["neck"], 0.012)) * (1 - sig(np.abs(u) - p["head_w"], 0.01))
    arm_side = sig(np.abs(u) - p["arm_in"], 0.012)
    arm = (1 - head) * arm_side * sig(v - p["shoulder"], 0.02) * (1 - sig(v - p["hand"] - 0.04, 0.015))
    legs = (1 - head) * (1 - arm) * sig(v - p["hip"], 0.022)
    torso = np.clip(1 - head - arm - legs, 0, 1)
    return head, torso, arm, legs


def pose_disp(u, v, phase, p):
    """Displacement (du, dv) of a rest-pose point at this phase."""
    s = math.sin(2 * math.pi * phase)          # +: left leg swings, -: right leg swings
    c = math.cos(2 * math.pi * phase)
    hip = p["hip"]
    # Body: bob (highest at mid-stance), sway over the stance foot, lean.
    if p["limp"]:
        # Lurch: dropping hard onto the good (left) leg, hitching over the bad one.
        bob = -p["bob"] * abs(s) + (0.012 if s < 0 else 0.0) * abs(s)
        sway = p["sway"] * s + 0.008 * abs(s)
    else:
        bob = -p["bob"] * (abs(s) ** (0.6 if p["sway"] > 0.03 else 1.0))
        sway = p["sway"] * s
    lean = p["lean"] * s
    # Rotation about the hip centre.
    ru = u * math.cos(lean) - (v - hip) * math.sin(lean)
    rv = u * math.sin(lean) + (v - hip) * math.cos(lean) + hip
    body_u = ru - u + sway
    body_v = rv - v + bob + p["fwd"] * np.clip((hip - v) / hip, 0, 1)

    head, torso, arm, legs = part_weights(u, v, p)
    du = body_u.copy()
    dv = body_v.copy()

    # Head lags the body a touch.
    du += head * (-p["head_lag"] * c)
    dv += head * (p["head_lag"] * 0.5 * abs(s))

    # Arms: each swings against its own-side leg; forward swing raises the hand.
    left = u < 0
    arm_sig = np.where(left, -s, s)            # left arm forward when right leg swings
    t_arm = np.clip((v - p["shoulder"]) / (p["hand"] - p["shoulder"]), 0, 1)
    side = np.where(left, -1.0, 1.0)
    du += arm * t_arm * (-side * p["arm_dx"] * arm_sig)
    dv += arm * t_arm * (-p["arm_dy"] * arm_sig)

    # Legs: interpolate hip (moves with body) -> knee -> foot (planted or lifted).
    leg_sig = np.where(left, s, -s)
    lift = np.where(left, p["lift"][0], p["lift"][1])
    swing = np.clip(leg_sig, 0, None)
    stance = np.clip(-leg_sig, 0, None)
    foot_v = -lift * swing + p["stance"] * stance
    foot_u = -side * 0.01 * swing + (side * p["drag"] * swing if p["limp"] else 0)
    if p["limp"]:
        # The bad right foot drags instead of lifting cleanly.
        foot_u = np.where(left, foot_u, foot_u + p["drag"] * 0.5 * swing)
    knee_v = -lift * 0.65 * swing + p["stance"] * 0.5 * stance
    knee_u = side * p["knee_out"] * swing
    # The planted foot cancels the body sway so it does not slide.
    foot_u = foot_u - sway * stance
    t = np.clip((v - hip) / (1 - hip), 0, 1)
    tk = (p["knee"] - hip) / (1 - hip)
    a = np.clip(t / tk, 0, 1)
    b = np.clip((t - tk) / (1 - tk), 0, 1)
    leg_u = np.where(t < tk, (1 - a) * body_u + a * knee_u, (1 - b) * knee_u + b * foot_u)
    leg_v = np.where(t < tk, (1 - a) * body_v + a * knee_v, (1 - b) * knee_v + b * foot_v)
    du = du * (1 - legs) + legs * leg_u
    dv = dv * (1 - legs) + legs * leg_v
    return du, dv


def render_frame(rest, phase, p):
    h = FIG_H * CELL
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
    top = FEET_V * CELL - h

    def to_uv(x, y):
        return (x - CELL / 2) / h, (y - top) / h

    # Backward map with one fixed-point refinement: src = p - d(p - d(p)).
    u, v = to_uv(xx, yy)
    du, dv = pose_disp(u, v, phase, p)
    du, dv = pose_disp(u - du, v - dv, phase, p)
    su, sv = u - du, v - dv
    sx = su * h + CELL / 2
    sy = sv * h + top
    prem = rest.copy()
    prem[..., :3] *= prem[..., 3:4]
    out = np.stack([map_coordinates(prem[..., ch], [sy, sx], order=1, mode="constant") for ch in range(4)], -1)
    alpha = np.clip(out[..., 3:4], 1e-6, 1)
    out[..., :3] = np.where(out[..., 3:4] > 1e-4, out[..., :3] / alpha, 0)
    # Zone labels sampled from the rest pose with the same map.
    head, torso, arm, legs = part_weights(su, sv, p)
    label = np.argmax(np.stack([head, torso, arm, legs], 0), 0) + 1
    ra = map_coordinates(rest[..., 3], [sy, sx], order=0, mode="constant")
    label = np.where(ra > 0.5, label, 0)
    return np.clip(out, 0, 1), label


def downsample_labels(label):
    k = CELL // ZCELL
    blocks = label.reshape(ZCELL, k, ZCELL, k).transpose(0, 2, 1, 3).reshape(ZCELL, ZCELL, k * k)
    out = np.zeros((ZCELL, ZCELL), np.uint8)
    for z in (4, 3, 2, 1):  # head wins ties, then torso, arm, leg
        count = (blocks == z).sum(-1)
        out = np.where(count * 2 >= k * k * 0.25 * 2, np.maximum(out, 0), out)
    counts = np.stack([(blocks == z).sum(-1) for z in range(5)], -1)
    opaque = counts[..., 1:].sum(-1)
    best = np.argmax(counts[..., 1:] + np.array([0.6, 0.3, 0.1, 0.0]), -1) + 1
    out = np.where(opaque >= (k * k) // 4, best, 0).astype(np.uint8)
    return out


def main():
    stats = {}
    for kind, p in KINDS.items():
        rest = load_figure(p["src"], p["frame"])
        rows = FRAMES // COLS
        sheet = Image.new("RGBA", (CELL * COLS, CELL * rows), (0, 0, 0, 0))
        zones = np.zeros((ZCELL * rows, ZCELL * COLS, 4), np.uint8)
        zones[..., 3] = 255
        area = np.zeros(5)
        for f in range(FRAMES):
            img, label = render_frame(rest, f / FRAMES, p)
            col, row = f % COLS, f // COLS
            frame_im = defringe(Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGBA"), passes=8)
            sheet.paste(frame_im, (col * CELL, row * CELL))
            z = downsample_labels(label)
            zones[row * ZCELL:(row + 1) * ZCELL, col * ZCELL:(col + 1) * ZCELL, 0] = z * 50
            for zi in range(5):
                area[zi] += (label == zi).sum()
        sheet.save(Path("assets") / f"{kind}-walk.png", optimize=True)
        Image.fromarray(zones, "RGBA").save(Path("assets") / f"{kind}-zones.png", optimize=True)
        total = area[1:].sum()
        stats[kind] = {name: round(area[i] / total, 3) for i, name in enumerate(["", "head", "torso", "arm", "leg"]) if i}
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
