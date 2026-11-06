"""Where prediction and measurement meet.

The prediction (physics.py, from the stated problem) and the measurement
(tracking + calibration + analysis, from the video) are computed independently;
this module only lines them up. Every row, check and limitation has an id so
the AI investigator can cite exactly which evidence a suggested cause rests
on. Everything here is deterministic.
"""

import math

import analysis
import physics
from schemas import CandidateCause, Check, CombinedValue, ComparisonRow, CompareResponse, Evidence, FlightFit, Prediction

# Known limitations of the measurement set-up (shown with every measurement).
SETUP_LIMITATIONS = {
    "camera_square": "The camera's angle is estimated from the ball's path and size, assuming a typical phone lens; a strongly angled view is less reliable.",
    "ruler_in_plane": "Assumes the ruler lies in the same plane as the ball's path.",
    "lens_distortion": "Lens distortion is not corrected; keep the motion near the centre of the frame.",
    "ball_centre": "The tracked point is the ball's centre, which is one ball radius above the table and floor.",
    "timestamps": "Timestamps come from the video's frame rate (frame index / fps).",
}

BALL_SCALE_LIMITATION = "The scale comes from the ball's stated size and its measured size in pixels, which is less precise than a ruler."

# Idealisations in the textbook model.
MODEL_ASSUMPTIONS = {
    "no_air_resistance": "The model neglects air resistance.",
    "point_particle": "The model treats the ball as a point that starts at the table-top height.",
    "horizontal_launch": "The model assumes the ball leaves the edge moving exactly horizontally.",
    "uniform_g": "The model uses a single value of g (9.81 m/s² unless the problem states another).",
}

# Textbook knowledge of what a disagreement in each row can come from. Given
# to the investigator as candidates; it still has to cite evidence for each.
CONSISTENT_WITH = {
    "g": [
        "a scale error: a ruler not in the plane of motion, a wrong ruler length, or the wrong ball size chosen",
        "a wrong frame rate (for example a slow-motion video played back at normal speed)",
        "the camera not looking square-on at the plane of motion",
    ],
    "v0": [
        "the real launch speed differing from the stated one (how the ball was released or pushed)",
        "friction or rolling on the table slowing the ball before the edge",
    ],
    "table_height": [
        "a different table height than stated",
        "the table edge or floor marks placed slightly wrong",
    ],
    "landing_x": [
        "the launch speed, table height or g differing from the prediction's inputs (see those rows)",
    ],
    "landing_x_measured_inputs": [
        "model idealisations: air resistance, a launch that is not horizontal, the ball's size",
    ],
}
CONSISTENT_WITH["v0_rolling_sphere"] = CONSISTENT_WITH["v0_sliding"] = [
    "the ball rolling rather than sliding (or the reverse): rolling stores energy in spin, so it leaves slower",
    "friction or energy loss on the ramp, or the ramp's height measured differently",
]

CAMERA_ROTATED = "the camera rotated (not level), so the video's horizontal is not truly horizontal"

# What a flagged check can come from.
CHECK_CAUSES = {
    "camera_angle": ["the phone filming from a strong angle, which the side-on correction can only partly undo"],
    "launch_angle": [
        "the ball leaving the edge already moving up or down (a rounded or sloping edge, or a small hop at the edge)",
        CAMERA_ROTATED,
    ],
    "horizontal_accel": [
        CAMERA_ROTATED,
        "air resistance slowing the ball (this can only make the horizontal speed fall)",
    ],
    "fit_quality": ["tracking errors: mis-detections, motion blur or a rolling-shutter camera"],
    "frames": ["too few frames in flight for a precise fit (this widens the uncertainty, it does not bias it)"],
    "trials": ["run-to-run variation in how the ball is released"],
}


