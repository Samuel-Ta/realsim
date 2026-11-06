"""HTTP API. Glues the LLM reader, unit conversion and the physics model."""

import math
import os
from dataclasses import asdict, replace
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

import analysis
import comparison
import llm
import physics
import videos
from calibration import Calibration, origin_below_edge, rotate_points
from schemas import (
    AnswerResult,
    AskRequest,
    InvestigationResult,
    CompareRequest,
    CompareResponse,
    FlightFit,
    Health,
    Impact,
    MeasureRequest,
    MeasureResponse,
    ParsedProblem,
    ParseRequest,
    Point,
    ProblemSpec,
    RampSpeeds,
    SimulateRequest,
    SimulateResponse,
    ValueWithSigma,
    VideoInfo,
)
from tracking import ball_diameter_px, ball_hex, blob_area_at, color_from_sample, is_moving, static_background, track_ball
from units import to_si_acceleration, to_si_length, to_si_speed

app = FastAPI(title="RealSim")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("REALSIM_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


def resolve_problem(spec: ProblemSpec) -> ParsedProblem:
    """Convert the LLM's stated values to SI and derive v0 from a ramp if needed."""
    h = to_si_length(spec.table_height) if spec.table_height else None
    h_ramp = to_si_length(spec.ramp_height) if spec.ramp_height else None
    g = to_si_acceleration(spec.g) if spec.g else physics.G

    ramp_speeds = None
    if spec.launch_speed:
        v0 = to_si_speed(spec.launch_speed)
        source = "given"
    elif h_ramp is not None and h_ramp > 0:
        if spec.motion == "sliding":
            v0 = physics.ramp_launch_speed(h_ramp, g, model="sliding")
            source = "ramp_sliding"
        else:
            # A rolling ball, or unspecified motion: plot the rolling-sphere
            # speed (the realistic case for a ball) and, if unspecified, show both.
            v0 = physics.ramp_launch_speed(h_ramp, g, model="rolling_sphere")
            source = "ramp_rolling_sphere"
            if spec.motion == "unspecified":
                ramp_speeds = RampSpeeds(
                    rolling_sphere_m_s=v0,
                    sliding_m_s=physics.ramp_launch_speed(h_ramp, g, model="sliding"),
                    used="rolling_sphere",
                )
    else:
        v0 = None
        source = "missing"

    return ParsedProblem(
        spec=spec,
        table_height_m=h,
        launch_speed_m_s=v0,
        ramp_height_m=h_ramp,
        g_m_s2=g,
        g_assumed=spec.g is None,
        launch_speed_source=source,
        ramp_speeds=ramp_speeds,
    )


@app.get("/api/health")
def health() -> Health:
    detail = llm.status()
    return Health(llm_provider=llm.provider(), llm_configured=detail is None, llm_detail=detail)


@app.post("/api/parse")
def parse(req: ParseRequest) -> ParsedProblem:
    try:
        spec = llm.parse_problem(req.text)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    try:
        return resolve_problem(spec)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=f"The problem's values are not usable: {e}") from e


@app.post("/api/simulate")
def simulate(req: SimulateRequest) -> SimulateResponse:
    h, v0, g = req.table_height_m, req.launch_speed_m_s, req.g_m_s2
    t, x, y = physics.horizontal_launch_trajectory(h, v0, g, req.n_points)
    impact = physics.impact_velocity(h, v0, g)
    return SimulateResponse(
        t=t.tolist(),
        x=x.tolist(),
        y=y.tolist(),
        time_of_flight_s=physics.time_of_flight(h, g),
        range_m=physics.horizontal_range(h, v0, g),
        impact=Impact(
            vx_m_s=impact.vx,
            vy_m_s=impact.vy,
            speed_m_s=impact.speed,
            angle_deg=impact.angle_deg,
        ),
        equations=["x(t) = v0·t", "y(t) = h − ½·g·t²", "t_f = √(2h/g)", "R = v0·√(2h/g)"],
    )


# --- Video measurement ---------------------------------------------------------

LIMITATIONS = list(comparison.SETUP_LIMITATIONS.values())
BALL_SCALE_LIMITATIONS = [
    comparison.BALL_SCALE_LIMITATION if key == "ruler_in_plane" else text for key, text in comparison.SETUP_LIMITATIONS.items()
]


