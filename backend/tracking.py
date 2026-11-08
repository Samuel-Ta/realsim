"""Find the ball in every frame of a video by colour.

Per frame: BGR -> HSV, keep pixels inside the ball's colour range that differ
from the static background (the per-pixel median of frames sampled across the
video), remove specks with a morphological opening, and keep blobs that are
moving as a whole, so fixed objects of a similar colour never count, even when
camera jitter makes their edges flicker. Candidates of about the clicked
ball's size are then linked frame to frame, starting from the student's ball
mark. Report each chosen blob's centroid (sub-pixel, from contour moments). Results stay in pixel
coordinates (y down); calibration.py converts to metres.

Timestamps are frame_index / fps from the container. Phones may record with a
variable frame rate, and slow-motion files can carry a playback fps rather
than the capture fps; both are checked when real videos arrive.
"""

import math
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np


@dataclass(frozen=True)
class ColorRange:
    """HSV range in OpenCV units (H 0-179, S and V 0-255).

    If lower hue > upper hue the range wraps through 0 (needed for red).
    """

    lower: tuple[int, int, int]
    upper: tuple[int, int, int]


PRESETS: dict[str, ColorRange] = {
    "orange": ColorRange((5, 110, 110), (25, 255, 255)),
    "yellow": ColorRange((22, 110, 110), (35, 255, 255)),
    "green": ColorRange((40, 90, 60), (85, 255, 255)),
    "blue": ColorRange((95, 110, 60), (130, 255, 255)),
    "pink": ColorRange((150, 80, 110), (172, 255, 255)),
    "red": ColorRange((170, 120, 90), (6, 255, 255)),
}


BACKGROUND_SAMPLES = 25  # frames sampled across the video for the static background
MOTION_THRESHOLD = 20  # grey levels a pixel must differ from the background to count as moving
MIN_ROUNDNESS = 0.7  # 1 is a perfect circle; hands and arms sit well below this
SHINY_FRACTION = 0.3  # bright pixels under this share of the moving blob: only a highlight
SPECK_FRACTION = 0.3
SIZE_TOLERANCE = 3.5  # a blob this many times bigger or smaller than the clicked ball is something else  # blobs below this fraction of the ball's typical area are not the ball


def reject_specks(x: np.ndarray, y: np.ndarray, area: np.ndarray, fraction: float = SPECK_FRACTION) -> int:
    """Drop detections far smaller than the ball's typical (median) area, in place.

    When the ball is out of view, the largest blob of its colour is often a
    small speck elsewhere in the scene. Returns how many frames were dropped.
    """
    found = area > 0
    if found.sum() < 3:
        return 0
    small = found & (area < fraction * np.median(area[found]))
    x[small] = np.nan
    y[small] = np.nan
    area[small] = 0
    return int(small.sum())


@dataclass
class TrackResult:
    fps: float
    width: int
    height: int
    t: np.ndarray  # s, one entry per frame
    x_px: np.ndarray  # NaN where the ball was not found
    y_px: np.ndarray
    area_px: np.ndarray  # blob area, 0 where not found
    timestamp_source: str = "frame_index/fps"
    notes: list[str] = field(default_factory=list)

    @property
    def found(self) -> np.ndarray:
        return ~np.isnan(self.x_px)


MOTION_ONLY = ColorRange((0, 0, 0), (179, 255, 255))


def ball_hex(frame_bgr: np.ndarray, point: tuple[float, float], radius: int = 3) -> str:
    """The ball's colour as "#rrggbb": the median of a small disc around the click (for drawing it)."""
    h, w = frame_bgr.shape[:2]
    disc = np.zeros((h, w), np.uint8)
    cv2.circle(disc, (int(round(point[0])), int(round(point[1]))), radius, 255, -1)
    b, g, r = (int(v) for v in np.median(frame_bgr[disc > 0], axis=0))
    return f"#{r:02x}{g:02x}{b:02x}"


