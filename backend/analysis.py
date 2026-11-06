"""Fit the measured flight to the projectile equations, with uncertainty.

Measurement side only: the inputs are tracked ball-centre positions in metres
plus the calibration's uncertainties. Nothing here sees the prediction.

Model fitted to the in-flight frames (tau = t - t_mid, centred so the fit is
well conditioned):
    x(tau) = x_m + v0 * tau
    y(tau) = y_m + vy_m * tau - g/2 * tau^2
g and v0 come straight out of the fit. A second fit of x with a quadratic term
is a check only: a horizontal acceleration points to camera tilt or drag.

Each result carries a 1-sigma error budget, combined in quadrature:
  fit          scipy curve_fit covariance, scaled by the actual scatter of the
               points (absolute_sigma=False), so noisy tracking widens it
  calibration  ruler scale error; every length, and so g and v0, scales with it
  origin       where the table edge and floor were marked (positions only)
Derived quantities (launch height, launch vertical speed, landing distance)
are propagated by Monte Carlo through the same three sources.
"""

import math
from dataclasses import dataclass, field, replace

import numpy as np
from scipy.optimize import curve_fit

MIN_FLIGHT_POINTS = 6
MAX_GAP_FRAMES = 3  # missing frames tolerated inside one flight
# Air drag on a ball at table speeds tilts the acceleration by under about 0.3
# degrees, so a larger tilt is the camera. Beyond the maximum it isn't a phone
# resting slightly crooked, and the flight itself is more likely the problem.
MIN_ROLL_DEG, MAX_ROLL_DEG = 0.5, 30.0
MC_SAMPLES = 4000


class AnalysisError(ValueError):
    pass


@dataclass(frozen=True)
class Estimate:
    value: float
    sigma: float
    budget: dict[str, float]  # 1-sigma contributions by source

    @classmethod
    def from_budget(cls, value: float, **parts: float) -> "Estimate":
        return cls(float(value), math.sqrt(sum(p * p for p in parts.values())), {k: float(v) for k, v in parts.items()})


@dataclass
class FlightFit:
    g: Estimate  # m/s^2, from the curvature of y(t)
    v0: Estimate  # m/s, horizontal speed
    x_accel: Estimate  # m/s^2, check only; 0 for an ideal side-on view
    launch_height: Estimate  # m, ball centre above the floor when it passes the table edge
    launch_vy: Estimate  # m/s, vertical velocity at the table edge; 0 for a horizontal launch
    landing_x: Estimate  # m, ball-centre x when the ball touches the floor
    ball_radius_m: float  # rough, from the tracked blob area
    n_points: int
    frames_used: list[int]
    frames_rejected: list[int]  # in flight but far off the path (likely mis-detections)
    residual_rms_px: float
    t_launch: float  # s, video time when the ball centre passes the table edge
    curve_x: list[float]  # fitted path, launch to landing, for drawing
    curve_y: list[float]
    notes: list[str] = field(default_factory=list)


def ball_radius_from_area(area_px: np.ndarray, m_per_px: float) -> float:
    """Ball radius from the tracked blob areas.

    Uses a low percentile: motion blur stretches the blob, so the smallest
    (slowest) blobs are closest to the true disc.
    """
    areas = np.asarray(area_px, float)
    areas = areas[areas > 0]
    if len(areas) == 0:
        return 0.0
    return math.sqrt(np.percentile(areas, 25) / math.pi) * m_per_px


def travel_direction(x: np.ndarray) -> int:
    """+1 if the ball mostly moves towards +x across the video, -1 if towards -x."""
    found = np.asarray(x, float)
    found = found[~np.isnan(found)]
    if len(found) < 2:
        return 1
    return -1 if np.median(np.diff(found)) < 0 else 1


def _stride(t: np.ndarray | None) -> int:
    """Frames per 1/60 s: motion over one frame of a high-speed video is lost in tracking noise."""
    if t is None or len(t) < 2:
        return 1
    return max(1, round(1 / (60 * float(np.median(np.diff(t))))))


