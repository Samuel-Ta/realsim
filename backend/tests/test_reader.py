"""The deterministic problem reader: values from the text, topic, assignment, unknown, and the answer.

The 100 questions are four sets written in turn: tuned, held-out, fresh and blind. The blind set
scored 24/30 the first time it ran (an honest measure of generalization); its failures were fixed
in general ways and every set is kept here so no fix can quietly break another.
"""

import math

import pytest

from formulas.reader import extract_values, implied_values, read_and_solve

from reader_questions import G, QUESTIONS


@pytest.mark.parametrize("question, target, want", QUESTIONS, ids=[q[:50] for q, _, _ in QUESTIONS])
def test_reader_answers(question, target, want):
    r = read_and_solve(question)
    assert r is not None, "no reading"
    if want is None:  # "how far does it fall": a distance or displacement of ½gt²
        assert abs(abs(r.solution.value) - 0.5 * G * 9) <= 1e-6 * 0.5 * G * 9
        return
    assert r.target == target, (r.target, r.notes)
    assert r.solution.value == pytest.approx(want, rel=2e-3), r.notes
    assert r.solution.ok


def test_values_are_spans_of_the_text_with_units_and_dimensions():
    vals = extract_values("A 1,500 kg car at 3.0 × 10^8 m/s, 0.02 per second, 25 °C, in 5 s; Carbon-14; kg m^2")
    got = [(v.value, v.unit) for v in vals]
    assert (1500.0, "kg") in got and (3e8, "m/s") in got and (0.02, "1/s") in got and (25.0, "°C") in got and (5.0, "s") in got
    assert all(v.value != -14 and v.value != 14 for v in vals)  # an isotope's name
    assert all(v.value != 2 for v in vals)  # the exponent in kg m^2


def test_implied_values_are_read_from_the_words():
    found = {q: v for q, v, _, _ in implied_values("It starts from rest and is brought to rest; the first-order maximum.")}
    assert found == {"initial_velocity": 0.0, "final_velocity": 0.0, "order": 1}


def test_a_question_that_names_nothing_it_can_find_gets_no_answer():
    assert read_and_solve("A 3 kg box sits on a 2 m shelf. Describe it.") is None
    assert read_and_solve("Write me a poem about autumn.") is None


def test_the_reading_is_shown():
    r = read_and_solve("A 12 V battery is connected across a 4 Ω resistor. What current flows?")
    assert r.notes == ["12 V → voltage", "4 Ω → resistance"]
    assert math.isclose(r.solution.value, 3.0)
