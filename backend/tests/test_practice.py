"""Practice questions: every formula generates self-consistent questions, and marking diagnoses the usual slips."""

import random

import pytest
from fastapi.testclient import TestClient

import api
from formulas.library import ALL, BY_ID
from practice.generator import _answers, generate, make_question, mark
from quantities.dimensions import from_si

client = TestClient(api.app)


def own_answer(q):
    f = BY_ID[q.formula]
    shown = {g["symbol"]: (g["value"], g["unit"]) for g in q.givens}
    si = _answers(f, q.target, shown)[0]
    return from_si(si, q.answer_unit, absolute=f.quantity(q.target).absolute), ("" if q.answer_unit == "1" else q.answer_unit)


@pytest.mark.parametrize("f", ALL, ids=[f.id for f in ALL])
def test_every_formula_makes_questions_whose_own_answer_is_marked_correct(f):
    for seed in range(3):
        q = make_question(f, random.Random(seed))
        assert q is not None and q.prompt and q.target in f.vars
        value, unit = own_answer(q)
        assert value != 0, "a question whose answer is zero teaches nothing"
        assert mark(q.formula, q.target, q.givens, value, unit)["correct"]
        wrong = mark(q.formula, q.target, q.givens, value * 1000, unit)
        assert not wrong["correct"] and wrong["verdict"] == "power_of_ten"
        assert "solution" not in wrong  # the answer isn't given away with a wrong attempt


def ohm(v=12.0, r=4.0):
    return [{"symbol": "V", "value": v, "unit": "V"}, {"symbol": "R", "value": r, "unit": "Ω"}]


def test_units_are_part_of_the_answer():
    assert mark("ohms_law", "I", ohm(), 3, "A")["correct"]
    assert mark("ohms_law", "I", ohm(), 3000, "mA")["correct"]  # any compatible unit
    assert mark("ohms_law", "I", ohm(), 3, "")["verdict"] == "unit"  # no unit
    assert mark("ohms_law", "I", ohm(), 3, "V")["verdict"] == "unit"  # the wrong kind of unit
    assert mark("ohms_law", "I", ohm(), 3, "zorks")["verdict"] == "unit"


def test_tolerance_is_one_percent():
    assert mark("ohms_law", "I", ohm(), 3.02, "A")["correct"]
    assert not mark("ohms_law", "I", ohm(), 3.1, "A")["correct"]


def test_an_unconverted_given_is_recognised():
    # 500 g of water heated by 20 K: Q = 0.5 × 4200 × 20 = 42 000 J; using 500 as kilograms gives 4.2 × 10⁷
    givens = [{"symbol": "m", "value": 500, "unit": "g"}, {"symbol": "c", "value": 4200, "unit": "J/(kg K)"}, {"symbol": "dT", "value": 20, "unit": "K"}]
    assert mark("specific_heat", "Q", givens, 42000, "J")["correct"]
    slip = mark("specific_heat", "Q", givens, 4.2e7, "J")
    assert slip["verdict"] in ("power_of_ten", "unconverted")  # both describe it; the power of ten is found first
    # a slip that isn't a clean power of ten: a time in minutes used as seconds (E = P·t)
    energy = [{"symbol": "P", "value": 2, "unit": "kW"}, {"symbol": "t", "value": 3, "unit": "min"}]
    assert mark("electrical_energy", "E", energy, 360000, "J")["correct"]
    slip = mark("electrical_energy", "E", energy, 6000, "J")  # 2000 W × 3 "s"
    assert slip["verdict"] == "unconverted" and "min" in slip["message"]


def test_a_calculator_in_radians_is_recognised():
    import math

    givens = [{"symbol": "F", "value": 10, "unit": "N"}, {"symbol": "d", "value": 5, "unit": "m"}, {"symbol": "theta", "value": 60, "unit": "deg"}]
    assert mark("work", "W", givens, 25, "J")["correct"]
    slip = mark("work", "W", givens, 50 * math.cos(60), "J")
    assert slip["verdict"] == "unconverted" and "radians" in slip["message"]


def test_sign_factor_of_two_and_powers():
    ke = [{"symbol": "m", "value": 2, "unit": "kg"}, {"symbol": "v", "value": 3, "unit": "m/s"}]
    assert mark("kinetic_energy", "E_k", ke, 18, "J")["verdict"] == "factor_two"  # forgot the ½
    assert mark("kinetic_energy", "E_k", ke, 81, "J")["verdict"] == "power"  # squared the whole thing
    imp = [{"symbol": "m", "value": 0.2, "unit": "kg"}, {"symbol": "u", "value": 10, "unit": "m/s"}, {"symbol": "v", "value": 0, "unit": "m/s"}]
    assert mark("impulse_momentum", "J", imp, 2, "N s")["verdict"] == "sign"


def test_either_root_is_accepted_and_the_solution_comes_on_request():
    givens = [{"symbol": "u", "value": 20, "unit": "m/s"}, {"symbol": "a", "value": -9.81, "unit": "m/s^2"}, {"symbol": "s", "value": 15, "unit": "m"}]
    assert mark("suvat_s", "t", givens, 0.9907, "s")["correct"] and mark("suvat_s", "t", givens, 3.0868, "s")["correct"]
    shown = mark("suvat_s", "t", givens, 99, "s", reveal=True)
    assert not shown["correct"] and shown["solution"]["steps"] and shown["solution"]["value"] == pytest.approx(0.9907, rel=1e-3)
    # the answer comes back in the unit the question asked for
    work = [{"symbol": "F", "value": 40, "unit": "N"}, {"symbol": "d", "value": 6, "unit": "m"}, {"symbol": "W", "value": 120, "unit": "J"}]
    angle = mark("work", "theta", work, 60, "deg", answer_unit="deg")
    assert angle["correct"] and angle["answer"]["unit"] == "deg" and angle["answer"]["value"] == pytest.approx(60)


def test_a_chapter_quiz_spreads_over_its_formulas_and_is_repeatable():
    a = generate("circuits.resistance", 6, seed=5)
    b = generate("circuits.resistance", 6, seed=5)
    assert [q.dump() for q in a] == [q.dump() for q in b]
    assert len({q.formula for q in a}) >= 5
    assert generate("quantum.advanced_quantum", 3, seed=1) == []  # nothing to practise there yet


def test_practice_api():
    body = client.post("/api/practice/generate", json={"topic": "optics.lenses", "count": 3, "seed": 2}).json()
    q = body["questions"][0]
    assert len(body["questions"]) == 3 and q["givens"] and q["prompt"]
    wrong = client.post("/api/practice/check", json={"formula": q["formula"], "target": q["target"], "givens": q["givens"], "value": 1e30, "unit": q["answer_unit"] if q["answer_unit"] != "1" else ""}).json()
    assert wrong["correct"] is False and "solution" not in wrong
    assert client.post("/api/practice/generate", json={"topic": "quantum.advanced_quantum"}).json()["questions"] == []
    assert client.post("/api/practice/check", json={"formula": "nope", "target": "x", "givens": [], "value": 1}).status_code == 422
    # a section's practice capability follows from its formulas
    sections = {x["id"]: x for b in client.get("/api/curriculum").json()["branches"] for c in b["chapters"] for x in c["sections"]}
    assert sections["circuits.resistance.ohms_law"]["capabilities"]["practice"] == "tested"
    assert sections["quantum.advanced_quantum.entanglement"]["capabilities"]["practice"] == "planned"
