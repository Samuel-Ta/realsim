"""Find the ball in every frame of a video by colour.

Per frame: BGR -> HSV, keep pixels inside the ball's colour range that also
differ from the static background (the per-pixel median of frames sampled
across the video), so fixed objects of a similar colour never count. Remove
specks with a morphological opening, take the largest remaining blob and
report its centroid (sub-pixel, from contour moments). Results stay in pixel
coordinates (y down); calibration.py converts to metres.

Timestamps are frame_index / fps from the container. Phones may record with a
variable frame rate, and slow-motion files can carry a playback fps rather
than the capture fps; both are checked when real videos arrive.
"""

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
SPECK_FRACTION = 0.3  # blobs below this fraction of the ball's typical area are not the ball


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
        raise ValueError("the marked spot is not strongly coloured; click the middle of a brightly coloured ball")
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


def find_ball(mask: np.ndarray, min_area: float = 12.0) -> tuple[float, float, float] | None:
    """Centroid (x, y) and area of the largest blob, or None if there is none."""
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    best, best_area = None, min_area
    for c in contours:
        area = cv2.contourArea(c)
        if area >= best_area:
            best, best_area = c, area
    if best is None:
        return None
    m = cv2.moments(best)
    if m["m00"] == 0:
        return None
    return m["m10"] / m["m00"], m["m01"] / m["m00"], best_area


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


def motion_mask(frame_bgr: np.ndarray, background: np.ndarray) -> np.ndarray:
    diff = cv2.absdiff(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY), background)
    moving = (diff > MOTION_THRESHOLD).astype(np.uint8) * 255
    # Grow the region a little so the ball's soft (blurred, anti-aliased) edge is kept.
    return cv2.dilate(moving, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))


def track_ball(
    video: str | Path,
    color: ColorRange = PRESETS["orange"],
    min_area: float = 12.0,
    roi: tuple[int, int, int, int] | None = None,
    use_motion: bool = True,
) -> TrackResult:
    """Track the ball through a video.

    roi: optional (x, y, w, h) in pixels; only that region is searched.
    use_motion: only accept pixels that differ from the static background.
    """
    background = static_background(video) if use_motion else None
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise ValueError(f"cannot open video {video}")
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not fps or fps <= 0 or not np.isfinite(fps):
            raise ValueError("video has no usable frame rate")
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        xs, ys, areas = [], [], []
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            mask = color_mask(frame, color)
            if background is not None and background.shape == mask.shape:
                mask &= motion_mask(frame, background)
            ox = oy = 0
            if roi is not None:
                ox, oy, w, h = roi
                mask = mask[oy : oy + h, ox : ox + w]
            hit = find_ball(mask, min_area)
            if hit is None:
                xs.append(np.nan), ys.append(np.nan), areas.append(0.0)
            else:
                xs.append(hit[0] + ox), ys.append(hit[1] + oy), areas.append(hit[2])
    finally:
        cap.release()

    if not xs:
        raise ValueError("video contains no readable frames")
    n = len(xs)
    x_px, y_px, area_px = np.array(xs), np.array(ys), np.array(areas)
    notes = []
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