def flight_indices(x: np.ndarray, y: np.ndarray, ball_radius_m: float, t: np.ndarray | None = None) -> np.ndarray:
    """Frames where the ball is in free flight.

    Flight starts at the first frame past the table edge (x > 0). After the
    highest point it ends at the landing, whichever shows first:
    - the ball reaches the marked floor (centre under 1.5 radii above it; it
      touches at one radius), or
    - the ball stops falling: once clearly descending, its descent suddenly
      slows by more than half (rolling) or reverses (a bounce). This catches
      the landing even when the floor looks tilted (a rotated camera).
    A low point while still rising (just after a bounce) is part of the flight.
    The flight is the first continuous run of such frames (gaps of up to
    MAX_GAP_FRAMES missing frames); later runs (bounces, rolling) and stray
    detections elsewhere in the video are not part of it.
    """
    found = np.flatnonzero(~np.isnan(x) & ~np.isnan(y))
    past_edge = found[x[found] > 0]
    if len(past_edge) == 0:
        raise AnalysisError("The ball is never seen past the marked table edge. Check the 'Table edge' mark.")
    apex_frame = past_edge[int(np.argmax(y[past_edge]))]
    contact = max(1.5 * ball_radius_m, ball_radius_m + 0.005)
    stride = _stride(t)
    # The track's own noise, from how rough it is frame to frame. A landing has to
    # stand clear of it: just after launch the ball barely falls, and noise could
    # otherwise look like it had stopped.
    ordered = y[found]
    noise = 1.4826 * float(np.median(np.abs(np.diff(ordered, 2)))) / math.sqrt(6) if len(ordered) > 3 else 0.0
    falling = max(0.25 * max(ball_radius_m, 0.004), 4 * noise) / stride  # m per frame: clearly descending, over 1/60 s
    sudden = 4 * noise / stride  # m per frame: how large a change of speed must be to mean anything

    runs: list[list[int]] = []
    current: list[int] = []
    for n, i in enumerate(found):
        in_flight = x[i] > 0 and (i < apex_frame or y[i] > contact)
        if in_flight and current:
            gap = i - current[-1]
            landed = False
            last_dy = None
            if len(current) >= 2 * stride:
                # Vertical speed over the latest 1/60 s against the 1/60 s before it:
                # medians of the frame-to-frame steps, so one glitch can't fake a stop.
                recent = np.array(current[-stride:] + [i])
                before = np.array(current[-2 * stride : len(current) - stride + 1])
                dy = float(np.median(np.diff(y[recent]) / np.diff(recent)))
                last_dy = float(np.median(np.diff(y[before]) / np.diff(before)))
                landed = i > apex_frame and last_dy < -falling and dy > 0.5 * last_dy and dy - last_dy > sudden
            if landed and n + stride < len(found):
                # A real landing persists. If the ball is soon back on the falling
                # path, this one was a glitch (a mis-detection): keep it in the
                # flight so the fit's outlier check removes and reports it.
                k, j = found[n + stride], current[-1]
                if (y[k] - y[j]) / (k - j) <= 0.5 * last_dy and k - i <= MAX_GAP_FRAMES + stride:
                    current.append(i)
                    continue
            if gap > MAX_GAP_FRAMES + 1 or landed:
                runs.append(current)
                current = []
        if in_flight:
            current.append(i)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    long_enough = [r for r in runs if len(r) >= MIN_FLIGHT_POINTS]
    return np.array(long_enough[0] if long_enough else max(runs, key=len, default=[]), int)


def _lin(tau, a, b):
    return a + b * tau


def _para(tau, a, b, g):
    return a + b * tau - 0.5 * g * tau**2


def _quad_x(tau, a, b, ax):
    return a + b * tau + 0.5 * ax * tau**2


