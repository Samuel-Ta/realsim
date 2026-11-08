"""Pydantic models shared by the LLM module and the API.

ProblemSpec is what the LLM fills in: values in the units the problem used,
never converted or computed. Everything after that is deterministic code.
"""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

LengthUnit = Literal["m", "cm", "mm", "ft", "in"]
SpeedUnit = Literal["m/s", "cm/s", "km/h", "ft/s", "mph"]
AccelerationUnit = Literal["m/s^2", "ft/s^2"]


class Length(BaseModel):
    value: float
    unit: LengthUnit


class Speed(BaseModel):
    value: float
    unit: SpeedUnit


class Acceleration(BaseModel):
    value: float
    unit: AccelerationUnit


AskedFor = Literal["time_of_flight", "range", "impact_speed", "impact_angle", "trajectory"]


class ProblemSpec(BaseModel):
    scenario: Literal["horizontal_launch", "ramp_launch", "unsupported"] = Field(
        description="horizontal_launch: object leaves a table edge moving horizontally. "
        "ramp_launch: object rolls or slides down a ramp, then leaves a table horizontally. "
        "unsupported: anything else."
    )
    motion: Literal["rolling_ball", "sliding", "unspecified"] = Field(
        description="How the object moves along the table/ramp, only if the text says so "
        "(e.g. 'rolls' -> rolling_ball, 'slides' or 'frictionless block' -> sliding)."
    )
    table_height: Length | None = Field(description="Height of the table edge above the floor, as stated.")
    launch_speed: Speed | None = Field(description="Horizontal speed when leaving the table, as stated.")
    ramp_height: Length | None = Field(description="Vertical drop of the ramp, as stated.")
    g: Acceleration | None = Field(description="Gravitational acceleration, only if the text states a value.")
    asked_for: list[AskedFor] = Field(description="Quantities the problem asks the student to find.")
    assumptions: list[str] = Field(description="Idealisations the problem states or clearly implies.")
    missing: list[str] = Field(description="Quantities needed to solve the problem that the text does not give.")
    unsupported_reason: str | None = Field(description="Why the problem is unsupported, else null.")


class RampSpeeds(BaseModel):
    rolling_sphere_m_s: float
    sliding_m_s: float
    used: Literal["rolling_sphere"]


LaunchSpeedSource = Literal["given", "ramp_rolling_sphere", "ramp_sliding", "missing"]


class ParsedProblem(BaseModel):
    spec: ProblemSpec
    table_height_m: float | None
    launch_speed_m_s: float | None
    ramp_height_m: float | None
    g_m_s2: float
    g_assumed: bool
    launch_speed_source: LaunchSpeedSource
    ramp_speeds: RampSpeeds | None = None


class ParseRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class SimulateRequest(BaseModel):
    table_height_m: float = Field(gt=0, le=1000)
    launch_speed_m_s: float = Field(ge=0, le=1000)
    g_m_s2: float = Field(default=9.81, gt=0, le=100)
    n_points: int = Field(default=200, ge=2, le=5000)


class Impact(BaseModel):
    vx_m_s: float
    vy_m_s: float
    speed_m_s: float
    angle_deg: float


class SimulateResponse(BaseModel):
    model: Literal["horizontal_launch"] = "horizontal_launch"
    t: list[float]
    x: list[float]
    y: list[float]
    time_of_flight_s: float
    range_m: float
    impact: Impact
    equations: list[str]


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    llm_provider: str
    llm_configured: bool
    llm_detail: str | None  # why the problem reader is unavailable, if it is


# --- Video measurement -------------------------------------------------------


class VideoInfo(BaseModel):
    video_id: str
    fps: float
    frame_count: int
    width: int
    height: int
    duration_s: float
    synthetic: bool = False
    truth: dict[str, float] | None = None  # g, v0, h used to make a synthetic sample


class Suspect(BaseModel):
    id: str
    title: str


class MysteryCase(BaseModel):
    video: VideoInfo
    problem: str  # what the student is told
    stated: dict[str, float]  # table_height_m, launch_speed_m_s, g_m_s2
    ruler_length_m: float
    suspects: list[Suspect]


class RevealRequest(BaseModel):
    guess: str = Field(max_length=40)


class MysteryReveal(BaseModel):
    correct: bool
    answer_id: str
    answer_title: str
    explanation: str
    evidence: list[str]  # comparison rows or checks that show it
    real: dict[str, float]


class Point(BaseModel):
    x: float
    y: float


