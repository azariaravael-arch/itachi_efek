"""
KarasuCam Python Edition (High-FPS / Zero-Lag)
Pure Karasu Bunshin: Your body shatters into cel-shaded flapping crows on chest-clasp gesture.

Controls:
  - Chest Clasp (both hands together in front of chest): Vanish into crows / Reappear
  - Keyboard:
      V : Vanish into crows
      R : Reappear
      B : Lock clean empty room background
      Q / ESC : Quit
"""

import math
import random
import time
from dataclasses import dataclass
from typing import List, Optional, Tuple

import cv2
import mediapipe as mp
import numpy as np


EFFECT_SECONDS = 1.65
CROW_COUNT = 78
SHATTER_COLS = 20
SHATTER_ROWS = 12


@dataclass
class CrowParticle:
    ox: float
    oy: float
    tx: float
    ty: float
    cx: float
    cy: float
    delay: float
    scale: float
    is_fg: bool
    flap_speed: float
    flap_phase: float
    bank: float


@dataclass
class FeatherParticle:
    x: float
    y: float
    vx: float
    vy: float
    angle: float
    spin: float
    size: float
    delay: float


def build_shatter_thresholds() -> np.ndarray:
    grid = np.zeros((SHATTER_ROWS, SHATTER_COLS), dtype=np.float32)
    for r in range(SHATTER_ROWS):
        ny = r / SHATTER_ROWS
        for c in range(SHATTER_COLS):
            nx = abs(c / (SHATTER_COLS - 1) - 0.5) * 2.0
            base = ny * 0.22 + (1.0 - nx) * 0.14
            grid[r, c] = min(0.62, max(0.02, base + random.uniform(0.0, 0.28)))
    return grid