def camera_roll(t: np.ndarray, x_px: np.ndarray, y_px: np.ndarray, idx: np.ndarray) -> tuple[float, float]:
    """How far the camera is rotated, from the direction the ball falls: (angle, sigma) in radians.

    Gravity points straight down, so in flight the acceleration in the image
    should point along +y (pixels, y down). The angle is the one that rotates
    it back there (calibration.rotate_points). (0, inf) if there are too few frames.
    """
    if len(idx) < MIN_FLIGHT_POINTS:
        return 0.0, math.inf
    tau = t[idx] - np.mean(t[idx])
    px, cx = curve_fit(_quad_x, tau, x_px[idx])
    py, cy = curve_fit(_quad_x, tau, y_px[idx])
    ax, ay = float(px[2]), float(py[2])
    norm2 = ax * ax + ay * ay
    if norm2 == 0:
        return 0.0, math.inf
    sigma = math.hypot(ay * math.sqrt(cx[2, 2]), ax * math.sqrt(cy[2, 2])) / norm2
    return math.atan2(ax, ay), sigma


def roll_is_real(angle_rad: float, sigma_rad: float) -> bool:
    """Is this rotation large enough, and measured well enough, to correct?"""
    deg = abs(math.degrees(angle_rad))
    return MIN_ROLL_DEG < deg <= MAX_ROLL_DEG and abs(angle_rad) > 3 * sigma_rad


def _fit(t, x, y):
    t_mid = float(np.mean(t))
    tau = t - t_mid
    px, cx = curve_fit(_lin, tau, x)
    py, cy = curve_fit(_para, tau, y)
    return t_mid, tau, px, cx, py, cy


