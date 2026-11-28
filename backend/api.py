"""HTTP API. Glues the LLM reader, unit conversion and the physics model."""

import math
import os
import re
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ValidationError
from pydantic import Field as PydField

import analysis
import buddy
import comparison
import builder
import director
import explain
import llm
import mystery
import physics
import realism
import remember
import tts
import voice_gemini
import videos
from calibration import Calibration, origin_below_edge, rotate_points
from families import registry
from camera import SideOnView, estimate_tilt
from schemas import (
    QA,
    BallSuggestion,
    BuddyAnswer,
    BuddyRequest,
    BuddyStep,
    MysteryCase,
    MysteryReveal,
    RevealRequest,
    Suspect,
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
from tracking import MOTION_ONLY, ball_diameters_px, choose_tracking, find_moving_ball, ball_hex, blob_area_at, color_from_sample, is_moving, static_background, track_ball, typical_size
from units import to_si_acceleration, to_si_length, to_si_speed

@asynccontextmanager
async def _lifespan(_app):
    from curriculum.capabilities import warm_up

    warm_up()  # verifies every formula in the background (about 15 s), for the curriculum dashboard
    yield


app = FastAPI(title="RealSim", lifespan=_lifespan)
tts.warm()  # load the narrator voice in the background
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


class SpeakRequest(BaseModel):
    text: str = PydField(min_length=1, max_length=600)


@app.post("/api/tts")
def speak(req: SpeakRequest):
    """The tutor's line as natural speech (Piper, offline). 503 when the voice isn't set up: the
    browser then falls back to its own voice."""
    try:
        wav = tts.speak_wav(req.text)
    except tts.Unavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "public, max-age=86400"})


class FilmVoiceRequest(BaseModel):
    lines: list[str] = PydField(min_length=1, max_length=60)
    mode: str = PydField(default="cached", pattern="^(cached|now|spare)$")


@app.post("/api/voice/film")
def film_voice(req: FilmVoiceRequest) -> dict:
    """Dr. Toby's Gemini voice for a whole film: a clip per line, made in one request and kept. "cached" only looks;
    "now" voices the missing lines (someone is waiting); "spare" does so only while the day's spare requests last.
    voice is "piper" when any line has no clip: the player then uses Piper for the whole film."""
    return voice_gemini.film([t[:600] for t in req.lines], req.mode)


