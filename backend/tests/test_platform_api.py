"""The platform endpoints: curriculum, section details, direct solving, and questions answered by the formula engine."""

import pytest
from fastapi.testclient import TestClient

import api
import llm

client = TestClient(api.app)


def test_curriculum_tree_with_computed_statuses():
    body = client.get("/api/curriculum").json()
    s = body["summary"]
    assert s["branches"] >= 30 and s["sections"] >= 200
    assert s["formulas_verified"] == s["formulas"]
    # fully integrated = every capability present; a section without a simulation can't be
    full = [x for b in body["branches"] for c in b["chapters"] for x in c["sections"] if x["status"] == "fully integrated"]
    assert full and all(all(v != "planned" for v in x["capabilities"].values()) for x in full)
    assert all(x["families"] for x in full)
    sections = {x["id"]: x for b in body["branches"] for c in b["chapters"] for x in c["sections"]}
    assert sections["circuits.resistance.ohms_law"]["status"] == "fully integrated"  # it has the circuits simulation too
    assert sections["thermo.temperature_heat.specific_heat"]["status"] in ("tested", "validated")  # no simulation yet
    assert sections["quantum.advanced_quantum.entanglement"]["status"] == "planned"
    assert sections["mechanics.forces.inclines"]["capabilities"]["visualization"] == "tested"
    assert "incline" in sections["mechanics.forces.inclines"]["families"]


def test_section_detail_lists_formulas_with_variables_and_examples():
    body = client.get("/api/curriculum/section/modern.quanta.photoelectric").json()
    ids = {f["id"] for f in body["formulas"]}
    assert {"photoelectric", "threshold_frequency", "stopping_potential"} <= ids
    pe = next(f for f in body["formulas"] if f["id"] == "photoelectric")
    assert pe["verified"] and pe["tex"] and pe["examples"]
    assert set(body["explanation"]) == {"idea", "watch", "example"} and "threshold" in body["explanation"]["watch"]
    assert {v["quantity"] for v in pe["variables"]} == {"max_kinetic_energy", "frequency", "work_function"}
    assert client.get("/api/curriculum/section/nope.nope.nope").status_code == 404


def test_direct_solve_converts_units_and_shows_steps():
    body = client.post("/api/formulas/solve", json={
        "topic": "modern.quanta.photoelectric",
        "givens": [{"quantity": "frequency", "value": 1e15, "unit": "Hz"}, {"quantity": "work_function", "value": 2.3, "unit": "eV"}],
        "target": "stopping_potential",
    }).json()
    assert body["ok"] and body["value"] == pytest.approx(1.8357, rel=1e-3)
    assert [s["formula"] for s in body["steps"]] == ["photoelectric", "stopping_potential"]


def test_direct_solve_refuses_bad_input():
    assert client.post("/api/formulas/solve", json={"topic": "nope", "givens": [], "target": "mass"}).status_code == 404
    bad_unit = {"topic": "circuits", "givens": [{"quantity": "voltage", "value": 12, "unit": "kg"}], "target": "current"}
    assert client.post("/api/formulas/solve", json=bad_unit).status_code == 422


TEXT = "A 12 V battery is connected across a 4 Ω resistor. What current flows?"


def fake_reader(monkeypatch, family="topic:circuits.resistance"):
    calls = []

    def structured(system, guide, messages, schema, role, **kw):
        calls.append(schema.__name__)
        return schema(family=family, reason="It is Ohm's law.", question_type="numerical", belief="")

    monkeypatch.setattr(llm, "_structured", structured)
    return calls


def test_a_question_routed_to_a_topic_is_read_and_solved_without_the_ai_touching_the_numbers(monkeypatch):
    calls = fake_reader(monkeypatch)
    body = client.post("/api/problem", json={"text": TEXT}).json()
    assert calls == ["FamilyChoice"]  # the AI only votes for the topic
    assert body["supported"] and body["kind"] == "formula" and body["topic"]["chapter"] == "circuits.resistance"
    assert body["reading"] == ["12 V → voltage", "4 Ω → resistance"]
    assert body["solution"]["value"] == pytest.approx(3) and body["solution"]["ok"]
    assert body["plan"]["stages"][-1]["id"] == "check"


def test_a_wrong_topic_vote_does_not_win_over_the_question(monkeypatch):
    fake_reader(monkeypatch, family="topic:thermo.temperature_heat")
    body = client.post("/api/problem", json={"text": TEXT}).json()
    assert body["topic"]["chapter"] == "circuits.resistance" and body["solution"]["value"] == pytest.approx(3)


def test_numerical_problems_are_still_solved_when_the_ai_is_unavailable(monkeypatch):
    def down(*a, **k):
        raise llm.LLMNotConfigured("no model")

    monkeypatch.setattr(llm, "_structured", down)
    body = client.post("/api/problem", json={"text": TEXT}).json()
    assert body["supported"] and body["solution"]["value"] == pytest.approx(3)
    assert client.post("/api/problem", json={"text": "Why is the sky blue?"}).status_code == 503


def test_unsupported_stays_unsupported(monkeypatch):
    fake_reader(monkeypatch, family="unsupported")
    body = client.post("/api/problem", json={"text": "Write me a poem about the autumn leaves."}).json()
    assert body["supported"] is False


def test_numbers_written_in_any_common_form_are_found():
    found = llm.numbers_in("a 1,500 kg car; 3.2 × 10^-19 J; 6.6e-34 J s; −40 °C; 2,5 m")
    for want in (1500, 3.2e-19, 6.6e-34, -40, 2.5):
        assert any(abs(x - want) <= 1e-12 * abs(want) for x in found), want