def candidate_causes(comp: "CompareResponse") -> list[dict]:
    """Causes the evidence can support, each tied to the ids that support it.

    'direct' strength: a comparison that disagrees or a flagged check points
    at it. The investigator ranks and explains these; it may only call a
    cause 'likely' with direct evidence.
    """
    out: list[dict] = []
    for row in sorted(comp.rows, key=lambda r: -abs(r.z)):
        if row.verdict == "agrees":
            continue
        strength = "direct" if row.verdict == "differs" else "weak"
        out += [{"cause": c, "evidence": [row.id], "strength": strength} for c in CONSISTENT_WITH.get(row.id, [])]
    for check in comp.checks:
        if check.status == "flag":
            out += [{"cause": c, "evidence": [check.id], "strength": "direct"} for c in CHECK_CAUSES.get(check.id, [])]
    # The same cause reached from several rows or checks: merge the evidence.
    merged: dict[str, dict] = {}
    for c in out:
        m = merged.setdefault(c["cause"], {"cause": c["cause"], "evidence": [], "strength": "weak"})
        m["evidence"] += [e for e in c["evidence"] if e not in m["evidence"]]
        if c["strength"] == "direct":
            m["strength"] = "direct"
    return [{"id": f"cause_{i + 1}", **m} for i, m in enumerate(merged.values())]


def direct_evidence_ids(comp: "CompareResponse") -> set[str]:
    return {r.id for r in comp.rows if r.verdict == "differs"} | {c.id for c in comp.checks if c.status == "flag"}

AGREE_Z, MARGINAL_Z = 2.0, 3.0
MAX_GOOD_RMS_PX = 2.0  # tracked points further than this from the fit, on average, get flagged
MIN_GOOD_POINTS = 10
MAX_GOOD_TILT_DEG = 25.0


def verdict(z: float) -> str:
    return "agrees" if abs(z) < AGREE_Z else "marginal" if abs(z) < MARGINAL_Z else "differs"


def _combined(estimates) -> CombinedValue:
    c = analysis.combine_trials(estimates)
    return CombinedValue(value=c.value, sigma=c.sigma, n=c.n, spread=c.spread, chi2_dof=c.chi2_dof, note=c.note)


def _row(id, quantity, unit, predicted, predicted_sigma, basis, measured: CombinedValue, uses_measured=False):
    diff = measured.value - predicted
    z = diff / max(math.hypot(measured.sigma, predicted_sigma), 1e-12)
    return ComparisonRow(
        id=id,
        quantity=quantity,
        unit=unit,
        predicted=predicted,
        predicted_sigma=predicted_sigma,
        predicted_basis=basis,
        measured=measured,
        difference=diff,
        relative=diff / predicted if predicted else None,
        z=z,
        verdict=verdict(z),
        uses_measured_inputs=uses_measured,
    )


def compare(pred: Prediction, trials: list[FlightFit]) -> CompareResponse:
    if not trials:
        raise ValueError("no trials to compare")
    h, v0, g = pred.table_height_m, pred.launch_speed_m_s, pred.g_m_s2
    m = {name: _combined([getattr(t, name) for t in trials]) for name in ("g", "v0", "landing_x", "launch_vy", "x_accel", "launch_height")}
    m["table_height"] = _combined([t.table_height_m for t in trials])

    rows = [
        _row(
            "g",
            "Gravitational acceleration g",
            "m/s²",
            g,
            0.0,
            {"assumed": "assumed standard value", "given": "stated in the problem", "entered": "entered by hand"}[pred.g_source],
            m["g"],
        )
    ]

    if pred.ramp_height_m:
        for model, label in (("rolling_sphere", "rolling solid sphere √(10/7·g·h_ramp)"), ("sliding", "sliding, no friction √(2·g·h_ramp)")):
            v_model = physics.ramp_launch_speed(pred.ramp_height_m, g, model=model)
            used = " (used for the plotted prediction)" if math.isclose(v_model, v0, rel_tol=1e-3) else ""
            rows.append(_row(f"v0_{model}", f"Launch speed, {model.replace('_', ' ')} model", "m/s", v_model, 0.0, f"ramp model: {label}{used}", m["v0"]))
    else:
        basis = {"given": "stated in the problem", "entered": "entered by hand"}.get(pred.launch_speed_source, pred.launch_speed_source)
        rows.append(_row("v0", "Launch speed v0", "m/s", v0, 0.0, basis, m["v0"]))

    rows.append(_row("table_height", "Table height", "m", h, 0.0, "stated (an input, checked against your marks)", m["table_height"]))

    R = physics.horizontal_range(h, v0, g)
    rows.append(_row("landing_x", "Landing distance from the table edge", "m", R, 0.0, "model with the stated inputs", m["landing_x"]))

    # Same model, fed with the measured launch speed and table height. Labelled
    # as using measured inputs. Its uncertainty ignores the shared calibration
    # error between v0 and the landing distance, so it errs on the wide side.
    v_m, h_m = m["v0"], m["table_height"]
    if h_m.value > 0 and v_m.value > 0:
        R_m = physics.horizontal_range(h_m.value, v_m.value, g)
        R_m_sigma = R_m * math.hypot(v_m.sigma / v_m.value, 0.5 * h_m.sigma / h_m.value)
        rows.append(
            _row(
                "landing_x_measured_inputs",
                "Landing distance, model fed with measured v0 and h",
                "m",
                R_m,
                R_m_sigma,
                "model with your measured launch speed and table height",
                m["landing_x"],
                uses_measured=True,
            )
        )

    res = CompareResponse(
        rows=rows,
        checks=_checks(pred, trials, m, rows),
        limitations=[Evidence(id=k, text=v) for k, v in {**SETUP_LIMITATIONS, **MODEL_ASSUMPTIONS}.items()],
        n_trials=len(trials),
    )
    res.candidates = [CandidateCause(**c) for c in candidate_causes(res)]
    return res


