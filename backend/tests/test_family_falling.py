"""Falling objects: vacuum vs air, against closed forms worked out by hand.

Defaults: m₁ = 7 kg, m₂ = 0.1 kg, r = 0.11 m, h = 10 m, C_d = 0.47, ρ = 1.225 kg/m³, g = 9.81 m/s².
By hand: A = π·0.11² = 0.038013 m², k = ½·ρ·C_d·A = 0.010944 kg/m.
- vacuum: t = √(2h/g) = √(20/9.81) = 1.42784 s, v = g·t = 14.0071 m/s, for both masses;
- terminal speeds: v_t = √(m·g/k) → light √(0.981/0.010944) = 9.468 m/s, heavy √(68.67/0.010944) = 79.21 m/s;
- falling from rest with drag: v(t) = v_t·tanh(g·t/v_t), y drop = (v_t²/g)·ln cosh(g·t/v_t).
"""

import json
import math

import pytest
from fastapi.testclient import TestClient

import api
import llm
from families import falling, registry
from families.falling import FallingParams, FallingSpec, check_text, from_spec, solve
from teaching.actions import validate_lesson
from teaching.plan import learning_plan

P = FallingParams()
S = solve(P)
R = {q.id: q.value for q in S.educational.results}
client = TestClient(api.app)


def drop_time(vt: float, h: float, g: float) -> float:
    """Time to fall h from rest with quadratic drag: invert h = (v_t²/g)·ln cosh(g·t/v_t)."""
    return vt / g * math.acosh(math.exp(h * g / vt**2))


def test_vacuum_time_is_the_same_for_both_masses():
    assert R["t_vacuum"] == pytest.approx(math.sqrt(2 * 10 / 9.81), rel=1e-9)
    assert R["t_vacuum"] == pytest.approx(1.42784, abs=1e-5)
    assert R["v_vacuum"] == pytest.approx(14.0071, abs=1e-4)


def test_terminal_speeds_by_hand():
    k = 0.5 * 1.225 * 0.47 * math.pi * 0.11**2
    assert k == pytest.approx(0.010944, rel=1e-4)
    assert R["vt_light"] == pytest.approx(math.sqrt(0.1 * 9.81 / k), rel=1e-12)
    assert R["vt_light"] == pytest.approx(9.468, abs=1e-3)
    assert R["vt_heavy"] == pytest.approx(79.21, abs=1e-2)


def test_air_landing_times_match_the_closed_form():
    for body, vt in (("heavy_air", R["vt_heavy"]), ("light_air", R["vt_light"])):
        t = drop_time(vt, 10, 9.81)
        key = "t_heavy_air" if body == "heavy_air" else "t_light_air"
        assert R[key] == pytest.approx(t, rel=1e-8), body
    v_land = R["vt_light"] * math.tanh(9.81 * R["t_light_air"] / R["vt_light"])
    assert R["v_light_air"] == pytest.approx(v_land, rel=1e-8)


def test_the_light_ball_lands_later_in_air_and_the_gap_is_reported():
    assert R["t_light_air"] > R["t_heavy_air"] > R["t_vacuum"]
    assert R["gap"] == pytest.approx(R["t_light_air"] - R["t_heavy_air"])
    assert S.educational.predictions[0]["answer"] == "heavy"
    assert S.educational.predictions[1]["kind"] == "check" and S.educational.predictions[1]["answer"] == "together"


def test_without_air_everything_lands_together():
    s = solve(FallingParams(air_density=0))
    r = {q.id: q.value for q in s.educational.results}
    assert r["t_heavy_air"] == pytest.approx(r["t_light_air"], abs=1e-12) == pytest.approx(r["t_vacuum"], abs=1e-12)
    assert r["vt_light"] is None and s.educational.predictions[0]["answer"] == "together"
    assert len(s.timeline.events) == 1 and "all four balls" in s.timeline.events[0].description
    json.dumps(s.model_dump(mode="json"), allow_nan=False)


def test_every_check_passes_and_energy_includes_drag_work():
    assert all(c.ok for c in S.checks), [(c.name, c.value) for c in S.checks if not c.ok]
    names = {c.name for c in S.checks}
    assert {"energy", "never below the ground", "air fall matches v_t·tanh(g·t/v_t)"} <= names
    last = S.timeline.events[-1].post.energy  # after the last ball has landed
    m_total_gh = (7 + 0.1) * 2 * 9.81 * 10
    assert last["total"] == pytest.approx(m_total_gh, rel=1e-8)
    assert last["dissipated"] > 0 and last["absorbed"] > 0 and last["kinetic"] == pytest.approx(0, abs=1e-12)