def sample_silhouette_points(
    mask_small: np.ndarray, full_w: int, full_h: int, max_points: int = 180
) -> List[Tuple[int, int]]:
    mh, mw = mask_small.shape
    ys, xs = np.where(mask_small > 0.55)
    if len(xs) == 0:
        return [
            (
                int(full_w * 0.5 + random.uniform(-full_w * 0.12, full_w * 0.12)),
                int(full_h * 0.58 + random.uniform(-full_h * 0.25, full_h * 0.25)),
            )
            for _ in range(96)
        ]
    step = max(1, len(xs) // max_points)
    sx, sy = full_w / mw, full_h / mh
    return [(int(xs[i] * sx), int(ys[i] * sy)) for i in range(0, len(xs), step)][:max_points]


def spawn_crows(
    w: int, h: int, pts: List[Tuple[int, int]]
) -> Tuple[List[CrowParticle], List[FeatherParticle]]:
    crows: List[CrowParticle] = []
    feathers: List[FeatherParticle] = []

    body_total = int(CROW_COUNT * 0.84)
    for i in range(body_total):
        ox, oy = pts[int((i / max(1, body_total)) * len(pts)) % len(pts)]
        ang = -math.pi * 0.5 + random.uniform(-1.0, 1.0) * math.pi * 0.82
        dist = max(w, h) * random.uniform(0.65, 1.2)
        tx = ox + math.cos(ang) * dist
        ty = oy + math.sin(ang) * dist - h * 0.14
        cx = (ox + tx) * 0.5 + random.uniform(-w * 0.17, w * 0.17)
        cy = (oy + ty) * 0.5 - h * random.uniform(0.08, 0.28)
        crows.append(
            CrowParticle(
                ox=ox + random.uniform(-10, 10),
                oy=oy + random.uniform(-10, 10),
                tx=tx,
                ty=ty,
                cx=cx,
                cy=cy,
                delay=random.uniform(0.0, 0.26),
                scale=random.uniform(0.52, 1.3),
                is_fg=False,
                flap_speed=random.uniform(14.0, 21.0),
                flap_phase=random.uniform(0.0, math.tau),
                bank=random.uniform(-0.5, 0.5),
            )
        )

    fg_total = max(8, CROW_COUNT - body_total)
    for i in range(fg_total):
        ox, oy = random.choice(pts)
        go_left = i % 2 == 0
        tx = -w * 0.32 if go_left else w * 1.32
        ty = h * random.uniform(0.05, 0.68)
        cx = ox + (-w * 0.16 if go_left else w * 0.16)
        cy = oy - h * random.uniform(0.14, 0.32)
        crows.append(
            CrowParticle(
                ox=ox,
                oy=oy,
                tx=tx,
                ty=ty,
                cx=cx,
                cy=cy,
                delay=random.uniform(0.04, 0.22),
                scale=random.uniform(1.55, 2.85),
                is_fg=True,
                flap_speed=random.uniform(10.5, 14.5),
                flap_phase=random.uniform(0.0, math.tau),
                bank=-0.36 if go_left else 0.36,
            )
        )

    for _ in range(int(CROW_COUNT * 0.9)):
        ox, oy = random.choice(pts)
        feathers.append(
            FeatherParticle(
                x=ox + random.uniform(-20, 20),
                y=oy + random.uniform(-20, 20),
                vx=random.uniform(-90, 90),
                vy=random.uniform(-35, 85),
                angle=random.uniform(0, math.tau),
                spin=random.uniform(-4.5, 4.5),
                size=random.uniform(7, 16),
                delay=random.uniform(0.0, 0.24),
            )
        )

    return crows, feathers


def draw_cel_crow(
    frame: np.ndarray,
    x: float,
    y: float,
    angle: float,
    scale: float,
    flap: float,
    is_fg: bool,
    dx: float,
    dy: float,
    alpha: float,
) -> None:
    if alpha <= 0.05:
        return
    h, w = frame.shape[:2]
    if x < -180 or x > w + 180 or y < -180 or y > h + 180:
        return

    p1 = (int(x), int(y))
    p2 = (int(x - dx * 0.048), int(y - dy * 0.048))
    cv2.line(frame, p1, p2, (16, 16, 20), 3 if is_fg else 1, cv2.LINE_AA)

    wing_lift = flap * 21.0
    wing_reach = 31.0 - abs(flap) * 5.5
    local_pts = np.array(
        [
            [0, -6],
            [-wing_reach * 0.45, -14 - wing_lift * 0.9],
            [-wing_reach, -5 - wing_lift],
            [-wing_reach * 0.84, -1 - wing_lift * 0.8],
            [-wing_reach * 0.94, 2 - wing_lift * 0.72],
            [-wing_reach * 0.74, 4 - wing_lift * 0.58],
            [-6.5, 3],
            [-11, 17],
            [-3, 14],
            [0, 17],
            [3, 14],
            [11, 17],
            [6.5, 3],
            [wing_reach * 0.74, 4 - wing_lift * 0.58],
            [wing_reach * 0.94, 2 - wing_lift * 0.72],
            [wing_reach * 0.84, -1 - wing_lift * 0.8],
            [wing_reach, -5 - wing_lift],
            [wing_reach * 0.45, -14 - wing_lift * 0.9],
        ],
        dtype=np.float32,
    )

    cos_a = math.cos(angle)
    sin_a = math.sin(angle)
    rot = np.array([[cos_a, -sin_a], [sin_a, cos_a]], dtype=np.float32)
    poly = ((local_pts * scale) @ rot.T + np.array([x, y], dtype=np.float32)).astype(np.int32)

    cv2.fillPoly(frame, [poly], (7, 7, 10), lineType=cv2.LINE_AA)
    cv2.polylines(frame, [poly], True, (52, 52, 60), 2 if is_fg else 1, cv2.LINE_AA)

    head_offset = np.array([0, -9.0 * scale], dtype=np.float32) @ rot.T
    hx, hy = int(x + head_offset[0]), int(y + head_offset[1])
    cv2.circle(frame, (hx, hy), max(2, int(4.4 * scale)), (7, 7, 10), -1, cv2.LINE_AA)


def main() -> None:
    cap = cv2.VideoCapture(0)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    mp_hands = mp.solutions.hands.Hands(
        max_num_hands=2, min_detection_confidence=0.52, min_tracking_confidence=0.52
    )
    mp_seg = mp.solutions.selfie_segmentation.SelfieSegmentation(model_selection=1)

    phase = "present"
    phase_start = 0.0
    clean_bg: Optional[np.ndarray] = None
    locked_bg = False
    crows: List[CrowParticle] = []
    feathers: List[FeatherParticle] = []
    shatter_grid = build_shatter_thresholds()
    last_pts: List[Tuple[int, int]] = []

    cached_mask_small: Optional[np.ndarray] = None
    last_hand_t = 0.0
    last_seg_t = 0.0
    is_clasping = False
    clasp_acc = 0.0
    cooldown_until = 0.0
    prev_time = time.time()

    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break

        now = time.time()
        dt = min(0.05, max(0.001, now - prev_time))
        prev_time = now

        frame = cv2.flip(frame, 1)
        h, w = frame.shape[:2]

        if clean_bg is None:
            clean_bg = frame.copy()

        # Throttled Hand Landmarker (~18Hz)
        if now - last_hand_t >= 0.055:
            last_hand_t = now
            small_rgb = cv2.cvtColor(cv2.resize(frame, (640, 360)), cv2.COLOR_BGR2RGB)
            hand_res = mp_hands.process(small_rgb)
            hand_list = hand_res.multi_hand_landmarks or []
            is_clasping = False
            if len(hand_list) >= 2:
                def palm_center(lms) -> Tuple[float, float]:
                    idxs = [0, 5, 9, 13, 17]
                    return (
                        sum(lms.landmark[i].x for i in idxs) / len(idxs),
                        sum(lms.landmark[i].y for i in idxs) / len(idxs),
                    )

                p0 = palm_center(hand_list[0])
                p1 = palm_center(hand_list[1])
                dist = math.hypot(p0[0] - p1[0], p0[1] - p1[1])
                mx, my = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
                if dist < 0.19 and 0.22 <= mx <= 0.78 and 0.24 <= my <= 0.92:
                    is_clasping = True

        # Throttled low-res Segmentation (fast 320x180)
        seg_interval = 0.045 if phase in ("vanishing", "reappearing") else 0.15
        if phase != "vanished" and now - last_seg_t >= seg_interval:
            last_seg_t = now
            seg_rgb = cv2.cvtColor(cv2.resize(frame, (320, 180)), cv2.COLOR_BGR2RGB)
            seg_res = mp_seg.process(seg_rgb)
            if seg_res.segmentation_mask is not None:
                cached_mask_small = seg_res.segmentation_mask
                if not locked_bg and phase == "present":
                    full_mask = cv2.resize(cached_mask_small, (w, h), interpolation=cv2.INTER_LINEAR)
                    bg_mask = (full_mask < 0.15).astype(np.float32)[..., None]
                    clean_bg = (
                        clean_bg * (1.0 - 0.14 * bg_mask) + frame * (0.14 * bg_mask)
                    ).astype(np.uint8)

        if now > cooldown_until:
            if is_clasping:
                clasp_acc = min(1.0, clasp_acc + dt / 0.30)
                if clasp_acc >= 1.0:
                    clasp_acc = 0.0
                    cooldown_until = now + 1.5
                    if phase == "present":
                        if cached_mask_small is not None:
                            last_pts = sample_silhouette_points(cached_mask_small, w, h)
                        crows, feathers = spawn_crows(w, h, last_pts)
                        shatter_grid = build_shatter_thresholds()
                        phase = "vanishing"
                        phase_start = now
                    elif phase == "vanished":
                        crows, feathers = spawn_crows(w, h, last_pts)
                        shatter_grid = build_shatter_thresholds()
                        phase = "reappearing"
                        phase_start = now
            else:
                clasp_acc = max(0.0, clasp_acc - dt * 2.5)

        progress = 0.0
        if phase in ("vanishing", "reappearing"):
            progress = min(1.0, (now - phase_start) / EFFECT_SECONDS)
            if progress >= 1.0:
                phase = "vanished" if phase == "vanishing" else "present"

        if phase == "present":
            # Zero-lag direct video pass-through when present
            output = frame
        elif phase == "vanished":
            output = clean_bg.copy()
        else:
            output = clean_bg.copy()
            shatter_t = progress if phase == "vanishing" else 1.0 - progress
            cell_alpha = np.clip((shatter_grid + 0.14 - shatter_t) / 0.16, 0.0, 1.0)
            shatter_full = cv2.resize(cell_alpha, (w, h), interpolation=cv2.INTER_LINEAR)

            if cached_mask_small is not None:
                person_mask = cv2.resize(
                    np.clip((cached_mask_small - 0.28) / 0.36, 0.0, 1.0),
                    (w, h),
                    interpolation=cv2.INTER_LINEAR,
                )
            else:
                person_mask = np.ones((h, w), dtype=np.float32)

            alpha_3 = (person_mask * shatter_full)[..., None]
            output = (output * (1.0 - alpha_3) + frame * alpha_3).astype(np.uint8)

            anim_t = progress if phase == "vanishing" else 1.0 - progress
            for f in feathers:
                lt = (anim_t - f.delay) / (1.0 - f.delay)
                if 0.0 < lt < 1.0:
                    fx = int(f.x + f.vx * lt + math.sin(now * 3.4 + f.angle) * 16 * lt)
                    fy = int(f.y + f.vy * lt + 90 * lt * lt)
                    cv2.ellipse(
                        output,
                        (fx, fy),
                        (max(2, int(f.size)), max(1, int(f.size * 0.35))),
                        math.degrees(f.angle + f.spin * lt),
                        0,
                        360,
                        (8, 8, 12),
                        -1,
                        cv2.LINE_AA,
                    )

            for fg_pass in (False, True):
                for c in crows:
                    if c.is_fg != fg_pass:
                        continue
                    lr = (anim_t - c.delay) / (1.0 - c.delay)
                    if lr <= 0.005 or lr >= 0.995:
                        continue
                    t = (
                        lr * lr * (3 - 2 * lr)
                        if phase == "reappearing"
                        else 1.0 - (1.0 - lr) ** 2.2
                    )
                    inv = 1.0 - t
                    cx = inv * inv * c.ox + 2 * inv * t * c.cx + t * t * c.tx
                    cy = inv * inv * c.oy + 2 * inv * t * c.cy + t * t * c.ty
                    dx = 2 * inv * (c.cx - c.ox) + 2 * t * (c.tx - c.cx)
                    dy = 2 * inv * (c.cy - c.oy) + 2 * t * (c.ty - c.cy)
                    ang = math.atan2(dy, dx) * 0.34 + c.bank * (1.0 - t)
                    flap = math.sin(now * c.flap_speed + c.flap_phase)
                    fade = min(1.0, lr * 6.5) * min(1.0, (1.0 - lr) * 4.5)
                    sc = c.scale * (0.75 + 0.45 * math.sin(t * math.pi * 0.7))
                    draw_cel_crow(output, cx, cy, ang, sc, flap, c.is_fg, dx, dy, fade)

        cv2.imshow("KarasuCam", output)
        key = cv2.waitKey(1) & 0xFF
        if key in (27, ord("q")):
            break
        elif key == ord("v") and phase == "present":
            if cached_mask_small is not None:
                last_pts = sample_silhouette_points(cached_mask_small, w, h)
            crows, feathers = spawn_crows(w, h, last_pts)
            shatter_grid = build_shatter_thresholds()
            phase = "vanishing"
            phase_start = now
        elif key == ord("r") and phase == "vanished":
            crows, feathers = spawn_crows(w, h, last_pts)
            shatter_grid = build_shatter_thresholds()
            phase = "reappearing"
            phase_start = now
        elif key == ord("b"):
            clean_bg = frame.copy()
            locked_bg = True

    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
