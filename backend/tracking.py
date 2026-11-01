"""Find the ball in every frame of a video by colour.

Per frame: BGR -> HSV, keep pixels inside the ball's colour range, remove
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


def track_ball(
    video: str | Path,
    color: ColorRange = PRESETS["orange"],
    min_area: float = 12.0,
    roi: tuple[int, int, int, int] | None = None,
) -> TrackResult:
    """Track the ball through a video.

    roi: optional (x, y, w, h) in pixels; only that region is searched.
    """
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
            ox = oy = 0
            if roi is not None:
                ox, oy, w, h = roi
                frame = frame[oy : oy + h, ox : ox + w]
            hit = find_ball(color_mask(frame, color), min_area)
            if hit is None:
                xs.append(np.nan), ys.append(np.nan), areas.append(0.0)
            else:
                xs.append(hit[0] + ox), ys.append(hit[1] + oy), areas.append(hit[2])
    finally:
        cap.release()

    if not xs:
        raise ValueError("video contains no readable frames")
    n = len(xs)
    return TrackResult(
        fps=fps,
        width=width,
        height=height,
        t=np.arange(n) / fps,
        x_px=np.array(xs),
        y_px=np.array(ys),
        area_px=np.array(areas),
    )