@app.get("/api/voice/clip/{name}")
def film_voice_clip(name: str):
    p = voice_gemini.clip_path(name.removesuffix(".wav"))
    if p is None:
        raise HTTPException(status_code=404, detail="No such clip.")
    return Response(content=p.read_bytes(), media_type="audio/wav", headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.get("/api/voice/status")
def film_voice_status(probe: bool = False) -> dict:
    """Is Gemini's voice on, how many of today's requests are used, and (probe=1) which voice models this key can use.
    Never makes a voice request."""
    return voice_gemini.status(probe)


@app.post("/api/explain")
def explain_question(req: explain.ExplainRequest) -> explain.ExplainResponse:
    """A "why" question answered with one of RealSim's explainer films, cut and re-narrated for it. The AI
    chooses the film and words the lines; code checks every line (no numbers, story order, short). Without an AI
    the film is chosen by its keywords."""
    films = ",".join(sorted(f.id for f in req.films))
    if (kept := remember.get("explain", req.question, films)) is not None:
        if "none" in kept:
            raise HTTPException(status_code=422, detail=kept["none"])
        return explain.ExplainResponse.model_validate(kept)
    try:
        out = explain.plan(req)
    except explain.NotSure as e:
        remember.put("explain", req.question, {"none": str(e)}, films)
        raise HTTPException(status_code=422, detail=str(e))
    if out.source == "ai":  # the same question gets the same film (and its saved voice) next time
        remember.put("explain", req.question, out.model_dump(), films)
    return out


@app.post("/api/answer")
def answer_question(req: explain.AnswerRequest) -> explain.WordAnswer:
    """A "why" or "how" question no film covers: Dr. Toby answers in a few plain sentences, with no numbers in
    them (code removes any sentence with a digit or a unit), and names the closest experiment to try."""
    if (kept := remember.get("answer", req.question)) is not None:
        return explain.WordAnswer.model_validate(kept)
    out = explain.answer_in_words(req)
    if out.source == "ai":
        remember.put("answer", req.question, out.model_dump())
    return out


@app.post("/api/build")
def build_film(req: builder.BuildRequest) -> builder.BuiltFilm:
    """A question no ready-made film answers, built into a new film from a template ("same experiment, different
    worlds"). Code reads the question; the AI may only choose which of four experiments, when the question doesn't say.
    The worlds engine computes and checks every number, and the lines are fixed templates filled with them."""
    try:
        return builder.build(req)
    except builder.NoTemplate as e:
        raise HTTPException(status_code=422, detail=str(e))


@app.post("/api/direct")
def direct_film(req: director.DirectRequest) -> director.DirectedFilm:
    """Any "why" or "how" question no template fits, made into a 3D film: the topic is looked up on Wikipedia, the AI
    plans props and shots from RealSim's 3D kit (no code, no numbers), code checks the plan, and free 3D models are
    fetched for the props when a Poly Pizza key is set."""
    if (kept := remember.get("direct", req.question)) is not None:
        return director.DirectedFilm.model_validate(kept)
    try:
        film = director.direct(req)
    except director.CantDirect as e:
        raise HTTPException(status_code=422, detail=str(e))
    if film.ai == "gemini":  # only a film Gemini planned is kept; a local-model stand-in is made fresh next time
        remember.put("direct", req.question, film.model_dump())
    return film


@app.get("/api/direct/status")
def direct_status(probe: bool = False, model: str | None = None, wiki: str | None = None, poly: str | None = None) -> dict:
    """Whether the film director's AI (Gemini, free tier) is set up and answering (probe=true sends a tiny request,
    to `model` if given); wiki=<question> shows which Wikipedia article the director would use."""
    if poly:
        found = director.find_model(poly)
        return {"key": bool(os.getenv("POLYPIZZA_KEY", "").strip()), "model": found, "error": director.POLY_ERROR[-1:]}
    if wiki:
        import time

        t0 = time.monotonic()
        found = director.wikipedia(wiki)
        return {"wiki": found[0].model_dump() if found else None, "chars": len(found[1]) if found else 0, "s": round(time.monotonic() - t0, 1), "error": director.WIKI_ERROR[-1:]}
    return director.gemini_status(probe, model)


@app.get("/api/real/{group}/{name}")
def real_surface(group: str, name: str) -> Response:
    """A photographic texture for the scenes (the oak desk, the planets), downloaded once and kept. 404 when it can't be
    had: the scene then keeps its painted look."""
    p = realism.fetch(f"{group}/{name}")
    if p is None:
        raise HTTPException(status_code=404, detail="Not available.")
    return Response(content=p.read_bytes(), media_type="image/jpeg", headers={"Cache-Control": "public, max-age=604800"})


@app.get("/api/assets/{name}")
def asset(name: str) -> Response:
    """A cached 3D model for a directed film's prop."""
    p = director.asset_path(name)
    if p is None:
        raise HTTPException(status_code=404, detail="no such model")
    return Response(content=p.read_bytes(), media_type="model/gltf-binary", headers={"Cache-Control": "public, max-age=604800"})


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


@dataclass
class _View:
    """The path in metres, after undoing the camera."""

    x: np.ndarray
    y: np.ndarray
    cal: Calibration
    table_height: ValueWithSigma
    roll: float
    roll_sigma: float
    notes: list[str]
    world_to_px: list[list[float]]


def _world_path(req: MeasureRequest, track, size_px, pq: tuple[float, float], flight, direction: int) -> _View:
    """Pixels -> metres through one candidate camera: side-on view, then rotation, then scale."""
    notes: list[str] = []
    view = SideOnView.from_pq(pq[0], pq[1], track.width, track.height)
    edge, floor = _xy(req.table_edge), _xy(req.floor)
    # In the side-on view... (level camera: all of this leaves the points as they are)
    u, v = view.apply(track.x_px, track.y_px)
    e, f = view.apply(*edge), view.apply(*floor)
    # ...the ball's own fall shows which way is down.
    centre = view.centre
    measured, measured_sigma = (0.0, math.inf) if flight is None else analysis.camera_roll(track.t, u, v, flight)
    roll, roll_sigma = 0.0, 0.0
    if analysis.roll_is_real(measured, measured_sigma):
        roll, roll_sigma = measured, measured_sigma
        u, v = rotate_points(u, v, roll, centre)
        e, f = rotate_points(e[0], e[1], roll, centre), rotate_points(f[0], f[1], roll, centre)
    edge2 = (float(np.ravel(e[0])[0]), float(np.ravel(e[1])[0]))
    floor2 = (float(np.ravel(f[0])[0]), float(np.ravel(f[1])[0]))
    origin = origin_below_edge(edge2, floor2)

    if req.ball_diameter_m is not None:
        # Use the sizes along the flight: that's where the scale is needed.
        frames = flight if flight is not None and len(flight) >= 3 else np.flatnonzero(track.found)
        seen = view.size_in_view(size_px[frames], track.x_px[frames], track.y_px[frames])
        typical, typical_sigma = typical_size(seen)
        cal = Calibration.from_ball(
            typical,
            typical_sigma,
            req.ball_diameter_m,
            origin,
            diameter_sigma_m=req.ball_diameter_sigma_m,
            click_sigma_px=req.click_sigma_px,
        )
    else:
        a, b = view.apply(*_xy(req.ruler_a)), view.apply(*_xy(req.ruler_b))
        a, b = rotate_points(a[0], a[1], roll, centre), rotate_points(b[0], b[1], roll, centre)
        cal = Calibration.from_ruler(
            (float(a[0][0]), float(a[1][0])),
            (float(b[0][0]), float(b[1][0])),
            req.ruler_length_m,
            origin,
            length_sigma_m=req.ruler_sigma_m,
            click_sigma_px=req.click_sigma_px,
        )
    x, y = cal.to_world(u, v)
    h, h_sigma = cal.length_m(edge2, origin)
    if roll:
        notes.append(f"The camera was rotated by about {math.degrees(roll):+.1f}°. RealSim corrected this using the direction the ball falls.")
    # The whole chain as one matrix: pixels -> side-on view -> rotation -> metres. Its inverse
    # draws anything given in metres onto the real footage.
    cr, sr = math.cos(roll), math.sin(roll)
    cx, cy = centre
    rot = np.array([[cr, -sr, cx - cr * cx + sr * cy], [sr, cr, cy - sr * cx - cr * cy], [0.0, 0.0, 1.0]])
    s, (ox, oy) = cal.m_per_px, cal.origin_px
    to_metres = np.array([[direction * s, 0.0, -direction * s * ox], [0.0, -s, s * oy], [0.0, 0.0, 1.0]])
    world_to_px = np.linalg.inv(to_metres @ rot @ view.matrix())
    return _View(
        direction * x, y, cal, ValueWithSigma(value=h, sigma=h_sigma), roll, roll_sigma, notes, (world_to_px / world_to_px[2, 2]).tolist()
    )


def _fit_view(track, view: _View, req: MeasureRequest) -> analysis.FlightFit:
    radius = req.ball_diameter_m / 2 if req.ball_diameter_m is not None else analysis.ball_radius_from_area(track.area_px, view.cal.m_per_px)
    return analysis.fit_flight(
        track.t,
        view.x,
        view.y,
        view.cal.m_per_px,
        view.cal.scale_rel_sigma,
        origin_sigma_m=view.cal.click_sigma_px * view.cal.m_per_px,
        ball_radius_m=radius,
        roll_sigma_rad=view.roll_sigma,
    )


def _fit_camera_and_flight(req: MeasureRequest, track, size_px, cal0: Calibration):
    """Find the camera's angle, undo it, and fit the flight: (fit or None, error or None, view).

    The order matters: perspective bends the path in a way that looks like a
    rotation, so rotation can only be measured in the side-on view.
    """
    x0, y0 = cal0.to_world(track.x_px, track.y_px)
    direction = analysis.travel_direction(x0)
    notes = []
    if direction < 0:
        notes.append("The ball moves right to left in this video; distances are measured from the table edge in that direction.")
    radius0 = req.ball_diameter_m / 2 if req.ball_diameter_m is not None else analysis.ball_radius_from_area(track.area_px, cal0.m_per_px)
    try:
        flight = analysis.flight_indices(direction * x0, y0, radius0, track.t)
    except analysis.AnalysisError:
        flight = None
    usable = flight is not None and len(flight) >= analysis.MIN_FLIGHT_POINTS

    tilt = None
    if usable:
        tilt = estimate_tilt(
            track.t[flight], track.x_px[flight], track.y_px[flight], track.width, track.height, track.x_px, track.y_px, size_px
        )
    pq = (tilt.p, tilt.q) if tilt is not None and tilt.detected else (0.0, 0.0)
    corrected = pq != (0.0, 0.0)
    view = _world_path(req, track, size_px, pq, flight if usable else None, direction)
    if corrected:
        notes.append(
            f"The phone was about {tilt.degrees:.0f}° off side-on (known to about ±{tilt.precision_degrees():.0f}°). "
            "RealSim rebuilt a side-on view from the ball's path and size, and widened the uncertainty to match."
        )
    try:
        f = _fit_view(track, view, req)
    except analysis.AnalysisError as e:
        return None, str(e), view

    # How much the results move if the angle is off by its own uncertainty. This
    # applies even when no tilt was detected: a level-looking phone is only known
    # to be level to within this.
    if tilt is not None:
        shifted = []
        for dp, dq in ((tilt.p_sigma, 0.0), (0.0, tilt.q_sigma)):
            try:
                shifted.append(_fit_view(track, _world_path(req, track, size_px, (pq[0] + dp, pq[1] + dq), flight, direction), req))
            except analysis.AnalysisError:
                continue
        f = analysis.widen_for_camera(f, shifted)

    return (
        FlightFit(
            **{**asdict(f), "notes": track.notes + notes + view.notes + f.notes},
            camera_roll_deg=math.degrees(view.roll),
            camera_roll_sigma_deg=math.degrees(view.roll_sigma),
            camera_tilt_deg=tilt.degrees if corrected else 0.0,
            camera_angle_precision_deg=tilt.precision_degrees() if tilt is not None else 0.0,
            scale_source="ball" if req.ball_diameter_m is not None else "ruler",
            world_to_px=view.world_to_px,
            table_height_m=view.table_height,
            scale_rel_sigma=view.cal.scale_rel_sigma,
            fps=track.fps,
        ),
        None,
        view,
    )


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
        if color == MOTION_ONLY and (background is None or not is_moving(frame, background, _xy(req.ball))):
            raise ValueError("Click the middle of the ball in a frame where it is moving.")
        color = choose_tracking(frame, color, _xy(req.ball), background)
        origin = origin_below_edge(_xy(req.table_edge), _xy(req.floor))
        track = track_ball(
            videos.path_for(video_id),
            color,
            background=background,
            ref_area=blob_area_at(frame, color, _xy(req.ball), background),
            seed=(req.frame_index, _xy(req.ball)),
        )
        if req.capture_fps is not None:
            # Slow-motion files often state the playback rate, not the recording rate.
            track.notes.append(f"Time uses the recording rate you gave, {req.capture_fps:g} fps; the file says {track.fps:g} fps.")
            track.t = np.arange(len(track.t)) / req.capture_fps
            track.fps = req.capture_fps
        if track.found.sum() < 3:
            raise ValueError(
                "The ball was found in fewer than 3 frames. Check the ball mark and that the ball stands out from the background."
            )
        size_px = ball_diameters_px(videos.path_for(video_id), color, track)
        if req.ball_diameter_m is not None:
            typical, typical_sigma = typical_size(size_px)
            cal = Calibration.from_ball(
                typical,
                typical_sigma,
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

    fit, fit_error, view = _fit_camera_and_flight(req, track, size_px, cal)
    if fit is None:
        found, total = int(track.found.sum()), len(track.t)
        if found < 0.6 * total:
            fit_error += (
                f" Note: the ball was found in only {found} of {total} frames, so the colour taken from the ball mark "
                "may not match the ball well. Redo the ball mark on the middle of the ball."
            )
    scale_source = "ball" if req.ball_diameter_m is not None else "ruler"
    x, y, cal, table_height = view.x, view.y, view.cal, view.table_height

    return MeasureResponse(
        frames_total=len(track.t),
        width=track.width,
        height=track.height,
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


# --- Mystery experiments -------------------------------------------------------


@app.post("/api/mystery")
def start_mystery() -> MysteryCase:
    """A synthetic experiment that may hide one thing the problem doesn't say."""
    video_id, told = mystery.create()
    return MysteryCase(
        video=VideoInfo(**videos.info(video_id)),
        suspects=[Suspect(id=c.id, title=c.title) for c in mystery.CASES],
        **told,
    )


@app.post("/api/mystery/{video_id}/reveal")
def reveal_mystery(video_id: str, req: RevealRequest) -> MysteryReveal:
    try:
        videos.path_for(video_id)
        return MysteryReveal(**mystery.reveal(video_id, req.guess))
    except videos.VideoError as e:
        raise _video_error(e) from e
    except mystery.MysteryError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


# --- Buddy ---------------------------------------------------------------------


def _buddy_trial(req: BuddyRequest) -> FlightFit:
    try:
        return req.compare.trials[req.trial]
    except IndexError as e:
        raise HTTPException(status_code=422, detail="that trial doesn't exist") from e


@app.post("/api/buddy/tour")
def buddy_tour(req: BuddyRequest) -> BuddyAnswer:
    """A walk through the measurement, built by code: instant, no AI needed."""
    comp = comparison.compare(req.compare.prediction, req.compare.trials)
    return BuddyAnswer(steps=buddy.tour(comp, _buddy_trial(req)), source="code")


@app.post("/api/buddy/ask")
def buddy_ask(req: BuddyRequest) -> BuddyAnswer:
    """The AI answers a question by speaking and drawing. Falls back to the walk-through if it can't."""
    comp = comparison.compare(req.compare.prediction, req.compare.trials)
    fit = _buddy_trial(req)
    if not req.question.strip():
        raise HTTPException(status_code=422, detail="ask a question first")
    try:
        steps, guards = llm.buddy(comp, req.question, req.history)
    except llm.LLMError:
        steps, guards = [], []
    if not steps:
        lead = BuddyStep(say="I can't answer that with the AI right now, so here's what your measurement shows.", action="say")
        return BuddyAnswer(steps=[lead, *buddy.tour(comp, fit)], source="code_ai_unavailable", guards=guards)
    return BuddyAnswer(steps=steps, source="ai", guards=guards)


@app.post("/api/videos/{video_id}/frames/prepare")
def prepare_frames(video_id: str, first: int, last: int, stride: int = 1) -> dict[str, int]:
    """Decode a run of frames in one pass, so a replay's frames can be fetched at once."""
    if last - first > 5000 or stride < 1:
        raise HTTPException(status_code=422, detail="that's too many frames")
    try:
        return {"frames": videos.prepare_frames(video_id, first, last, stride)}
    except videos.VideoError as e:
        raise _video_error(e) from e


@app.get("/api/videos/{video_id}/suggest-ball")
def suggest_ball(video_id: str) -> BallSuggestion | None:
    """Where the ball looks to be, to point the student at it. None if nothing ball-like moves."""
    try:
        found = find_moving_ball(videos.path_for(video_id))
    except videos.VideoError as e:
        raise _video_error(e) from e
    return BallSuggestion(frame_index=found[0], x=found[1], y=found[2]) if found else None


# --- RealSim 2: any family, solved by the physics engine ------------------------


class SolveRequest(BaseModel):
    family: str
    params: dict = PydField(default_factory=dict)
    version: int = 0  # echoed back, so the client can drop answers to older requests
    previous: dict | None = None  # the last params, for the ghost comparison card


class ProblemRequest(BaseModel):
    text: str = PydField(min_length=1, max_length=2000)


def _family(name: str):
    try:
        return registry.get(name)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


def _params(fam, raw: dict):
    try:
        return fam.params.model_validate(raw)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(x) for x in first["loc"])
        raise HTTPException(status_code=422, detail=f"{where}: {first['msg']}" if where else first["msg"]) from e


@app.get("/api/families")
def families() -> list[dict]:
    return registry.describe()


@app.post("/api/solve")
def solve_family(req: SolveRequest) -> dict:
    """Physics engine only: parameters in, a full scene graph (with lesson and checks) out."""
    fam = _family(req.family)
    params = _params(fam, req.params)
    scene = fam.solve(params)
    card = None
    if req.previous is not None:
        try:
            prev = fam.params.model_validate(req.previous)
        except ValidationError:
            prev = None
        if prev is not None and prev != params:
            card = fam.compare(prev, fam.solve(prev), params, scene)
    return {
        "version": req.version,
        "family": fam.name,
        "params": params.model_dump(),
        "scene": scene.model_dump(mode="json"),
        "comparison": card,
    }


@app.post("/api/problem")
def read_and_solve(req: ProblemRequest) -> dict:
    """The problem reader picks a family and reads its values (checked against the text); the engine solves it. A problem
    read before is answered from what was saved (the reader is a small local model and takes a while)."""
    if (kept := remember.get("problem", req.text)) is not None:
        return kept
    out = _read_and_solve(req)
    if out.get("supported"):
        from fastapi.encoders import jsonable_encoder

        remember.put("problem", req.text, jsonable_encoder(out))
    return out


def _read_and_solve(req: ProblemRequest) -> dict:
    from formulas.reader import read_and_solve as read_numerical
    from teaching.plan import learning_plan

    try:
        read = llm.read_problem(req.text)
    except (llm.LLMNotConfigured, llm.LLMError) as e:
        # the AI reader is unavailable: numerical problems can still be read and solved deterministically
        reading = read_numerical(req.text)
        if reading is not None:
            return _formula_answer(req.text, reading, "Worked out with equations (the AI reader is unavailable).", llm.question_type(req.text, "numerical"), "")
        status = 503 if isinstance(e, llm.LLMNotConfigured) else 502
        raise HTTPException(status_code=status, detail=str(e)) from e
    if read.family in ("unsupported", "topic"):
        # the equations engine reads the problem itself; the AI's topic is only a vote
        reading = read_numerical(req.text, vote=read.topic) if re.search(r"\d", req.text) else None
        if reading is not None:
            return _formula_answer(req.text, reading, read.reason, read.question_type, read.belief)
        reason = read.reason if read.family == "unsupported" else (
            "RealSim recognised the topic but couldn't find a value it needs or what the question asks for. "
            "Try stating every value with its unit and asking for one quantity."
        )
        return {"supported": False, "reason": reason, "families": registry.describe()}
    fam = registry.get(read.family)
    try:
        params, given, assumed = fam.from_spec(read.spec)
    except (ValidationError, ValueError) as e:
        raise HTTPException(status_code=422, detail=f"The problem's values don't fit together: {e}") from e
    scene = fam.solve(params)
    return {
        "supported": True,
        "family": fam.name,
        "reason": read.reason,
        "params": params.model_dump(),
        "from_problem": given,
        "assumed": assumed,
        "dropped": read.dropped,
        "analysis": {
            "subject": "physics",
            "topic": fam.title,
            "question_type": read.question_type,
            "belief": read.belief,
            "reason": read.reason,
            "assumptions": scene.educational.assumptions,
        },
        "plan": learning_plan(read.question_type, scene, bool(fam.fields)),
        "scene": scene.model_dump(mode="json"),
    }



def _formula_answer(text: str, reading, reason: str, question_type: str, belief: str) -> dict:
    """A numerical problem worked out with equations: the reading, the topic, the solution and the plan."""
    from curriculum.model import load
    from teaching.plan import formula_plan

    branches = load()
    chapter = next(c for b in branches for c in b.chapters if c.id == reading.topic)
    branch = next(b for b in branches if reading.topic.startswith(b.id + "."))
    sol = reading.solution
    return {
        "supported": True,
        "kind": "formula",
        "reason": reason,
        "topic": {"chapter": chapter.id, "chapter_title": chapter.title, "branch": branch.id, "branch_title": branch.title, "sections": [s.id for s in chapter.sections]},
        "reading": reading.notes,
        "dropped": [],
        "analysis": {
            "subject": "physics",
            "topic": f"{branch.title} · {chapter.title}",
            "question_type": question_type,
            "belief": belief,
            "reason": reason,
            "assumptions": sol.assumptions,
        },
        "plan": formula_plan(sol),
        "solution": sol.dump(),
        "quantities": topic_quantities(chapter.id),
    }


def topic_quantities(topic: str) -> list[dict]:
    """Every quantity a topic's formulas use: what the student may assign a value to, or ask for."""
    from formulas.library import in_section
    from quantities.vocabulary import QUANTITIES

    qids = sorted({q for f in in_section(topic) for q in f.vars.values()}, key=lambda q: QUANTITIES[q].name)
    return [{"id": q, "name": QUANTITIES[q].name, "tex": QUANTITIES[q].tex, "unit": QUANTITIES[q].unit, "dim": str(QUANTITIES[q].dim)} for q in qids]


@app.get("/api/topics/{topic}/quantities")
def topic_quantities_endpoint(topic: str) -> list[dict]:
    out = topic_quantities(topic)
    if not out:
        raise HTTPException(status_code=404, detail=f"no equations for {topic!r} yet")
    return out


@app.get("/api/curriculum")
def curriculum() -> dict:
    """Every branch, chapter and section, with what RealSim can do for each (computed, not declared)."""
    from curriculum.capabilities import STATUSES, CAPABILITIES, summary, tree

    return {"statuses": STATUSES, "capabilities": CAPABILITIES, "summary": summary(), "branches": tree()}


@app.get("/api/curriculum/section/{section_id}")
def curriculum_section(section_id: str) -> dict:
    from curriculum.capabilities import _family_sections, section_status, verification
    from curriculum.concepts import explanations
    from curriculum.model import load
    from formulas.library import in_section
    from quantities.constants import CONSTANTS
    from quantities.vocabulary import QUANTITIES

    for b in load():
        for c in b.chapters:
            for s in c.sections:
                if s.id != section_id:
                    continue
                st = section_status(s.id, _family_sections())
                ver = verification()
                formulas = [
                    {
                        "id": f.id, "title": f.title, "tex": f.tex, "kind": f.kind, "assumptions": list(f.assumptions), "validity": list(f.validity), "note": f.note,
                        "variables": [{"symbol": sym, "quantity": q, "name": QUANTITIES[q].name, "tex": QUANTITIES[q].tex, "unit": QUANTITIES[q].unit} for sym, q in f.vars.items()],
                        "constants": [{"symbol": k, "name": CONSTANTS[k].name, "tex": CONSTANTS[k].tex, "value": CONSTANTS[k].value, "unit": CONSTANTS[k].unit} for k in f.constants_used],
                        "examples": [{"given": {f.vars[k]: list(v) for k, v in e.given.items()}, "find": f.vars[e.find], "expect": list(e.expect), "source": e.source} for e in f.examples],
                        "verified": ver[f.id]["ok"], "dimensions": ver[f.id]["dimension"],
                    }
                    for f in in_section(s.id)
                ]
                return {
                    "id": s.id, "title": s.title, "level": s.level, "concepts": s.concepts, "sim_idea": s.sim_idea,
                    "branch": {"id": b.id, "title": b.title}, "chapter": {"id": c.id, "title": c.title},
                    "status": st.status, "capabilities": st.capabilities, "families": st.families, "formulas": formulas,
                    "explanation": explanations().get(s.id),
                }
    raise HTTPException(status_code=404, detail=f"no section {section_id!r}")


class PracticeRequest(BaseModel):
    topic: str = PydField(min_length=1, max_length=200)  # a section, chapter or branch id
    count: int = PydField(default=5, ge=1, le=20)
    seed: int | None = None


@app.post("/api/practice/generate")
def practice_generate(req: PracticeRequest) -> dict:
    """Practice questions with fresh numbers, generated by code from the topic's validated formulas."""
    from practice.generator import generate

    questions = generate(req.topic, req.count, req.seed)  # empty when the topic has no validated equations yet
    return {"topic": req.topic, "questions": [q.dump() for q in questions]}


class PracticeAnswer(BaseModel):
    formula: str
    target: str
    givens: list[dict] = PydField(default_factory=list)  # [{symbol, value, unit}], as the question gave them
    value: float
    unit: str = PydField(default="", max_length=40)
    reveal: bool = False  # include the worked solution even if the answer is wrong
    answer_unit: str = PydField(default="", max_length=40)  # the unit the question asked for, to show the answer in


@app.post("/api/practice/check")
def practice_check(req: PracticeAnswer) -> dict:
    """Mark an answer: units, a 1% tolerance, a diagnosis of the usual slips, and the worked solution on request."""
    from formulas.core import FormulaError
    from practice.generator import mark

    try:
        return mark(req.formula, req.target, req.givens, req.value, req.unit, req.reveal, req.answer_unit)
    except (FormulaError, KeyError, ValueError, TypeError) as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@app.get("/api/textbook/ethiopia")
def textbook_ethiopia():
    """Ethiopian textbook figures recreated as RealSim labs (with permission)."""
    from curriculum.ethiopia import catalogue

    return catalogue()


@app.get("/api/engines")
def engines_list() -> list[dict]:
    """The specialized 2D engines (optics, circuits, fields, pendulum, waves, orbits, gas) and their inputs."""
    from engines.registry import describe

    return describe()


@app.post("/api/engines/{name}/run")
def engines_run(name: str, params: dict) -> dict:
    """Run one engine: its physics, its checks and the figure to draw. No language model involved."""
    from engines.registry import ENGINES

    eng = ENGINES.get(name)
    if eng is None:
        raise HTTPException(status_code=404, detail=f"no engine {name!r}")
    try:
        fig = eng.run(params)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(x) for x in first["loc"])
        raise HTTPException(status_code=422, detail=f"{where}: {first['msg']}" if where else first["msg"]) from e
    return fig.model_dump(mode="json")


class FormulaSolveRequest(BaseModel):
    topic: str = PydField(min_length=1, max_length=200)  # a section, chapter or branch id
    givens: list[dict] = PydField(default_factory=list)  # [{quantity, value, unit}]
    target: str
    text: str | None = PydField(default=None, max_length=2000)


@app.post("/api/formulas/solve")
def formulas_solve(req: FormulaSolveRequest) -> dict:
    """The formula engine directly: no language model involved."""
    from formulas.library import in_section
    from formulas.solver import Given, solve_problem
    from quantities.dimensions import UnitError
    from quantities.vocabulary import QUANTITIES

    fs = in_section(req.topic)
    if not fs:
        raise HTTPException(status_code=404, detail=f"no equations for {req.topic!r} yet")
    if req.target not in QUANTITIES:
        raise HTTPException(status_code=422, detail=f"unknown quantity {req.target!r}")
    try:
        givens = [Given(str(g["quantity"]), float(g["value"]), str(g.get("unit") or "1")) for g in req.givens]
        for g in givens:
            if g.quantity not in QUANTITIES:
                raise ValueError(f"unknown quantity {g.quantity!r}")
            g.si()
        sol = solve_problem(fs, givens, req.target, req.text)
    except (UnitError, ValueError, KeyError, TypeError) as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    return sol.dump()


class LessonAskRequest(BaseModel):
    family: str
    params: dict = PydField(default_factory=dict)
    question: str = PydField(min_length=1, max_length=500)
    history: list[QA] = PydField(default_factory=list)


@app.post("/api/lesson/ask")
def lesson_ask(req: LessonAskRequest) -> dict:
    """Buddy answers with a lesson the AI chose, checked by RealSim; the code's own lesson if the AI can't."""
    from teaching.ask import to_lesson

    fam = _family(req.family)
    scene = fam.solve(_params(fam, req.params))
    try:
        script = llm.lesson_answer(scene, req.question, req.history)
    except llm.LLMError:
        lead = {"id": "q0", "type": "say", "say": "I can't answer that with the AI right now, so here's the full explanation.", "clock": "lesson", "duration": 1.0}
        return {"lesson": [lead, *scene.educational.lesson], "guards": [], "source": "code_ai_unavailable"}
    lesson, guards = to_lesson(script, scene, req.question)
    return {"lesson": lesson, "guards": guards, "source": "ai"}


# The built frontend, if present (deployment: one service serves app and API).
# Mounted last so every /api route above takes precedence.
_FRONTEND = Path(os.getenv("REALSIM_FRONTEND_DIR", Path(__file__).parent.parent / "frontend" / "dist"))
if (_FRONTEND / "index.html").exists():
    app.mount("/", StaticFiles(directory=_FRONTEND, html=True), name="frontend")
