"""The problem reader for families, and the /api/families, /api/solve and /api/problem endpoints."""

import math

import pytest
from fastapi.testclient import TestClient

import api
import llm
from families.incline import InclineSpec

client = TestClient(api.app)
TEXT = "A 5 kg block rests on a 30° incline. The coefficients of friction are μs = 0.4 and μk = 0.3. Does it slide?"


def fake_llm(monkeypatch, family="incline", spec=None, reason="It's a block on a slope."):
    calls = []

    def structured(system, guide, messages, schema, role, **kw):
        calls.append((schema.__name__, messages[-1]["content"]))
        if schema.__name__ == "FamilyChoice":
            return schema(family=family, reason=reason)
        return spec

    monkeypatch.setattr(llm, "_structured", structured)
    return calls


def test_families_lists_the_incline_with_its_sliders():
    fams = client.get("/api/families").json()
    inc = next(f for f in fams if f["name"] == "incline")
    assert inc["examples"] and inc["defaults"]["angle_deg"] == 30
    assert {f["id"] for f in inc["fields"]} >= {"angle_deg", "mu_s", "mu_k", "mass_kg"}


def test_solve_returns_a_scene_and_echoes_the_version():
    r = client.post("/api/solve", json={"family": "incline", "params": {"angle_deg": 30}, "version": 7})
    assert r.status_code == 200
    out = r.json()
    assert out["version"] == 7 and out["comparison"] is None
    scene = out["scene"]
    assert scene["schema_version"] == "1.4" and scene["educational"]["regime"]["name"] == "kinetic sliding"
    assert all(c["ok"] for c in scene["checks"])


def test_solve_with_previous_params_returns_the_ghost_card():
    r = client.post("/api/solve", json={"family": "incline", "params": {"angle_deg": 35}, "previous": {"angle_deg": 20}}).json()
    assert r["comparison"]["regime"] == {"from": "static hold", "to": "kinetic sliding"}


def test_solve_rejects_impossible_inputs_clearly():
    r = client.post("/api/solve", json={"family": "incline", "params": {"mu_s": 0.2, "mu_k": 0.5}})
    assert r.status_code == 422 and "μk" in r.json()["detail"]
    assert client.post("/api/solve", json={"family": "incline", "params": {"angle_deg": 95}}).status_code == 422
    assert client.post("/api/solve", json={"family": "time_machine", "params": {}}).status_code == 404


def test_problem_reads_routes_and_solves(monkeypatch):
    spec = InclineSpec(body="block", mass={"value": 5, "unit": "kg"}, angle={"value": 30, "unit": "deg"}, mu_s=0.4, mu_k=0.3)
    calls = fake_llm(monkeypatch, spec=spec)
    out = client.post("/api/problem", json={"text": TEXT}).json()
    assert [c[0] for c in calls] == ["FamilyChoice", "InclineSpec"] and calls[-1][1] == TEXT
    assert out["supported"] and out["family"] == "incline" and out["dropped"] == []
    assert set(out["from_problem"]) == {"mass_kg", "angle_deg", "mu_s", "mu_k"}
    res = {q["id"]: q["value"] for q in out["scene"]["educational"]["results"]}
    assert res["a0"] == pytest.approx(9.81 * (0.5 - 0.3 * math.cos(math.radians(30))))


def test_numbers_the_problem_doesnt_state_are_dropped(monkeypatch):
    invented = InclineSpec(body="block", mass={"value": 7, "unit": "kg"}, angle={"value": 30, "unit": "deg"}, mu_s=0.4, mu_k=0.25)
    fake_llm(monkeypatch, spec=invented)
    out = client.post("/api/problem", json={"text": TEXT}).json()
    assert out["dropped"] == ["mass", "mu_k"]
    assert "mass_kg" in out["assumed"] and out["params"]["mass_kg"] == 5.0  # the default, labelled as assumed


def test_units_are_checked_after_conversion(monkeypatch):
    ok = InclineSpec(body="block", mass={"value": 5000, "unit": "g"}, angle={"value": 30, "unit": "deg"})
    fake_llm(monkeypatch, spec=ok)
    out = client.post("/api/problem", json={"text": TEXT}).json()
    assert out["dropped"] == [] and out["params"]["mass_kg"] == pytest.approx(5.0)
    wrong = InclineSpec(body="block", mass={"value": 5, "unit": "g"}, angle={"value": 30, "unit": "deg"})  # 5 g isn't 5 kg
    fake_llm(monkeypatch, spec=wrong)
    assert client.post("/api/problem", json={"text": TEXT}).json()["dropped"] == ["mass"]


def test_unsupported_problems_say_so_and_list_what_works(monkeypatch):
    # (circuit questions used to be unsupported; the formula engine now answers them, so use something it can't)
    fake_llm(monkeypatch, family="unsupported", reason="It's about the gauge symmetry of the Standard Model.")
    out = client.post("/api/problem", json={"text": "Explain the gauge symmetry of the Standard Model."}).json()
    assert out["supported"] is False and "gauge" in out["reason"] and out["families"][0]["name"] == "incline"


def test_reader_errors_become_clear_http_errors(monkeypatch):
    def down(*a, **k):
        raise llm.LLMNotConfigured("The local model (Ollama) isn't running.")

    monkeypatch.setattr(llm, "_structured", down)
    r = client.post("/api/problem", json={"text": TEXT})
    assert r.status_code == 503 and "Ollama" in r.json()["detail"]


def test_frictionless_needs_the_word(monkeypatch):
    claims = InclineSpec(body="ball", angle={"value": 20, "unit": "deg"}, frictionless=True)
    fake_llm(monkeypatch, spec=claims)
    out = client.post("/api/problem", json={"text": "A solid ball rolls from rest down a 20° slope."}).json()
    assert "frictionless" in out["dropped"] and out["params"]["mu_s"] > 0
    assert out["scene"]["educational"]["regime"]["name"] == "rolling without slipping"
    fake_llm(monkeypatch, spec=claims)
    out = client.post("/api/problem", json={"text": "A ball slides down a smooth 20° slope."}).json()
    assert out["dropped"] == [] and out["params"]["mu_s"] == 0