class MeasureRequest(BaseModel):
    frame_index: int = Field(ge=0, description="Frame the marks were made on")
    ball: Point
    # The scale: either a ruler in the shot (both ends and its length)...
    ruler_a: Point | None = None
    ruler_b: Point | None = None
    ruler_length_m: float | None = Field(default=None, gt=0, le=10)
    ruler_sigma_m: float = Field(default=0.0005, gt=0, le=1, description="1-sigma uncertainty of the ruler length")
    # ...or the ball's own known size.
    ball_diameter_m: float | None = Field(default=None, gt=0, le=1)
    ball_diameter_sigma_m: float = Field(default=0.001, gt=0, le=0.1)
    table_edge: Point
    floor: Point
    click_sigma_px: float = Field(default=1.0, ge=0.25, le=10)
    capture_fps: float | None = Field(
        default=None, gt=0, le=100000, description="The real recording frame rate, when the file's is wrong (slow motion)"
    )

    @model_validator(mode="after")
    def one_scale(self) -> "MeasureRequest":
        ruler = [self.ruler_a, self.ruler_b, self.ruler_length_m]
        has_ruler = all(v is not None for v in ruler)
        if any(v is not None for v in ruler) and not has_ruler:
            raise ValueError("a ruler needs both of its ends and its length")
        if has_ruler == (self.ball_diameter_m is not None):
            raise ValueError("give the scale in one way: either a ruler or the ball's diameter")
        return self


class ValueWithSigma(BaseModel):
    value: float
    sigma: float


class Estimate(BaseModel):
    value: float
    sigma: float  # 1-sigma, the budget combined in quadrature
    budget: dict[str, float]  # 1-sigma contribution by source: fit, calibration, origin


class FlightFit(BaseModel):
    """Projectile fit to one trial's in-flight frames (analysis.fit_flight)."""

    g: Estimate
    v0: Estimate
    x_accel: Estimate
    launch_height: Estimate
    launch_vy: Estimate
    landing_x: Estimate
    ball_radius_m: float
    n_points: int
    frames_used: list[int]
    frames_rejected: list[int]
    residual_rms_px: float
    t_launch: float
    curve_x: list[float]
    curve_y: list[float]
    notes: list[str]
    camera_roll_deg: float = 0.0  # rotation of the camera that was corrected; 0 if none was needed
    camera_roll_sigma_deg: float = 0.0
    camera_tilt_deg: float = 0.0  # how far the view was off side-on, if corrected; 0 if not
    camera_angle_precision_deg: float = 0.0  # how well this throw pins the camera's angle down
    scale_source: Literal["ruler", "ball"] = "ruler"
    # Homography from world metres (x along the ball's travel, y up) to video pixels, undoing every
    # correction, so anything drawn in metres lands on the real footage. Empty if not available.
    world_to_px: list[list[float]] = []
    # Context from the same trial, so a fit can be compared on its own.
    table_height_m: ValueWithSigma
    scale_rel_sigma: float
    fps: float


class Prediction(BaseModel):
    """The inputs of the plotted prediction, as the student last set them."""

    table_height_m: float = Field(gt=0, le=1000)
    launch_speed_m_s: float = Field(ge=0, le=1000)
    g_m_s2: float = Field(gt=0, le=100)
    g_source: Literal["assumed", "given", "entered"] = "assumed"
    launch_speed_source: LaunchSpeedSource | Literal["entered"] = "entered"
    ramp_height_m: float | None = Field(default=None, gt=0, le=100)


class CompareRequest(BaseModel):
    prediction: Prediction
    trials: list[FlightFit] = Field(min_length=1, max_length=20)


class CombinedValue(BaseModel):
    value: float
    sigma: float
    n: int  # number of trials
    spread: float | None  # trial-to-trial standard deviation (None for one trial)
    chi2_dof: float | None
    note: str


class ComparisonRow(BaseModel):
    id: str
    quantity: str
    unit: str
    predicted: float
    predicted_sigma: float
    predicted_basis: str  # where the predicted value comes from
    measured: CombinedValue
    difference: float  # measured - predicted
    relative: float | None
    z: float  # difference in units of the combined uncertainty
    verdict: Literal["agrees", "marginal", "differs"]
    uses_measured_inputs: bool  # the "prediction" was fed measured values


class Check(BaseModel):
    id: str
    status: Literal["ok", "flag", "info"]
    title: str
    detail: str


class Evidence(BaseModel):
    id: str
    text: str


class CandidateCause(BaseModel):
    id: str
    cause: str
    evidence: list[str]
    strength: Literal["direct", "weak"]


