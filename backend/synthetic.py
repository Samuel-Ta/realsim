"""Synthetic experiment videos with exactly known motion.

Renders a coloured ball rolling along a table, flying off the edge as an ideal
projectile, then rolling on the floor, with a ruler of known length in the
plane of motion. Optional sensor noise and motion blur, plus the codec's own
compression. The true ball-centre position for every frame is returned, so the
tracking + calibration (+ later fitting) pipeline can be checked against it.

World frame: metres, origin on the floor directly below the table edge, x to
the right, y up. Pixel frame: x right, y down (OpenCV convention).

    python synthetic.py out.mp4 --v0 1.5 --h 0.8 --fps 60 --noise 4 --blur 0.5
"""

import argparse
import json
import math
from dataclasses import asdict, dataclass, field
from pathlib import Path

import cv2
import numpy as np

BALL_BGR = (0, 130, 255)  # orange
TABLE_BGR = (70, 85, 105)
WALL_BGR = (205, 200, 195)
FLOOR_BGR = (120, 120, 125)
RULER_BGR = (245, 245, 245)


@dataclass
class SceneConfig:
    g: float = 9.81  # m/s^2
    v0: float = 1.5  # m/s, horizontal speed of the ball centre
    h: float = 0.80  # m, table top above the floor
    ball_radius: float = 0.02  # m
    fps: float = 60.0
    pre_launch: float = 0.15  # s of rolling on the table before the edge
    post_landing: float = 0.15  # s of rolling on the floor after landing
    launch_phase: float = 0.37  # where the launch falls between two frames (0..1)
    width: int = 960
    height: int = 540
    px_per_m: float | None = None  # None: fit the scene into the frame
    ruler_length: float = 0.50  # m
    noise_sigma: float = 0.0  # grey levels of Gaussian sensor noise
    blur: float = 0.0  # exposure time as a fraction of the frame interval
    seed: int = 0
    # A badly placed phone. The background is warped by the homography of a camera
    # turned by these angles (degrees); the ball is drawn at its projected position
    # as a sphere, so its size follows 1/depth (a warped disc would not).
    camera_roll: float = 0.0  # rotated about the viewing axis (horizon tilted)
    camera_pitch: float = 0.0  # looking down (or up) at the scene
    camera_yaw: float = 0.0  # not side-on: turned towards one end of the path
    focal_px: float | None = None  # None: 0.9 x frame width, like a phone's main camera
    launch_vy: float = 0.0  # m/s, vertical speed at the edge (a tilted edge); 0 for a horizontal launch
    file_fps: float | None = None  # the frame rate the file claims, if it lies (slow motion); None: the true rate


@dataclass
class GroundTruth:
    config: dict
    px_per_m: float
    origin_px: tuple[float, float]  # world (0, 0): floor below the table edge
    table_edge_px: tuple[float, float]  # world (0, h): top corner of the table
    ruler_px: tuple[tuple[float, float], tuple[float, float]]
    launch_time: float  # s, when the ball centre passes x = 0
    landing_time: float  # s, when the ball touches the floor
    frames: list[dict] = field(default_factory=list)  # t, x_m, y_m, x_px, y_px, phase
    homography: list[list[float]] | None = None  # side-on image -> video, if the camera is turned

    def save(self, path: Path) -> None:
        path.write_text(json.dumps(asdict(self), indent=1))


def camera_homography(cfg: SceneConfig) -> np.ndarray | None:
    """Homography from the side-on image to what a turned camera sees, or None.

    H = T K R K^-1 S: shrink the side-on image a little (S) so the warped
    scene stays in frame, turn the camera (R about its own axes, K the
    intrinsics), then shift so the scene's centre stays at the image centre (T).
    Any view of a plane is a homography of any other, so this is a true
    perspective view of the scene.
    """
    if not (cfg.camera_roll or cfg.camera_pitch or cfg.camera_yaw):
        return None
    cx, cy = cfg.width / 2, cfg.height / 2
    f = cfg.focal_px or 0.9 * cfg.width
    K = np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]])
    r, p, y = (math.radians(a) for a in (cfg.camera_roll, cfg.camera_pitch, cfg.camera_yaw))
    Rz = np.array([[math.cos(r), -math.sin(r), 0], [math.sin(r), math.cos(r), 0], [0, 0, 1]])
    Rx = np.array([[1, 0, 0], [0, math.cos(p), -math.sin(p)], [0, math.sin(p), math.cos(p)]])
    Ry = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    S = np.array([[0.85, 0, 0.15 * cx], [0, 0.85, 0.15 * cy], [0, 0, 1.0]])
    H = K @ Rz @ Rx @ Ry @ np.linalg.inv(K) @ S
    c = H @ np.array([cx, cy, 1.0])
    T = np.array([[1, 0, cx - c[0] / c[2]], [0, 1, cy - c[1] / c[2]], [0, 0, 1.0]])
    return T @ H