def color_from_sample(frame_bgr: np.ndarray, point: tuple[float, float], radius: int = 3) -> ColorRange:
    """Colour range for a ball the student clicked on.

    Takes the median HSV of a small disc around the click and allows a band
    around it: hue +/-10, and saturation/value down to a fraction of the
    sample (shading and motion blur make edges paler and darker).
    """
    h, w = frame_bgr.shape[:2]
    x, y = int(round(point[0])), int(round(point[1]))
    if not (0 <= x < w and 0 <= y < h):
        raise ValueError("the ball mark is outside the frame")
    disc = np.zeros((h, w), np.uint8)
    cv2.circle(disc, (x, y), radius, 255, -1)
    hsv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2HSV)[disc > 0]
    hue = _circular_median_hue(hsv[:, 0])
    sat, val = float(np.median(hsv[:, 1])), float(np.median(hsv[:, 2]))
    if sat < 70:
        if val >= 150:
            # A white or pale ball: track bright, unsaturated pixels of any hue.
            # The motion check in track_ball keeps static white things (rulers,
            # walls) out.
            return ColorRange((0, 0, int(max(130, val * 0.75))), (179, int(min(255, max(70, sat + 50))), 255))
        # A grey or dark ball: no colour to go on, so anything moving of about its
        # size counts, followed from the click. MOTION_ONLY is the whole colour cube.
        return MOTION_ONLY
    lo_h, hi_h = (hue - 10) % 180, (hue + 10) % 180
    return ColorRange((int(lo_h), int(max(60, sat * 0.45)), int(max(50, val * 0.4))), (int(hi_h), 255, 255))


def _circular_median_hue(hues: np.ndarray) -> float:
    """Median hue that copes with red straddling 0/179."""
    shifted = (hues.astype(float) + 90) % 180
    if np.ptp(hues) > 90 and np.ptp(shifted) < np.ptp(hues):
        return (float(np.median(shifted)) - 90) % 180
    return float(np.median(hues))


def color_mask(frame_bgr: np.ndarray, color: ColorRange) -> np.ndarray:
    hsv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2HSV)
    (h0, s0, v0), (h1, s1, v1) = color.lower, color.upper
    if h0 <= h1:
        mask = cv2.inRange(hsv, (h0, s0, v0), (h1, s1, v1))
    else:  # hue wraps through 0
        mask = cv2.inRange(hsv, (h0, s0, v0), (179, s1, v1)) | cv2.inRange(hsv, (0, s0, v0), (h1, s1, v1))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    return cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)


Blob = tuple[float, float, float]  # centroid x, centroid y, area (pixels)


def find_candidates(
    mask: np.ndarray, min_area: float = 12.0, motion: np.ndarray | None = None, ref_area: float | None = None
) -> list[Blob]:
    """Blobs that could be the ball, best first.

    motion: per-pixel difference from the still background. If given, a blob
    only counts if its pixels differ from the background on average, so a
    static object is skipped even when camera jitter makes its edges flicker.
    ref_area: the ball's area where the student clicked it. If given, blobs
    closest to that size come first, and blobs more than SIZE_TOLERANCE times
    bigger or smaller (motion blur stays within that) are dropped; otherwise
    the largest come first.
    """
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    scored = []
    for c in contours:
        area = cv2.contourArea(c)
        if area < min_area or (motion is not None and _mean_inside(motion, c) <= MOTION_THRESHOLD):
            continue
        if ref_area:
            score = abs(math.log(area / ref_area))
            if score > math.log(SIZE_TOLERANCE):
                continue
        else:
            score = -area
        m = cv2.moments(c)
        if m["m00"] > 0:
            scored.append((score, (m["m10"] / m["m00"], m["m01"] / m["m00"], area)))
    return [blob for _, blob in sorted(scored, key=lambda sb: sb[0])]