def _z(c: CombinedValue) -> float:
    return c.value / c.sigma if c.sigma > 0 else 0.0


def _checks(pred: Prediction, trials: list[FlightFit], m: dict[str, CombinedValue], rows) -> list[Check]:
    checks: list[Check] = []

    n = len(trials)
    g = m["g"]
    if n == 1:
        checks.append(Check(id="trials", status="flag", title="Single trial", detail=g.note))
    elif g.chi2_dof is not None and g.chi2_dof > 3:
        checks.append(Check(id="trials", status="flag", title="Trials disagree", detail=g.note))
    else:
        checks.append(Check(id="trials", status="ok", title=f"{n} trials", detail=g.note))

    vy = m["launch_vy"]
    if abs(_z(vy)) > MARGINAL_Z:
        checks.append(
            Check(
                id="launch_angle",
                status="flag",
                title="Launch not horizontal",
                detail=f"At the table edge the ball already moves vertically at {vy.value:+.3f} ± {vy.sigma:.3f} m/s "
                f"(the model assumes 0). That is a launch angle of about "
                f"{math.degrees(math.atan2(vy.value, m['v0'].value)):+.1f}°.",
            )
        )
    else:
        checks.append(
            Check(
                id="launch_angle",
                status="ok",
                title="Launch is horizontal",
                detail=f"Vertical speed at the table edge {vy.value:+.3f} ± {vy.sigma:.3f} m/s, consistent with 0.",
            )
        )

    ax = m["x_accel"]
    rolls = [t.camera_roll_deg for t in trials if t.camera_roll_deg]
    if rolls:
        # "Down" was taken from the ball's own fall, so this no longer tests the
        # horizontal motion: any leftover acceleration has been rotated away.
        checks.append(
            Check(
                id="horizontal_accel",
                status="info",
                title="Camera rotation corrected",
                detail=f"The camera was rotated by about {sum(rolls) / len(rolls):+.1f}° in {len(rolls)} of {n} trial(s). "
                "RealSim took \"down\" from the direction the ball falls, which also means this flight can't separately "
                "show a change in horizontal speed. Level the phone to test that.",
            )
        )
    elif abs(_z(ax)) > MARGINAL_Z:
        tilt = math.degrees(math.atan2(ax.value, g.value))
        checks.append(
            Check(
                id="horizontal_accel",
                status="flag",
                title="Horizontal speed changes in flight",
                detail=f"The horizontal motion accelerates at {ax.value:+.2f} ± {ax.sigma:.2f} m/s² (the model says 0). "
                f"A camera rotated by about {tilt:+.1f}° would produce this; so would air drag (always negative).",
            )
        )
    else:
        checks.append(
            Check(
                id="horizontal_accel",
                status="ok",
                title="Constant horizontal speed",
                detail=f"Horizontal acceleration {ax.value:+.2f} ± {ax.sigma:.2f} m/s², consistent with 0.",
            )
        )

    tilts = [t.camera_tilt_deg for t in trials if t.camera_tilt_deg]
    precision = max(t.camera_angle_precision_deg for t in trials)
    if tilts:
        tilt = sum(tilts) / len(tilts)
        checks.append(
            Check(
                id="camera_angle",
                status="flag" if tilt > MAX_GOOD_TILT_DEG else "info",
                title="Phone not side-on",
                detail=f"The phone was about {tilt:.0f}° off side-on (known to about ±{precision:.0f}°) in {len(tilts)} of {n} trial(s). "
                "RealSim rebuilt a side-on view and widened the uncertainty to match."
                + (" An angle this large is less reliable; film more squarely if you can." if tilt > MAX_GOOD_TILT_DEG else ""),
            )
        )
    elif precision:
        checks.append(
            Check(
                id="camera_angle",
                status="ok",
                title="Phone looks side-on",
                detail=f"The ball's path and size show no clear camera angle. One throw can only say this to within about ±{precision:.0f}°, "
                "and the uncertainty includes that.",
            )
        )

    r = sum(t.ball_radius_m for t in trials) / n
    offset = m["launch_height"].value - m["table_height"].value
    offset_sigma = math.hypot(m["launch_height"].sigma, m["table_height"].sigma)
    checks.append(
        Check(
            id="ball_radius_offset",
            status="info",
            title="Ball centre vs table top",
            detail=f"The tracked ball centre leaves the edge {offset * 100:.1f} ± {offset_sigma * 100:.1f} cm above the marked "
            f"table top; the ball's radius is about {r * 100:.1f} cm. The point-particle model starts at the table top.",
        )
    )

    # About 1 px of scatter is normal for real, compressed phone video; clean
    # synthetic video gives ~0.15 px.
    rms = max(t.residual_rms_px for t in trials)
    checks.append(
        Check(
            id="fit_quality",
            status="flag" if rms > MAX_GOOD_RMS_PX else "ok",
            title="Fit quality",
            detail=f"Tracked points lie on average {rms:.2f} px from the fitted parabola"
            + (" — more scatter than clean tracking gives (mis-detections, blur, rolling shutter)." if rms > MAX_GOOD_RMS_PX else "."),
        )
    )

    pts = min(t.n_points for t in trials)
    fps = min(t.fps for t in trials)
    checks.append(
        Check(
            id="frames",
            status="flag" if pts < MIN_GOOD_POINTS else "ok",
            title="Frames in flight",
            detail=f"{pts} in-flight frames at {fps:.0f} fps"
            + (" — few points for a precise fit." if pts < MIN_GOOD_POINTS else ".")
            + (" Filming at 60 fps or more would give more points." if fps < 50 else ""),
        )
    )

    rejected = sum(len(t.frames_rejected) for t in trials)
    if rejected:
        checks.append(
            Check(
                id="rejected_frames",
                status="info",
                title="Ignored frames",
                detail=f"{rejected} in-flight frame(s) were far off the fitted path and ignored as likely mis-detections.",
            )
        )

    budget: dict[str, float] = {}
    for t in trials:
        for k, v in t.g.budget.items():
            budget[k] = budget.get(k, 0.0) + v / n
    main = max(budget, key=budget.get)
    share = ", ".join(f"{k} ±{v:.3f}" for k, v in budget.items())
    checks.append(
        Check(
            id="uncertainty_source",
            status="info",
            title="Largest uncertainty",
            detail=f"g's uncertainty is dominated by {main} ({share} m/s² per trial)."
            + (
                " Filming squarely from further back, or more throws from the same spot, would reduce it."
                if main == "camera"
                else ""
                if main != "calibration"
                else " The scale comes from the ball's size; a ruler in the shot would reduce it."
                if all(t.scale_source == "ball" for t in trials)
                else " A longer ruler, marked carefully, would reduce it."
            ),
        )
    )

    ramp_rows = [row for row in rows if row.id.startswith("v0_")]
    if len(ramp_rows) == 2:
        best = min(ramp_rows, key=lambda row: abs(row.z))
        other = max(ramp_rows, key=lambda row: abs(row.z))
        checks.append(
            Check(
                id="ramp_model",
                status="info",
                title="Rolling vs sliding",
                detail=f"The measured launch speed is closer to the {best.quantity.split(', ')[1]} "
                f"({best.z:+.1f}σ) than to the {other.quantity.split(', ')[1]} ({other.z:+.1f}σ).",
            )
        )
    return checks