def _apply(H: np.ndarray | None, pt: tuple[float, float]) -> tuple[float, float]:
    if H is None:
        return pt
    v = H @ np.array([pt[0], pt[1], 1.0])
    return float(v[0] / v[2]), float(v[1] / v[2])


def _depth_factor(H: np.ndarray | None, pt: tuple[float, float]) -> float:
    """How much a sphere at this side-on position is scaled in the video: overall zoom / depth."""
    if H is None:
        return 1.0
    return 0.85 / float(H[2, 0] * pt[0] + H[2, 1] * pt[1] + H[2, 2])  # 0.85: the zoom S in camera_homography


def flight_time(cfg: SceneConfig) -> float:
    """Time for the ball's centre to fall from h + r to r, launched with launch_vy."""
    return (cfg.launch_vy + math.sqrt(cfg.launch_vy**2 + 2 * cfg.g * cfg.h)) / cfg.g


def ball_centre(cfg: SceneConfig, t: float) -> tuple[float, float, str]:
    """True ball-centre position (m) at video time t (s)."""
    r = cfg.ball_radius
    t_launch = cfg.pre_launch
    t_flight = flight_time(cfg)
    tau = t - t_launch
    if tau < 0:
        return cfg.v0 * tau, cfg.h + r, "table"
    if tau <= t_flight:
        return cfg.v0 * tau, cfg.h + r + cfg.launch_vy * tau - 0.5 * cfg.g * tau**2, "flight"
    return cfg.v0 * tau, r, "floor"