def find_ball(
    mask: np.ndarray, min_area: float = 12.0, motion: np.ndarray | None = None, ref_area: float | None = None
) -> Blob | None:
    """Centroid (x, y) and area of the best candidate blob, or None if there is none."""
    candidates = find_candidates(mask, min_area, motion, ref_area)
    return candidates[0] if candidates else None


MAX_MISSES = 5  # frames the linker keeps predicting through before giving up


def link_from_seed(
    candidates: list[list[Blob]],
    seed_frame: int,
    seed_point: tuple[float, float],
    radius_px: float,
    max_step_px: float = 150.0,
) -> list[Blob | None] | None:
    """Follow one ball through the frames, starting from where the student clicked it.

    In each frame, going forwards and then backwards from the seed, take the
    candidate nearest to where the ball should be: its last position moved on
    at its last velocity. The search radius grows with the ball's speed, so a
    bounce (a sudden change of direction) stays inside it. Other moving things
    of the same colour (a second ball, a hand) are ignored unless the ball is
    lost. Until a second position gives a velocity, the search reaches
    max_step_px per frame. Returns one Blob or None per frame, or None if no
    candidate is near the click.
    """
    n = len(candidates)
    if not 0 <= seed_frame < n:
        return None

    def nearest(i: int, pred: tuple[float, float], gate: float) -> Blob | None:
        best, best_d = None, gate
        for blob in candidates[i]:
            d = math.hypot(blob[0] - pred[0], blob[1] - pred[1])
            if d < best_d:
                best, best_d = blob, d
        return best

    seed = nearest(seed_frame, seed_point, max(3 * radius_px, 10.0))
    if seed is None:
        return None
    out: list[Blob | None] = [None] * n
    out[seed_frame] = seed
    for step in (1, -1):
        history = [(seed_frame, seed)]
        i, misses = seed_frame + step, 0
        while 0 <= i < n and misses <= MAX_MISSES:
            j, last = history[-1]
            vx = vy = 0.0
            if len(history) >= 2:
                j0, prev = history[-2]
                vx, vy = (last[0] - prev[0]) / (j - j0), (last[1] - prev[1]) / (j - j0)
            k = i - j
            pred = (last[0] + vx * k, last[1] + vy * k)
            if len(history) >= 2:
                gate = math.hypot(vx, vy) * abs(k) + 4 * radius_px + 4.0
            else:
                gate = max_step_px * abs(k)
            hit = nearest(i, pred, gate)
            if hit is None:
                misses += 1
            else:
                out[i] = hit
                misses = 0
                # A repeated frame (a slowed-down video) says nothing about speed:
                # keep the last two different positions for the velocity.
                if math.hypot(hit[0] - last[0], hit[1] - last[1]) > 1.5:
                    history.append((i, hit))
            i += step
    return out


def _moving_only(mask: np.ndarray, motion: np.ndarray) -> np.ndarray:
    """Cut the ball out of anything of a similar colour behind it (a white ball against
    a light wall; for a grey ball, the whole picture), keeping its soft blurred edge."""
    return mask & cv2.dilate((motion > MOTION_THRESHOLD).astype(np.uint8) * 255, _GROW)


def blob_area_at(
    frame_bgr: np.ndarray, color: ColorRange, point: tuple[float, float], background: np.ndarray | None = None
) -> float | None:
    """Area of the blob under (or within a few pixels of) the student's ball mark."""
    mask = color_mask(frame_bgr, color)
    if background is not None and background.shape == mask.shape:
        mask = _moving_only(mask, cv2.absdiff(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY), background))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    best, best_dist = None, 6.0
    for c in contours:
        dist = -cv2.pointPolygonTest(c, (float(point[0]), float(point[1])), True)  # <= 0 inside
        if dist <= best_dist:
            best, best_dist = c, dist
    return cv2.contourArea(best) if best is not None and cv2.contourArea(best) > 0 else None


_GROW = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))