class CompareResponse(BaseModel):
    rows: list[ComparisonRow]
    checks: list[Check]
    limitations: list[Evidence]  # set-up limitations and model idealisations
    n_trials: int
    candidates: list[CandidateCause] = []  # causes the evidence can support (worked out by code)


class MeasureResponse(BaseModel):
    frames_total: int
    width: int = 0  # the video's size in pixels
    height: int = 0
    frames_found: int
    fps: float
    t: list[float]
    x_m: list[float | None]  # None where the ball was not found
    y_m: list[float | None]
    x_px: list[float | None]
    y_px: list[float | None]
    m_per_px: float
    scale_rel_sigma: float
    table_height_m: ValueWithSigma
    color_hsv: dict[str, list[int]]
    limitations: list[str]
    fit: FlightFit | None  # None if the flight could not be fitted; see fit_error
    fit_error: str | None
    ball_rgb: str = "#ff8c00"  # the ball's colour in the video, "#rrggbb", for drawing it


# --- Investigator ------------------------------------------------------------


class Cause(BaseModel):
    title: str = Field(description="Short name of a possible cause, e.g. 'Camera not square-on'.")
    likelihood: Literal["likely", "possible", "unlikely"] = Field(
        description="How strongly the cited evidence supports this cause."
    )
    explanation: str = Field(
        description="One to three hedged sentences ('may', 'could', 'is consistent with') linking the cited evidence to this cause."
    )
    evidence: list[str] = Field(description="Ids of the comparisons, checks or limitations this rests on, exactly as given.")
    test: str = Field(description="What to change or measure in the next trial to confirm or rule this out.")


class InvestigationDraft(BaseModel):
    """What the LLM writes."""

    causes: list[Cause] = Field(description="Possible causes of the disagreements, most plausible first; empty if all agree.")
    next_trial: str = Field(description="The single most useful next trial, described concretely.")
    caveat: str = Field(description="What this data cannot tell, e.g. one trial only or wide uncertainties.")


class Investigation(InvestigationDraft):
    """What the student sees: the draft after RealSim's checks, plus a summary written by code."""

    summary: str = Field(description="What the measurement shows, written by RealSim from the comparison rows.")


class InvestigationResult(BaseModel):
    investigation: Investigation
    dropped_causes: int  # causes removed because they cited no real evidence
    unsupported_numbers: list[str]  # numbers in the text that are not in the evidence
    guards: list[str] = []  # what RealSim's checks changed in the model's answer


class QA(BaseModel):
    question: str = Field(max_length=1000)
    answer: str = Field(max_length=4000)


class AskRequest(BaseModel):
    compare: CompareRequest
    investigation: Investigation | None = None
    history: list[QA] = Field(default_factory=list, max_length=10)
    question: str = Field(min_length=1, max_length=1000)


class Answer(BaseModel):
    answer: str = Field(description="The answer, at most 120 words, using only the evidence.")
    evidence: list[str] = Field(description="Ids of the comparisons, checks or limitations used.")


class AnswerResult(BaseModel):
    answer: str
    evidence: list[str]
    unsupported_numbers: list[str]


# --- Buddy ---------------------------------------------------------------------

BuddyAction = Literal["say", "play", "freeze", "velocity", "gravity", "ghost", "row", "check", "clear"]


class BuddyStep(BaseModel):
    say: str = Field(description="One short spoken sentence, in plain words.")
    action: BuddyAction = Field(
        description="What to draw as it is said. say: nothing new. play: replay the flight in slow motion. freeze: stop at a "
        "moment. velocity: arrows for the two parts of the velocity. gravity: the gravity arrow. ghost: the predicted path. "
        "row: show a comparison row. check: show a measurement check. clear: remove the drawings."
    )
    target: str | None = Field(
        default=None, description="freeze: launch, top, middle or landing. row: a comparison id. check: a check id. Otherwise null."
    )


class BuddyScript(BaseModel):
    """What the LLM writes."""

    steps: list[BuddyStep] = Field(description="The explanation as steps, at most 6.")


class BuddyRequest(BaseModel):
    compare: CompareRequest
    trial: int = Field(default=-1, description="Which of the trials to explain; -1 is the latest")
    question: str = Field(default="", max_length=500)
    history: list[QA] = Field(default_factory=list, max_length=6)


class BuddyAnswer(BaseModel):
    steps: list[BuddyStep]
    source: Literal["code", "ai", "code_ai_unavailable"]
    guards: list[str] = []


class BallSuggestion(BaseModel):
    frame_index: int
    x: float
    y: float