def generate(cfg: SceneConfig, out_path: str | Path) -> GroundTruth:
    out_path = Path(out_path)
    rng = np.random.default_rng(cfg.seed)
    t_flight = flight_time(cfg)
    total = cfg.pre_launch + t_flight + cfg.post_landing
    # Shift the clock so the launch falls `launch_phase` of the way between frames.
    dt = 1.0 / cfg.fps
    t_start = (cfg.pre_launch % dt) - cfg.launch_phase * dt
    n_frames = int(math.ceil((total - t_start) * cfg.fps))

    # Scene extent in metres, then the metre -> pixel mapping.
    table_w = max(0.45, cfg.v0 * cfg.pre_launch + 0.15)
    x_min = -table_w - 0.08
    x_max = cfg.v0 * (t_flight + cfg.post_landing) + 0.12
    y_max = cfg.h + 0.12 + max(0.0, cfg.launch_vy) ** 2 / (2 * cfg.g)
    s = cfg.px_per_m or min(cfg.width * 0.94 / (x_max - x_min), cfg.height * 0.9 / (y_max + 0.04))
    ox = (cfg.width - s * (x_max - x_min)) / 2 - s * x_min
    oy = cfg.height - 0.05 * cfg.height

    def to_px(x: float, y: float) -> tuple[float, float]:
        return ox + x * s, oy - y * s

    H = camera_homography(cfg)
    background = _draw_background(cfg, to_px, table_w, s, rng)
    if H is not None:
        background = cv2.warpPerspective(background, H, (cfg.width, cfg.height), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    ruler_x = -table_w / 2
    ruler_y0 = 0.04
    ruler_px = (to_px(ruler_x, ruler_y0), to_px(ruler_x, ruler_y0 + cfg.ruler_length))

    writer = cv2.VideoWriter(str(out_path), cv2.VideoWriter_fourcc(*"mp4v"), cfg.file_fps or cfg.fps, (cfg.width, cfg.height))
    if not writer.isOpened():
        raise RuntimeError(f"cannot open video writer for {out_path}")

    shift = 4  # sub-pixel bits for cv2.circle
    sub = 1 << shift
    # Enough exposure sub-samples that consecutive copies overlap to within a
    # pixel at the fastest point (impact), so blur is a smooth streak.
    v_max = math.hypot(cfg.v0, cfg.g * t_flight - cfg.launch_vy)
    samples = max(3, math.ceil(v_max * cfg.blur * dt * s) + 1) if cfg.blur > 0 else 1
    r_px = cfg.ball_radius * s
    ball = np.array(BALL_BGR, np.float32)
    frames = []
    for k in range(n_frames):
        t = t_start + k * dt
        # Exposure centred on t, so the blurred blob's centroid sits at the position at t.
        coverage = np.zeros((cfg.height, cfg.width), np.float32)
        for j in range(samples):
            ts = t + (j / (samples - 1) - 0.5) * cfg.blur * dt if samples > 1 else t
            bx, by = to_px(*ball_centre(cfg, ts)[:2])
            radius = r_px * _depth_factor(H, (bx, by))
            bx, by = _apply(H, (bx, by))
            mask = np.zeros((cfg.height, cfg.width), np.uint8)
            cv2.circle(mask, (round(bx * sub), round(by * sub)), round(radius * sub), 255, -1, cv2.LINE_AA, shift)
            coverage += mask.astype(np.float32) / (255.0 * samples)
        a = coverage[..., None]
        img = background * (1 - a) + ball * a
        if cfg.noise_sigma > 0:
            img = img + rng.normal(0, cfg.noise_sigma, img.shape)
        writer.write(np.clip(img, 0, 255).astype(np.uint8))

        x, y, phase = ball_centre(cfg, t)
        px, py = _apply(H, to_px(x, y))
        frames.append(dict(t=k * dt, x_m=x, y_m=y, x_px=px, y_px=py, phase=phase))
    writer.release()

    return GroundTruth(
        config=asdict(cfg),
        px_per_m=s,
        origin_px=_apply(H, to_px(0, 0)),
        table_edge_px=_apply(H, to_px(0, cfg.h)),
        ruler_px=(_apply(H, ruler_px[0]), _apply(H, ruler_px[1])),
        launch_time=cfg.pre_launch - t_start,
        landing_time=cfg.pre_launch - t_start + t_flight,
        frames=frames,
        homography=H.tolist() if H is not None else None,
    )


def _draw_background(cfg: SceneConfig, to_px, table_w: float, s: float, rng) -> np.ndarray:
    img = np.empty((cfg.height, cfg.width, 3), np.float32)
    img[:] = WALL_BGR
    # Gentle lighting gradient and fixed texture so the wall isn't perfectly flat.
    img *= np.linspace(0.92, 1.04, cfg.width, dtype=np.float32)[None, :, None]
    img += rng.normal(0, 2.0, img.shape).astype(np.float32)

    _, floor_y = to_px(0, 0)
    img[int(round(floor_y)) :, :] = FLOOR_BGR

    def rect(x0, y0, x1, y1, colour):
        (a, b), (c, d) = to_px(x0, y1), to_px(x1, y0)
        cv2.rectangle(img, (round(a), round(b)), (round(c), round(d)), colour, -1, cv2.LINE_AA)

    top = 0.03  # m, tabletop thickness
    rect(-table_w, cfg.h - top, 0, cfg.h, TABLE_BGR)
    leg = 0.03
    rect(-table_w + 0.02, 0, -table_w + 0.02 + leg, cfg.h - top, TABLE_BGR)
    rect(-0.02 - leg, 0, -0.02, cfg.h - top, TABLE_BGR)

    # Ruler: white strip with black centimetre ticks, standing under the table.
    rx, y0 = -table_w / 2, 0.04
    rect(rx - 0.015, y0, rx + 0.015, y0 + cfg.ruler_length, RULER_BGR)
    for i in range(int(round(cfg.ruler_length * 100)) + 1):
        tick = 0.012 if i % 10 == 0 else 0.006
        (a, b), (c, _) = to_px(rx - 0.015, y0 + i / 100), to_px(rx - 0.015 + tick, y0 + i / 100)
        cv2.line(img, (round(a), round(b)), (round(c), round(b)), (20, 20, 20), 1, cv2.LINE_AA)
    return img


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("out", type=Path)
    for name, f in SceneConfig.__dataclass_fields__.items():
        caster = int if f.type is int else float
        p.add_argument(f"--{name.replace('_', '-')}", type=caster, default=f.default)
    args = p.parse_args()
    cfg = SceneConfig(**{k: v for k, v in vars(args).items() if k != "out"})
    truth = generate(cfg, args.out)
    truth.save(args.out.with_suffix(".json"))
    print(f"wrote {args.out} ({len(truth.frames)} frames) and {args.out.with_suffix('.json')}")


if __name__ == "__main__":
    main()
