"""The formula engine: units, dimensions, every formula's known answers, chaining, and the checks themselves."""

import math

import pytest

from curriculum.model import CurriculumError, load, parse
from formulas.core import Formula, verify
from formulas.library import ALL, BY_ID, in_section
from formulas.library._dsl import F
from formulas.solver import Given, solve_problem
from quantities.dimensions import UnitError, from_si, parse_unit, to_si
from quantities.vocabulary import QUANTITIES


# --- units -------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "unit, factor",
    [("km/h", 1 / 3.6), ("g/cm^3", 1000), ("µF", 1e-6), ("MeV", 1.602176634e-13), ("kWh", 3.6e6), ("mmHg", 133.322387415), ("J/(kg K)", 1), ("km/s/Mpc", 1e3 / 3.0856775814913673e22), ("rpm", 2 * math.pi / 60)],
)
def test_unit_factors(unit, factor):
    assert parse_unit(unit).factor == pytest.approx(factor, rel=1e-12)


def test_temperatures_are_absolute_or_differences():
    assert to_si(25, "°C") == pytest.approx(298.15)
    assert to_si(25, "°C", absolute=False) == pytest.approx(25)
    assert to_si(212, "°F") == pytest.approx(373.15)
    assert from_si(373.15, "°C") == pytest.approx(100)


def test_wrong_dimension_is_refused():
    with pytest.raises(UnitError):
        to_si(5, "kg", QUANTITIES["length"].dim)
    with pytest.raises(UnitError):
        parse_unit("furlongs")


# --- the library -------------------------------------------------------------------------------


@pytest.mark.parametrize("f", ALL, ids=[f.id for f in ALL])
def test_every_formula_is_dimensionally_consistent_and_gives_its_known_answers(f: Formula):
    v = verify(f)
    assert v.dimension_ok, v.dimension_detail
    assert f.examples, "every formula needs at least one known-answer example"
    assert v.ok, [e for e in v.examples if not e["ok"]]


def test_every_formula_belongs_to_a_real_section():
    sections = {s.id for b in load() for c in b.chapters for s in c.sections}
    assert all(s in sections for f in ALL for s in f.sections)


def test_the_dimension_check_catches_a_wrong_formula():
    wrong = F("wrong", "wrong", "v = a*t**2", "v:speed a:acceleration t:time", "mechanics.kinematics.suvat", examples=["a=1 m/s^2; t=1 s -> v=1 m/s"])
    v = verify(wrong)
    assert not v.dimension_ok and not v.ok


def test_the_known_answer_check_catches_a_wrong_coefficient():
    wrong = F("wrong", "wrong", "E_k = m*v**2", "E_k:kinetic_energy m:mass v:speed", "energy.energy_forms.kinetic", examples=["m=2 kg; v=3 m/s -> E_k=9 J"])
    v = verify(wrong)
    assert v.dimension_ok and not v.ok  # dimensionally fine, numerically wrong: only the known answer catches it


def test_adding_a_dimensionless_angle_inside_sin_is_fine_but_a_length_is_not():
    bad = F("bad", "bad", "y = sin(x)", "y:strain x:length", "matter.elasticity.stress_strain", examples=["x=1 m -> y=0.84147"])
    assert not verify(bad).dimension_ok


# --- solving -----------------------------------------------------------------------------------


def test_any_variable_can_be_the_unknown():
    f = BY_ID["ideal_gas"]
    v = f.solve("T", {"p": 101325, "V": 0.022414, "n": 1})
    assert v[0].value == pytest.approx(273.15, rel=1e-4)


def test_a_two_step_chain_with_worked_steps_and_checks():
    # a 2 kg ball dropped from 20 m: kinetic energy just before landing = mgh = 392.4 J
    sol = solve_problem(in_section("energy") + in_section("mechanics.kinematics"), [Given("mass", 2, "kg"), Given("height", 20, "m")], "kinetic_energy")
    assert sol.ok and sol.value == pytest.approx(392.4, rel=1e-9)
    assert [s.finds for s in sol.steps] == ["speed", "kinetic_energy"]
    assert any("9.81" in a for a in sol.assumptions)  # the default g is stated
    assert all(c["ok"] for c in sol.checks) and any("substituted back" in c["name"] for c in sol.checks)
    assert sol.steps[0].rearranged_tex and sol.steps[0].substituted_tex