def _video_error(e: videos.VideoError) -> HTTPException:
    return HTTPException(status_code=404 if "unknown video" in str(e) else 422, detail=str(e))


@app.post("/api/videos")
def upload_video(file: UploadFile) -> VideoInfo:
    try:
        video_id = videos.save_upload(file.file, file.filename or "")
        return VideoInfo(**videos.info(video_id))
    except videos.VideoError as e:
        raise _video_error(e) from e


@app.post("/api/videos/sample")
def sample_video() -> VideoInfo:
    return VideoInfo(**videos.info(videos.create_sample()))


@app.get("/api/videos/{video_id}/frames/{index}.jpg")
def video_frame(video_id: str, index: int) -> Response:
    try:
        return Response(videos.frame_jpeg(video_id, index), media_type="image/jpeg")
    except videos.VideoError as e:
        raise _video_error(e) from e


def _xy(pt: Point) -> tuple[float, float]:
    return pt.x, pt.y


def _none_if_nan(values) -> list[float | None]:
    return [None if math.isnan(v) else float(v) for v in values]


@app.post("/api/videos/{video_id}/measure")
def measure(video_id: str, req: MeasureRequest) -> MeasureResponse:
    """Track the ball and convert its path to metres. Uses only the video and
    the student's marks; nothing from the prediction."""
    try:
        frame = videos.read_frame(video_id, req.frame_index)
        color = color_from_sample(frame, _xy(req.ball))
        background = static_background(videos.path_for(video_id))
        if background is not None and not is_moving(frame, background, _xy(req.ball)):
            raise ValueError(
                "The ball mark is on something that doesn't move during the video. "
                "Click the middle of the ball in a frame where it is moving."
            )
        origin = origin_below_edge(_xy(req.table_edge), _xy(req.floor))
        track = track_ball(
            videos.path_for(video_id),
            color,
            background=background,
            ref_area=blob_area_at(frame, color, _xy(req.ball)),
            seed=(req.frame_index, _xy(req.ball)),
        )
        if track.found.sum() < 3:
            raise ValueError(
                "The ball was found in fewer than 3 frames. Check the ball mark and that the ball stands out from the background."
            )
        if req.ball_diameter_m is not None:
            size_px, size_sigma = ball_diameter_px(videos.path_for(video_id), color, track)
            cal = Calibration.from_ball(
                size_px,
                size_sigma,
                req.ball_diameter_m,
                origin,
                diameter_sigma_m=req.ball_diameter_sigma_m,
                click_sigma_px=req.click_sigma_px,
            )
        else:
            cal = Calibration.from_ruler(
                _xy(req.ruler_a),
                _xy(req.ruler_b),
                req.ruler_length_m,
                origin,
                length_sigma_m=req.ruler_sigma_m,
                click_sigma_px=req.click_sigma_px,
            )
    except videos.VideoError as e:
        raise _video_error(e) from e
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    scale_source = "ball" if req.ball_diameter_m is not None else "ruler"
    x, y = cal.to_world(track.x_px, track.y_px)
    # Measure distances in the direction the ball travels, so a throw filmed
    # from the other side (moving right to left) works the same way.
    direction_notes = []
    direction = analysis.travel_direction(x)
    if direction < 0:
        direction_notes.append("The ball moves right to left in this video; distances are measured from the table edge in that direction.")
    radius_m = (
        req.ball_diameter_m / 2 if req.ball_diameter_m is not None else analysis.ball_radius_from_area(track.area_px, cal.m_per_px)
    )

    # A rotated phone: the ball's own fall shows which way is down. Only the
    # metres are corrected; x_px and y_px stay as tracked, for the overlay on the video.
    edge, floor = _xy(req.table_edge), _xy(req.floor)
    roll, roll_sigma = 0.0, 0.0
    try:
        flight = analysis.flight_indices(direction * x, y, radius_m)
        measured_roll, measured_sigma = analysis.camera_roll(track.t, track.x_px, track.y_px, flight)
    except analysis.AnalysisError:
        measured_roll, measured_sigma = 0.0, math.inf
    if analysis.roll_is_real(measured_roll, measured_sigma):
        roll, roll_sigma = measured_roll, measured_sigma
        centre = (track.width / 2, track.height / 2)
        rx, ry = rotate_points(track.x_px, track.y_px, roll, centre)
        (ex, fx), (ey, fy) = rotate_points(np.array([edge[0], floor[0]]), np.array([edge[1], floor[1]]), roll, centre)
        edge, floor = (float(ex), float(ey)), (float(fx), float(fy))
        origin = origin_below_edge(edge, floor)
        cal = replace(cal, origin_px=origin)
        x, y = cal.to_world(rx, ry)
        direction_notes.append(
            f"The camera was rotated by about {math.degrees(roll):+.1f}°. RealSim corrected this using the direction the ball falls."
        )
    if direction < 0:
        x = -x
    h, h_sigma = cal.length_m(edge, origin)
    table_height = ValueWithSigma(value=h, sigma=h_sigma)

    fit, fit_error = None, None
    try:
        f = analysis.fit_flight(
            track.t,
            x,
            y,
            cal.m_per_px,
            cal.scale_rel_sigma,
            origin_sigma_m=cal.click_sigma_px * cal.m_per_px,
            ball_radius_m=radius_m,
            roll_sigma_rad=roll_sigma,
        )
        fit = FlightFit(
            **{**asdict(f), "notes": track.notes + direction_notes + f.notes},
            camera_roll_deg=math.degrees(roll),
            camera_roll_sigma_deg=math.degrees(roll_sigma),
            scale_source=scale_source,
            table_height_m=table_height,
            scale_rel_sigma=cal.scale_rel_sigma,
            fps=track.fps,
        )
    except analysis.AnalysisError as e:
        fit_error = str(e)
        found, total = int(track.found.sum()), len(track.t)
        if found < 0.6 * total:
            fit_error += (
                f" Note: the ball was found in only {found} of {total} frames, so the colour taken from the ball mark "
                "may not match the ball well. Redo the ball mark on the middle of the ball."
            )

    return MeasureResponse(
        frames_total=len(track.t),
        frames_found=int(track.found.sum()),
        fps=track.fps,
        t=track.t.tolist(),
        x_m=_none_if_nan(x),
        y_m=_none_if_nan(y),
        x_px=_none_if_nan(track.x_px),
        y_px=_none_if_nan(track.y_px),
        m_per_px=cal.m_per_px,
        scale_rel_sigma=cal.scale_rel_sigma,
        table_height_m=table_height,
        color_hsv={"lower": list(color.lower), "upper": list(color.upper)},
        limitations=LIMITATIONS if scale_source == "ruler" else BALL_SCALE_LIMITATIONS,
        fit=fit,
        fit_error=fit_error,
        ball_rgb=ball_hex(frame, _xy(req.ball)),
    )


