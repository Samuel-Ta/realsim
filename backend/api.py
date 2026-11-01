"""HTTP API. Glues the LLM reader, unit conversion and the physics model."""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

import llm
import physics
from schemas import (
    Health,
    Impact,
    ParsedProblem,
    ParseRequest,
    ProblemSpec,
    RampSpeeds,
    SimulateRequest,
    SimulateResponse,
)
from units import to_si_acceleration, to_si_length, to_si_speed

app = FastAPI(title="RealSim")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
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