def test_drag_varies_with_time_and_samples_carry_it():
    drag = [f for f in S.physical.forces if f.id == "D_light_air"][0]
    assert drag.varies and drag.vector[1] > 0
    samples = S.timeline.segments[0].samples
    early, late = samples[1].forces["D_light_air"][1], samples[-1].forces["D_light_air"][1]
    assert 0 < early < late <= drag.magnitude + 1e-9
    assert "D_heavy_vacuum" not in samples[-1].forces


def test_lesson_validates_and_cites_only_scene_ids():
    validate_lesson(S.educational.lesson, S)
    ids = {q.id for q in S.educational.inputs + S.educational.results}
    for a in S.educational.annotations:
        assert a.quantity_id is None or a.quantity_id in ids
    for g in S.educational.graphs:
        for gd in g.guides:
            assert gd["quantity_id"] in ids
    assert [s.id for s in S.educational.steps if s.key] == ["vacuum", "drag", "newton"]


def test_graph_is_the_speed_from_the_solver():
    g = S.educational.graphs[0]
    light = next(s for s in g.series if s.id == "light_air")
    assert max(light.y) == pytest.approx(R["v_light_air"], rel=1e-3)
    assert all(y < R["vt_light"] for y in light.y)


def test_spec_reads_units_and_orders_the_masses():
    params, got, assumed = from_spec(FallingSpec(mass_heavy={"value": 50, "unit": "g"}, mass_light={"value": 5, "unit": "kg"}, height={"value": 20, "unit": "m"}))
    assert params.mass_heavy_kg == 5 and params.mass_light_kg == pytest.approx(0.05) and params.height_m == 20
    assert "radius_m" in assumed and "height_m" in got


def test_no_air_needs_the_words():
    spec, cleared = check_text(FallingSpec(no_air=True), "A hammer and a feather fall from 2 m.")
    assert not spec.no_air and cleared == ["no_air"]
    spec, cleared = check_text(FallingSpec(no_air=True), "On the Moon, a hammer and a feather fall from 2 m.")
    assert spec.no_air and cleared == []


def test_plan_for_a_conceptual_question_follows_predict_observe_explain_check():
    plan = learning_plan("conceptual", S)
    assert [s["id"] for s in plan["stages"]] == ["predict", "observe", "explain", "graph", "explore", "check"]
    assert learning_plan("numerical", S)["stages"][0]["id"] == "predict"


MILESTONE = "Why does a heavier object not necessarily fall faster than a lighter object?"


def test_the_milestone_question_is_routed_analysed_and_solved(monkeypatch):
    calls = []

    def structured(system, guide, messages, schema, role, **kw):
        calls.append((schema.__name__, messages))
        if schema.__name__ == "FamilyChoice":
            # the model says "numerical": code overrules it, since there are no numbers to work with
            return schema(family="falling", reason="It asks whether mass decides falling speed.", question_type="numerical", belief="heavier objects fall faster")
        return FallingSpec()

    monkeypatch.setattr(llm, "_structured", structured)
    body = client.post("/api/problem", json={"text": MILESTONE}).json()
    assert body["supported"] and body["family"] == "falling"
    assert body["analysis"]["question_type"] == "conceptual" and body["analysis"]["belief"] == "heavier objects fall faster"
    assert body["plan"]["stages"][0]["id"] == "predict" and body["plan"]["stages"][-1]["id"] == "check"
    assert body["assumed"] and body["scene"]["schema_version"] == "1.3"
    # the reader saw a conceptual example for this family
    stage1 = calls[0][1]
    assert any(m["role"] == "user" and m["content"] == falling.FAMILY.reader_concept[0] for m in stage1)


def test_registered_with_sliders():
    fam = registry.get("falling")
    assert {f.id for f in fam.fields} >= {"mass_heavy_kg", "mass_light_kg", "air_density", "height_m"}
    card = fam.compare(P, S, FallingParams(air_density=0), solve(FallingParams(air_density=0)))
    assert any(v["id"] == "gap" for v in card["values"]) and card["inputs"][0]["id"] == "air_density"