def find_moving_ball(video: str | Path, samples: int = 40) -> tuple[int, float, float] | None:
    """Where the ball looks to be: (frame, x, y), or None if nothing ball-like moves.

    Only a suggestion, to point the student at it: they still click it themselves.
    Round blobs that move, linked across frames: the ball is the one whose path
    falls along a parabola and covers ground. Carts, hands and flickering edges
    don't. It's better to suggest nothing than the wrong thing.
    """
    background = static_background(video)
    if background is None:
        return None
    candidates: dict[int, list[tuple[float, float, float]]] = {}  # sampled frame -> (x, y, roundness)
    cap = cv2.VideoCapture(str(video))
    try:
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        step = max(1, n // samples)
        width = cap.get(cv2.CAP_PROP_FRAME_WIDTH)
        i = -1
        while cap.grab():
            i += 1
            if i % step:
                continue
            ok, frame = cap.retrieve()
            if not ok:
                continue
            moving = (cv2.absdiff(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), background) > MOTION_THRESHOLD).astype(np.uint8) * 255
            moving = cv2.morphologyEx(moving, cv2.MORPH_OPEN, _GROW)
            contours, _ = cv2.findContours(moving, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            for c in contours:
                area = cv2.contourArea(c)
                perimeter = cv2.arcLength(c, True)
                if area < 30 or area > 0.05 * moving.size or perimeter == 0:
                    continue
                roundness = 4 * math.pi * area / perimeter**2
                if roundness >= MIN_ROUNDNESS:
                    m = cv2.moments(c)
                    candidates.setdefault(i, []).append((m["m10"] / m["m00"], m["m01"] / m["m00"], roundness))
    finally:
        cap.release()

    # Link blobs across the samples into tracks: each carries on from the nearest blob.
    tracks: list[list[tuple[int, float, float]]] = []
    for i in sorted(candidates):
        for x, y, _ in candidates[i]:
            open_tracks = [t for t in tracks if t[-1][0] == i - step]
            nearest = min(open_tracks, key=lambda t: math.hypot(x - t[-1][1], y - t[-1][2]), default=None)
            if nearest and math.hypot(x - nearest[-1][1], y - nearest[-1][2]) < 0.25 * width:
                nearest.append((i, x, y))
            else:
                tracks.append([(i, x, y)])

    # A ball in flight: the longest stretch of a track that falls along one parabola,
    # with real curvature (a cart moves in a line) and covering ground. Rolling
    # before and after the flight is on the same track, so it's stretches that count.
    best, best_reach = None, 0.1 * width
    for track in tracks:
        frames, xs, ys = (np.array(v, float) for v in zip(*track)) if track else ([], [], [])
        for a in range(len(track) - 4):
            for b in range(len(track), a + 4, -1):
                f = frames[a:b]
                coef = np.polyfit(f, ys[a:b], 2)
                sag = coef[0] * (float(f[-1] - f[0]) / 2) ** 2  # how far the arc bends, in pixels
                if float(np.std(ys[a:b] - np.polyval(coef, f))) >= 0.004 * width or sag < 0.01 * width:
                    continue
                reach = math.hypot(float(np.ptp(xs[a:b])), float(np.ptp(ys[a:b])))
                if reach > best_reach:
                    best, best_reach = track[(a + b) // 2], reach
                break  # shorter stretches from this start can't beat it
    return (int(best[0]), best[1], best[2]) if best else None


def choose_tracking(frame_bgr: np.ndarray, color: ColorRange, point: tuple[float, float], background: np.ndarray | None) -> ColorRange:
    """Use motion alone when a pale ball's bright pixels are only a highlight on it.

    A matte white ball is bright all over, and tracking brightness ignores its
    shadow. On a shiny steel ball only a reflection is bright, and a reflection
    isn't the ball's centre: tracking everything that moves follows the ball.
    """
    pale = color.lower[0] == 0 and color.upper[0] == 179 and color != MOTION_ONLY
    if not pale or background is None:
        return color
    bright = blob_area_at(frame_bgr, color, point, background)
    moving = blob_area_at(frame_bgr, MOTION_ONLY, point, background)
    if bright and moving and bright < SHINY_FRACTION * moving:
        return MOTION_ONLY
    return color


def _mean_inside(values: np.ndarray, contour: np.ndarray) -> float:
    x, y, w, h = cv2.boundingRect(contour)
    inside = np.zeros((h, w), np.uint8)
    cv2.drawContours(inside, [contour - (x, y)], -1, 255, -1)
    return float(values[y : y + h, x : x + w][inside > 0].mean()) if inside.any() else 0.0


def static_background(video: str | Path, samples: int = BACKGROUND_SAMPLES) -> np.ndarray | None:
    """Per-pixel median (greyscale) of frames spread across the video.

    A moving ball is somewhere else in most samples, so it vanishes from the
    median; posts, tables and marks on the floor remain.
    """
    cap = cv2.VideoCapture(str(video))
    try:
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        step = max(1, n // samples) if n > 0 else 1
        greys, i = [], 0
        while True:
            ok = cap.grab()
            if not ok:
                break
            if i % step == 0:
                ok, frame = cap.retrieve()
                if ok:
                    greys.append(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
            i += 1
    finally:
        cap.release()
    if len(greys) < 5:
        return None
    return np.median(np.stack(greys), axis=0).astype(np.uint8)


def is_moving(frame_bgr: np.ndarray, background: np.ndarray, point: tuple[float, float], radius: int = 3) -> bool:
    """Does the marked spot differ from the still background in this frame (i.e. is it the moving ball)?"""
    h, w = frame_bgr.shape[:2]
    disc = np.zeros((h, w), np.uint8)
    cv2.circle(disc, (int(round(point[0])), int(round(point[1]))), radius, 255, -1)
    diff = cv2.absdiff(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY), background)[disc > 0]
    return len(diff) > 0 and float(np.median(diff)) > MOTION_THRESHOLD


def ball_diameters_px(video: str | Path, color: ColorRange, track: TrackResult, samples: int = BACKGROUND_SAMPLES) -> np.ndarray:
    """The ball's diameter in pixels in each frame; NaN where it couldn't be measured.

    Adds up how much each pixel near the ball differs from the still background,
    as a fraction of the ball's own contrast, and takes the disc of that area.
    Soft edges count partly and motion blur conserves the total, so this holds up
    on real footage, where the area inside a colour threshold reads far too small
    (17% small in diameter on the real tennis-ball clip, against 6% for this).
    """
    cap = cv2.VideoCapture(str(video))
    try:
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        step = max(1, n // samples) if n > 0 else 1
        frames, i = [], 0
        while cap.grab():
            if i % step == 0:
                ok, f = cap.retrieve()
                if ok:
                    frames.append(f)
            i += 1
    finally:
        cap.release()
    if len(frames) < 5:
        raise ValueError("the video is too short to measure the ball's size")
    background = np.median(np.stack(frames), axis=0).astype(np.float32)
    del frames

    diameters = np.full(len(track.t), np.nan)
    cap = cv2.VideoCapture(str(video))
    try:
        for i in range(len(track.t)):
            ok, frame = cap.read()
            if not ok:
                break
            if not track.found[i]:
                continue
            cx, cy = int(track.x_px[i]), int(track.y_px[i])
            reach = int(max(4 * math.sqrt(track.area_px[i] / math.pi), 14))
            x0, x1 = max(0, cx - reach), min(frame.shape[1], cx + reach + 1)
            y0, y1 = max(0, cy - reach), min(frame.shape[0], cy + reach + 1)
            diff = np.linalg.norm(frame[y0:y1, x0:x1].astype(np.float32) - background[y0:y1, x0:x1], axis=2)
            inside = (color_mask(frame, color)[y0:y1, x0:x1] > 0) & (diff > MOTION_THRESHOLD)
            if not inside.any():
                continue
            contrast = np.percentile(diff[inside], 75)
            if contrast <= 0:
                continue
            coverage = np.clip(diff / contrast, 0, 1)
            coverage[diff < 0.25 * contrast] = 0  # sensor noise, not ball
            diameters[i] = 2 * math.sqrt(coverage.sum() / math.pi)
    finally:
        cap.release()
    return diameters


def typical_size(diameters: np.ndarray) -> tuple[float, float]:
    """Median of per-frame sizes and its statistical sigma, robust to odd frames."""
    values = diameters[~np.isnan(diameters)]
    if len(values) < 3:
        raise ValueError("the ball wasn't seen clearly enough to measure its size")
    robust = 1.4826 * np.median(np.abs(values - np.median(values)))
    return float(np.median(values)), float(1.2533 * robust / math.sqrt(len(values)))


def ball_diameter_px(video: str | Path, color: ColorRange, track: TrackResult) -> tuple[float, float]:
    """The ball's diameter in pixels over the whole video: (median, its statistical sigma)."""
    return typical_size(ball_diameters_px(video, color, track))


def track_ball(
    video: str | Path,
    color: ColorRange = PRESETS["orange"],
    min_area: float = 12.0,
    roi: tuple[int, int, int, int] | None = None,
    use_motion: bool = True,
    background: np.ndarray | None = None,
    ref_area: float | None = None,
    seed: tuple[int, tuple[float, float]] | None = None,
) -> TrackResult:
    """Track the ball through a video.

    roi: optional (x, y, w, h) in pixels; only that region is searched.
    use_motion: only accept blobs that differ from the static background
    (computed here unless passed in).
    ref_area: the ball's blob area where it was clicked (see blob_area_at).
    seed: (frame index, (x, y)) of the student's ball mark. If given, the ball
    is followed from there (link_from_seed); otherwise each frame takes its
    best candidate on its own.
    """
    if use_motion and background is None:
        background = static_background(video)
    if not use_motion:
        background = None
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise ValueError(f"cannot open video {video}")
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not fps or fps <= 0 or not np.isfinite(fps):
            raise ValueError("video has no usable frame rate")
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        per_frame: list[list[Blob]] = []
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            mask = color_mask(frame, color)
            motion = None
            if background is not None and background.shape == mask.shape:
                motion = cv2.absdiff(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), background)
                mask = _moving_only(mask, motion)
            ox = oy = 0
            if roi is not None:
                ox, oy, w, h = roi
                mask = mask[oy : oy + h, ox : ox + w]
                motion = motion[oy : oy + h, ox : ox + w] if motion is not None else None
            per_frame.append([(x + ox, y + oy, a) for x, y, a in find_candidates(mask, min_area, motion, ref_area)])
    finally:
        cap.release()

    if not per_frame:
        raise ValueError("video contains no readable frames")
    n = len(per_frame)
    notes = []
    chosen = None
    if seed is not None:
        radius = math.sqrt(ref_area / math.pi) if ref_area else 5.0
        chosen = link_from_seed(per_frame, seed[0], seed[1], radius, max_step_px=0.15 * max(width, height))
        if chosen is None:
            notes.append("No moving ball was found at the ball mark; each frame took its best match instead.")
    if chosen is None:
        chosen = [c[0] if c else None for c in per_frame]
    x_px = np.array([b[0] if b else np.nan for b in chosen])
    y_px = np.array([b[1] if b else np.nan for b in chosen])
    area_px = np.array([b[2] if b else 0.0 for b in chosen])
    if dropped := reject_specks(x_px, y_px, area_px):
        notes.append(f"Ignored {dropped} frame(s) where only a small speck of the ball's colour was found.")
    return TrackResult(
        fps=fps,
        width=width,
        height=height,
        t=np.arange(n) / fps,
        x_px=x_px,
        y_px=y_px,
        area_px=area_px,
        notes=notes,
    )