@app.post("/api/compare")
def compare(req: CompareRequest) -> CompareResponse:
    """Line up the prediction with one or more measured trials."""
    return comparison.compare(req.prediction, req.trials)


def _llm_http_error(e: llm.LLMError) -> HTTPException:
    return HTTPException(status_code=503 if isinstance(e, llm.LLMNotConfigured) else 502, detail=str(e))


@app.post("/api/investigate")
def investigate(req: CompareRequest) -> InvestigationResult:
    """AI explanation of the gap, from the comparison's evidence only."""
    try:
        return llm.investigate(comparison.compare(req.prediction, req.trials))
    except llm.LLMError as e:
        raise _llm_http_error(e) from e


@app.post("/api/investigate/ask")
def ask(req: AskRequest) -> AnswerResult:
    """Follow-up question about the same evidence."""
    comp = comparison.compare(req.compare.prediction, req.compare.trials)
    try:
        return llm.answer_question(comp, req.investigation, req.history, req.question)
    except llm.LLMError as e:
        raise _llm_http_error(e) from e


# The built frontend, if present (deployment: one service serves app and API).
# Mounted last so every /api route above takes precedence.
_FRONTEND = Path(os.getenv("REALSIM_FRONTEND_DIR", Path(__file__).parent.parent / "frontend" / "dist"))
if (_FRONTEND / "index.html").exists():
    app.mount("/", StaticFiles(directory=_FRONTEND, html=True), name="frontend")