def fit_flight(
    t: np.ndarray,
    x: np.ndarray,
    y: np.ndarray,
    m_per_px: float,
    scale_rel_sigma: float,
    origin_sigma_m: float,
    ball_radius_m: float,
    roll_sigma_rad: float = 0.0,
) -> FlightFit:
    """Fit the in-flight part of a measured path. Positions in metres, y up, NaN where not found.

    roll_sigma_rad: uncertainty of a camera rotation already corrected in the
    positions; it enters the budgets as "camera".
    """
    t, x, y = (np.asarray(a, float) for a in (t, x, y))
    notes: list[str] = []
    # The ball's centre is never far below the floor. A point there is a
    # reflection in a shiny floor (whose mirror image seems to fall on through
    # the floor) or a bounce nearer the camera seen in perspective.
    below = ~np.isnan(y) & (y < -max(ball_radius_m, 0.01))
    if below.any():
        x, y = np.where(below, np.nan, x), np.where(below, np.nan, y)
        notes.append(
            f"Ignored {int(below.sum())} frame(s) where the tracked point is below the marked floor "
            "(a reflection, or a bounce nearer the camera)."
        )
    idx = flight_indices(x, y, ball_radius_m, t)
    if len(idx) < MIN_FLIGHT_POINTS:
        raise AnalysisError(
            f"Only {len(idx)} frames show the ball in flight; at least {MIN_FLIGHT_POINTS} are needed. "
            "Film at a higher frame rate (60 fps or more) or launch the ball faster."
        )

    t_mid, tau, px, cx, py, cy = _fit(t[idx], x[idx], y[idx])

    # Outlier rejection, one point at a time with a refit after each: a point
    # far off the fitted path is almost always a mis-detection (a hand, a
    # reflection, the bounce itself), not physics. Removing only the worst
    # point each time stops a few bad points from bending the fit and hiding
    # one another. At most a quarter of the points can go.
    rejected: list[int] = []
    max_rejected = len(idx) // 4
    while len(rejected) < max_rejected and len(idx) > MIN_FLIGHT_POINTS:
        rx = x[idx] - _lin(tau, *px)
        ry = y[idx] - _para(tau, *py)
        dev = np.hypot(rx, ry)
        robust = 1.4826 * np.median(np.abs(np.concatenate([rx, ry])))
        worst = int(np.argmax(dev))
        if dev[worst] <= max(5 * robust * math.sqrt(2), 3 * m_per_px):
            break
        rejected.append(int(idx[worst]))
        idx = np.delete(idx, worst)
        t_mid, tau, px, cx, py, cy = _fit(t[idx], x[idx], y[idx])
    if rejected:
        rejected.sort()
        notes.append(f"Ignored {len(rejected)} in-flight frame(s) far off the fitted path (likely mis-detections).")

    n = len(idx)
    rx = x[idx] - _lin(tau, *px)
    ry = y[idx] - _para(tau, *py)
    residual_rms_px = float(np.sqrt(np.mean(np.concatenate([rx, ry]) ** 2)) / m_per_px)
    if n < 10:
        notes.append(f"Only {n} in-flight frames; the fit uncertainty is correspondingly large.")

    ax_params, ax_cov = curve_fit(_quad_x, tau, x[idx])

    g = float(py[2])
    v0 = float(px[1])
    if not (v0 > 0):
        raise AnalysisError("The fitted horizontal speed is not positive. Check the table edge and floor marks.")
    if not (g > 0):
        raise AnalysisError("The ball does not curve downwards in the fit; the tracked points may not be the flight.")

    # Derived quantities by Monte Carlo, one source at a time for the budget.
    def derived(fit_on: bool, cal_on: bool, origin_on: bool):
        rng = np.random.default_rng(0)
        N = MC_SAMPLES
        X = rng.multivariate_normal(px, cx, N) if fit_on else np.tile(px, (N, 1))
        Y = rng.multivariate_normal(py, cy, N) if fit_on else np.tile(py, (N, 1))
        k = 1 + (rng.normal(0, scale_rel_sigma, N) if cal_on else np.zeros(N))
        dx = rng.normal(0, origin_sigma_m, N) if origin_on else np.zeros(N)
        dy = rng.normal(0, origin_sigma_m, N) if origin_on else np.zeros(N)
        ax_, bx_ = X[:, 0], X[:, 1]
        ay_, by_, g_ = Y[:, 0], Y[:, 1], Y[:, 2]
        # True positions: x_true = k * x_fit + dx (scale error, then origin shift).
        tau_l = -(ax_ + dx / k) / bx_
        h_launch = k * _para(tau_l, ay_, by_, g_) + dy
        vy_launch = k * (by_ - g_ * tau_l)
        # Landing: ball centre one radius above the floor (radius scales with k too).
        c = ay_ + dy / k - ball_radius_m
        disc = np.maximum(by_**2 + 2 * g_ * c, 0)
        tau_land = (by_ + np.sqrt(disc)) / g_
        x_land = k * (ax_ + bx_ * tau_land) + dx
        return tau_l, h_launch, vy_launch, x_land

    nominal = derived(False, False, False)
    full = derived(True, True, True)
    parts = {name: derived(name == "fit", name == "calibration", name == "origin") for name in ("fit", "calibration", "origin")}

    # A small error d in the corrected rotation turns (x, y) into (x - y d, y + x d)
    # and the velocity likewise: first order is enough for angles this small.
    camera = {2: v0, 3: py[0]} if roll_sigma_rad else {}

    def estimate(i: int) -> Estimate:
        budget = {name: float(np.std(p[i])) for name, p in parts.items()}
        sigma = float(np.std(full[i]))
        if i in camera:
            budget["camera"] = abs(float(camera[i])) * roll_sigma_rad
            sigma = math.hypot(sigma, budget["camera"])
        return Estimate(float(nominal[i][0]), sigma, budget)

    v0_parts = {"fit": math.sqrt(cx[1, 1]), "calibration": v0 * scale_rel_sigma}
    if roll_sigma_rad:
        v0_parts["camera"] = abs(float(py[1])) * roll_sigma_rad  # vertical speed mid-flight leaks into v0

    tau_l = float(nominal[0][0])
    c0 = py[0] - ball_radius_m
    tau_land = (py[1] + math.sqrt(max(py[1] ** 2 + 2 * py[2] * c0, 0))) / py[2]
    curve_tau = np.linspace(tau_l, tau_land, 60)

    return FlightFit(
        g=Estimate.from_budget(g, fit=math.sqrt(cy[2, 2]), calibration=g * scale_rel_sigma),
        v0=Estimate.from_budget(v0, **v0_parts),
        x_accel=Estimate.from_budget(
            float(ax_params[2]), fit=math.sqrt(ax_cov[2, 2]), calibration=abs(ax_params[2]) * scale_rel_sigma
        ),
        launch_height=estimate(1),
        launch_vy=estimate(2),
        landing_x=estimate(3),
        ball_radius_m=ball_radius_m,
        n_points=n,
        frames_used=idx.tolist(),
        frames_rejected=rejected,
        residual_rms_px=residual_rms_px,
        t_launch=t_mid + tau_l,
        curve_x=_lin(curve_tau, *px).tolist(),
        curve_y=_para(curve_tau, *py).tolist(),
        notes=notes,
    )


