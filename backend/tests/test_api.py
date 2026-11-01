"""API tests. The LLM is always replaced by a fixed ProblemSpec; no network calls."""

import pytest
from fastapi.testclient import TestClient

import api
import llm
from schemas import Acceleration, Length, ProblemSpec, Speed

client = TestClient(api.app)


def make_spec(**overrides) -> ProblemSpec:
    fields = dict(
        scenario="horizontal_launch",
        motion="rolling_ball",
        table_height=Length(value=80, unit="cm"),
        launch_speed=Speed(value=150, unit="cm/s"),
        ramp_height=None,
        g=None,
        asked_for=["range"],
        assumptions=["air resistance neglected"],
        missing=[],
        unsupported_reason=None,
    )
    fields.update(overrides)
    return ProblemSpec(**fields)


@pytest.fixture
def fake_llm(monkeypatch):
    """Make /api/parse return whatever spec the test sets."""
    holder = {}
    monkeypatch.setattr(llm, "parse_problem", lambda text: holder["spec"])
    return holder


def post_parse():
    return client.post("/api/parse", json={"text": "a ball rolls off a table"})


# --- /api/simulate ---------------------------------------------------------


def test_simulate_happy_path():
    r = client.post("/api/simulate", json={"table_height_m": 0.8, "launch_speed_m_s": 1.5, "n_points": 50})
    assert r.status_code == 200
    body = r.json()
    assert len(body["x"]) == len(body["y"]) == len(body["t"]) == 50
    assert body["range_m"] == pytest.approx(0.605783, rel=1e-4)
    assert body["time_of_flight_s"] == pytest.approx(0.403855, rel=1e-4)
    assert body["impact"]["angle_deg"] == pytest.approx(69.2626, rel=1e-4)
    assert body["x"][-1] == pytest.approx(body["range_m"])
    assert body["y"][0] == pytest.approx(0.8) and body["y"][-1] == 0.0


@pytest.mark.parametrize(
    "payload",
    [
        {"table_height_m": 0, "launch_speed_m_s": 1.5},
        {"table_height_m": 0.8, "launch_speed_m_s": -1},
        {"table_height_m": 0.8, "launch_speed_m_s": 1.5, "g_m_s2": 0},
        {"table_height_m": 0.8, "launch_speed_m_s": 1.5, "n_points": 1},
        {"launch_speed_m_s": 1.5},
    ],
)
def test_simulate_rejects_bad_input(payload):
    assert client.post("/api/simulate", json=payload).status_code == 422


# --- /api/parse ------------------------------------------------------------


def test_parse_converts_to_si(fake_llm):
    fake_llm["spec"] = make_spec()
    body = post_parse().json()
    assert body["table_height_m"] == pytest.approx(0.80)
    assert body["launch_speed_m_s"] == pytest.approx(1.5)
    assert body["g_m_s2"] == pytest.approx(9.81)
    assert body["g_assumed"] is True
    assert body["launch_speed_source"] == "given"
    assert body["ramp_speeds"] is None


def test_parse_converts_stated_g(fake_llm):
    fake_llm["spec"] = make_spec(g=Acceleration(value=32.2, unit="ft/s^2"))
    body = post_parse().json()
    assert body["g_m_s2"] == pytest.approx(9.81456, rel=1e-6)
    assert body["g_assumed"] is False


def test_parse_missing_speed(fake_llm):
    fake_llm["spec"] = make_spec(launch_speed=None, missing=["launch speed"])
    body = post_parse().json()
    assert body["launch_speed_m_s"] is None
    assert body["launch_speed_source"] == "missing"


# Ramp of 10 cm, no stated launch speed:
#   rolling solid sphere sqrt(10/7 * 9.81 * 0.1) = 1.183819 m/s
#   sliding              sqrt(2 * 9.81 * 0.1)    = 1.400714 m/s
def ramp_spec(motion):
    return make_spec(
        scenario="ramp_launch", motion=motion, launch_speed=None, ramp_height=Length(value=10, unit="cm")
    )


def test_ramp_rolling_ball(fake_llm):
    fake_llm["spec"] = ramp_spec("rolling_ball")
    body = post_parse().json()
    assert body["ramp_height_m"] == pytest.approx(0.10)
    assert body["launch_speed_m_s"] == pytest.approx(1.183819, rel=1e-4)
    assert body["launch_speed_source"] == "ramp_rolling_sphere"
    assert body["ramp_speeds"] is None


def test_ramp_sliding(fake_llm):
    fake_llm["spec"] = ramp_spec("sliding")
    body = post_parse().json()
    assert body["launch_speed_m_s"] == pytest.approx(1.400714, rel=1e-4)
    assert body["launch_speed_source"] == "ramp_sliding"
    assert body["ramp_speeds"] is None


def test_ramp_unspecified_returns_both(fake_llm):
    fake_llm["spec"] = ramp_spec("unspecified")
    body = post_parse().json()
    speeds = body["ramp_speeds"]
    assert speeds["rolling_sphere_m_s"] == pytest.approx(1.183819, rel=1e-4)
    assert speeds["sliding_m_s"] == pytest.approx(1.400714, rel=1e-4)
    assert speeds["used"] == "rolling_sphere"
    assert body["launch_speed_m_s"] == pytest.approx(speeds["rolling_sphere_m_s"])
    assert body["launch_speed_source"] == "ramp_rolling_sphere"


def test_stated_speed_wins_over_ramp(fake_llm):
    fake_llm["spec"] = make_spec(scenario="ramp_launch", ramp_height=Length(value=10, unit="cm"))
    body = post_parse().json()
    assert body["launch_speed_m_s"] == pytest.approx(1.5)
    assert body["launch_speed_source"] == "given"


def test_parse_unusable_values_give_422(fake_llm):
    fake_llm["spec"] = ramp_spec("sliding").model_copy(update={"g": Acceleration(value=0, unit="m/s^2")})
    assert post_parse().status_code == 422


def test_parse_without_key_gives_503(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "anthropic")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    r = post_parse()
    assert r.status_code == 503
    assert "by hand" in r.json()["detail"]


def test_parse_llm_failure_gives_502(monkeypatch):
    def boom(text):
        raise llm.LLMError("reader failed")

    monkeypatch.setattr(llm, "parse_problem", boom)
    assert post_parse().status_code == 502


def test_health_reports_llm_status(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "anthropic")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    assert client.get("/api/health").json() == {
        "status": "ok",
        "llm_provider": "anthropic",
        "llm_configured": True,
        "llm_detail": None,
    }


def test_health_explains_why_reader_is_offline(monkeypatch):
    monkeypatch.setattr(llm, "status", lambda: "The local model isn't downloaded yet. Run: ollama pull qwen2.5:3b")
    body = client.get("/api/health").json()
    assert body["llm_configured"] is False
    assert "ollama pull" in body["llm_detail"]