def test_the_first_time_is_reported_and_the_second_kept_as_an_alternative():
    # thrown up at 20 m/s: it is 15 m up at t = 0.9907 s (rising) and again at 3.087 s (falling)
    sol = solve_problem(in_section("mechanics.kinematics.suvat"), [Given("initial_velocity", 20, "m/s"), Given("acceleration", -9.81, "m/s^2"), Given("displacement", 15, "m")], "time")
    assert sol.value == pytest.approx(0.99072, rel=1e-4)
    assert sol.steps[-1].alternatives and sol.steps[-1].alternatives[0] == pytest.approx(3.0868, rel=1e-3)


def test_series_and_parallel_follow_the_words_in_the_problem():
    rs = [Given("resistance_1", 6, "Ω"), Given("resistance_2", 3, "Ω")]
    sec = in_section("circuits.resistance")
    assert solve_problem(sec, rs, "equivalent_resistance", "6 Ω and 3 Ω in series").value == pytest.approx(9)
    assert solve_problem(sec, rs, "equivalent_resistance", "6 Ω and 3 Ω in parallel").value == pytest.approx(2)


def test_three_resistors_use_all_three():
    rs = [Given("resistance_1", 2, "Ω"), Given("resistance_2", 3, "Ω"), Given("resistance_3", 5, "Ω")]
    sol = solve_problem(in_section("circuits.resistance"), rs, "equivalent_resistance", "three resistors in series")
    assert sol.value == pytest.approx(10) and not sol.unused


def test_given_g_overrides_the_default_and_g_can_be_found():
    moon = solve_problem(in_section("oscillations.shm.pendulum"), [Given("pendulum_length", 1, "m"), Given("gravitational_field", 1.62, "m/s^2")], "period")
    assert moon.value == pytest.approx(2 * math.pi * math.sqrt(1 / 1.62), rel=1e-9)
    g = solve_problem(in_section("oscillations.shm.pendulum"), [Given("pendulum_length", 1, "m"), Given("period", 2.007, "s")], "gravitational_field")
    assert g.value == pytest.approx(9.8009, rel=1e-4)


def test_conditions_reject_impossible_answers():
    sol = solve_problem(in_section("relativity.special"), [Given("lorentz_factor", 0.5, "1")], "relative_speed")
    assert not sol.ok and sol.value is None  # γ < 1 has no real speed


def test_missing_information_is_explained():
    sol = solve_problem(in_section("circuits.resistance.ohms_law"), [Given("voltage", 12, "V")], "current")
    assert not sol.ok and "resistance" in sol.message


def test_values_the_problem_gives_but_the_answer_does_not_need_are_reported():
    sol = solve_problem(in_section("circuits.resistance.ohms_law"), [Given("voltage", 12, "V"), Given("resistance", 4, "Ω"), Given("time", 3, "s")], "current")
    assert sol.value == pytest.approx(3) and sol.unused == ["time"]


def test_units_in_givens_are_converted():
    sol = solve_problem(in_section("thermo.temperature_heat.specific_heat"), [Given("mass", 500, "g"), Given("specific_heat", 4.2, "kJ/(kg K)"), Given("temperature_change", 20, "°C")], "heat")
    assert sol.value == pytest.approx(0.5 * 4200 * 20)


# --- curriculum --------------------------------------------------------------------------------


def test_curriculum_ids_are_unique_and_malformed_lines_are_refused():
    branches = load()
    assert len(branches) >= 30
    with pytest.raises(CurriculumError):
        parse("== a | A | g\n-- c | C\n* s | S | X | concept")  # level X doesn't exist
    with pytest.raises(CurriculumError):
        parse("== a | A | g\n-- c | C\n* s | S | S | x\n* s | S | S | y")  # duplicate id


# --- concept explanations ------------------------------------------------------------------


def test_every_explanation_belongs_to_a_section_and_every_section_with_equations_has_one():
    from curriculum.concepts import explanations

    sections = {s.id for b in load() for c in b.chapters for s in c.sections}
    ex = explanations()
    assert set(ex) <= sections
    assert all(s in ex for s in sections if in_section(s))
    assert all(len(v["idea"]) > 60 and v["watch"] and v["example"] for v in ex.values())


def test_malformed_explanations_are_refused():
    from curriculum.concepts import ExplanationError, parse

    with pytest.raises(ExplanationError):
        parse("@ a.b.c\nidea: x\nwatch: y")  # no example
    with pytest.raises(ExplanationError):
        parse("idea: x")  # no section
    with pytest.raises(ExplanationError):
        parse("@ a.b.c\nidea: x\nidea: y\nwatch: w\nexample: e")  # a field twice