def widen_for_camera(fit: FlightFit, shifted: list[FlightFit]) -> FlightFit:
    """Add the camera angle's uncertainty to a fit's budgets.

    shifted: the same flight refitted with the angle off by its own 1 sigma, one
    direction at a time; the changes combine in quadrature, as "camera".
    """
    changes = {}
    for name in ("g", "v0", "x_accel", "launch_height", "launch_vy", "landing_x"):
        e: Estimate = getattr(fit, name)
        term = math.sqrt(sum((getattr(s, name).value - e.value) ** 2 for s in shifted))
        budget = dict(e.budget)
        budget["camera"] = math.hypot(budget.get("camera", 0.0), term)
        changes[name] = Estimate(e.value, math.hypot(e.sigma, term), budget)
    return replace(fit, **changes)


@dataclass
class Combined:
    value: float
    sigma: float
    n: int
    spread: float | None  # sample standard deviation of the trial values
    chi2_dof: float | None  # > ~3 means the trials disagree more than their uncertainties allow
    note: str


def combine_trials(estimates: list) -> Combined:
    """Combine repeat trials (anything with .value and .sigma).

    Weighted mean with 1/sigma^2 weights. Its uncertainty is the larger of
    the propagated one and the trial-to-trial scatter (std / sqrt(n)), so a
    spread the individual error bars don't explain is never hidden.
    """
    if not estimates:
        raise ValueError("no trials to combine")
    values = np.array([e.value for e in estimates], float)
    sigmas = np.array([max(e.sigma, 1e-12) for e in estimates], float)
    n = len(values)
    if n == 1:
        return Combined(
            float(values[0]),
            float(sigmas[0]),
            1,
            None,
            None,
            "One trial only: the trial-to-trial spread is not measured. Repeat the run at least 3 times.",
        )
    w = 1 / sigmas**2
    mean = float(np.sum(w * values) / np.sum(w))
    sigma_prop = float(1 / math.sqrt(np.sum(w)))
    spread = float(np.std(values, ddof=1))
    sigma_spread = spread / math.sqrt(n)
    chi2_dof = float(np.sum(w * (values - mean) ** 2) / (n - 1))
    if chi2_dof > 3:
        note = (
            f"The {n} trials disagree more than their uncertainties allow (chi²/dof = {chi2_dof:.1f}); "
            "the uncertainty uses the trial-to-trial spread. Something changed between runs."
        )
    elif n < 3:
        note = f"{n} trials: the spread estimate is rough. 3 or more trials are better."
    else:
        note = f"{n} trials agree within their uncertainties (chi²/dof = {chi2_dof:.1f})."
    return Combined(mean, max(sigma_prop, sigma_spread), n, spread, chi2_dof, note)
