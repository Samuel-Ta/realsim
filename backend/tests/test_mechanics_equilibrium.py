"""Equilibrium solver: hand-calculated benchmarks and every verdict.

Benchmarks (worked by hand before the code):
- Two cables, angles measured from the horizontal: cable 1 up-left at 30°, cable 2 up-right at 45°,
  holding 10 kg (W = 98.1 N). T1 = W·cos45°/sin75° = 71.814 N, T2 = W·cos30°/sin75° = 87.954 N.
- Three cables in 3D, directions u1 = (1,1,1)/√3, u2 = (−1,1,1)/√3, u3 = (0,1,−1)/√2 holding W:
  x: T1 = T2 = T; z: 2T/√3 = T3/√2; y: 4T/√3 = W, so T = W·√3/4 = 42.479 N and T3 = 69.367 N.
- Symmetric tripod of cables, each 30° from vertical: T = W/(3·cos30°) = 37.757 N.
- Simply supported beam, L = 4 m, P = 1000 N at mid-span: Ay = By = 500 N, Ax = 0.
"""

import math

import numpy as np
import pytest

from mechanics.forces.force import Force, weight
from mechanics.math.vectors import EX, EY, from_horizontal, unit, vec
from mechanics.statics.equilibrium import (
    Action,
    Body,
    Inequality,
    Unknown,
    effective_rank,
    free_component,
    push,
    solve_equilibrium,
    tension,
)

W = 10 * 9.81
RING = Body("ring", vec())


def cables_30_45(scale=1.0):
    return solve_equilibrium(
        [RING],
        [weight("ring", 10, vec(), 9.81 * scale)],
        [
            tension("T1", "T₁", "ring", vec(), from_horizontal(30, towards="left")),
            tension("T2", "T₂", "ring", vec(), from_horizontal(45, towards="right")),
        ],
    )


def test_two_cables_from_the_textbook():
    r = cables_30_45()
    assert r.verdict == "unique" and r.nullity == 0
    assert r.value("T1") == pytest.approx(W * math.cos(math.radians(45)) / math.sin(math.radians(75)), rel=1e-12)
    assert r.value("T1") == pytest.approx(71.814, abs=5e-4)
    assert r.value("T2") == pytest.approx(87.954, abs=5e-4)


def test_three_cables_in_3d():
    us = [unit(vec(1, 1, 1)), unit(vec(-1, 1, 1)), unit(vec(0, 1, -1))]
    r = solve_equilibrium(
        [RING], [weight("ring", 10, vec(), 9.81)], [tension(f"T{i + 1}", f"T{i + 1}", "ring", vec(), u) for i, u in enumerate(us)], planar=False
    )
    assert r.verdict == "unique"
    t = W * math.sqrt(3) / 4
    assert r.value("T1") == pytest.approx(t) and r.value("T2") == pytest.approx(t)
    assert r.value("T3") == pytest.approx(2 * math.sqrt(2) / math.sqrt(3) * t)
    assert (r.value("T1"), r.value("T3")) == pytest.approx((42.479, 69.367), abs=1e-3)


def test_symmetric_tripod():
    dirs = []
    for k in range(3):
        a = 2 * math.pi * k / 3
        dirs.append(unit(vec(math.cos(a) * math.tan(math.radians(30)), 1.0, math.sin(a) * math.tan(math.radians(30)))))
    r = solve_equilibrium([RING], [weight("ring", 10, vec(), 9.81)], [tension(f"T{k}", "T", "ring", vec(), d) for k, d in enumerate(dirs)], planar=False)
    for k in range(3):
        assert r.value(f"T{k}") == pytest.approx(W / (3 * math.cos(math.radians(30))))


def beam(length=4.0, load=1000.0):
    body = Body("beam", vec(), rigid=True)
    loads = [Force("P", "applied", "beam", vec(length / 2), vec(0, -load), "P")]
    unknowns = [
        free_component("Ax", "Aₓ", "beam", vec(0), EX),
        free_component("Ay", "A_y", "beam", vec(0), EY),
        push("By", "B_y", "beam", vec(length), EY, kind="reaction"),
    ]
    return solve_equilibrium([body], loads, unknowns)


def test_simply_supported_beam():
    r = beam()
    assert r.verdict == "unique"
    assert r.value("Ay") == pytest.approx(500) and r.value("By") == pytest.approx(500)
    assert r.value("Ax") == pytest.approx(0, abs=1e-9)


def test_verdict_doesnt_depend_on_units():
    # kN and mm instead of N and m: same verdict, values scale with the force unit only
    a, b = beam(4.0, 1000.0), beam(4000.0, 1.0)
    assert a.verdict == b.verdict == "unique" and a.rank == b.rank
    assert b.value("Ay") == pytest.approx(a.value("Ay") / 1000)
    big = cables_30_45(scale=1000.0)
    assert big.verdict == "unique" and big.value("T1") == pytest.approx(cables_30_45().value("T1") * 1000)


def test_inconsistent_equations_are_infeasible():
    # a hanging ring held only by a horizontal force: nothing can carry the weight
    r = solve_equilibrium([RING], [weight("ring", 10, vec(), 9.81)], [free_component("H", "H", "ring", vec(), EX)])
    assert r.verdict == "infeasible" and r.rank_augmented > r.rank


def test_a_cable_that_would_have_to_push_is_infeasible():
    r = solve_equilibrium(
        [RING],
        [weight("ring", 10, vec(), 9.81)],
        [
            tension("T1", "T₁", "ring", vec(), from_horizontal(30, towards="left", up=False)),
            tension("T2", "T₂", "ring", vec(), from_horizontal(30, towards="right", up=False)),
        ],
    )
    assert r.verdict == "infeasible"
    assert any("T₁" in v and "can only pull" in v for v in r.violations)


def test_three_cables_in_a_plane_share_the_load_within_a_range():
    # 30° from horizontal left and right, and one vertical: T1 = T3 = t, Tv = W − t, t ∈ [0, W]
    r = solve_equilibrium(
        [RING],
        [weight("ring", 10, vec(), 9.81)],
        [
            tension("T1", "T₁", "ring", vec(), from_horizontal(30, towards="left")),
            tension("Tv", "T_v", "ring", vec(), EY),
            tension("T3", "T₃", "ring", vec(), from_horizontal(30, towards="right")),
        ],
    )
    assert r.verdict == "bounded_indeterminate" and r.nullity == 1
    assert r.ranges["T1"] == pytest.approx((0, W), abs=1e-6)
    assert r.ranges["Tv"] == pytest.approx((0, W), abs=1e-6)
    assert r.values["T1"] is None and set(r.free_unknowns) == {"T1", "Tv", "T3"}


def test_limits_can_make_an_indeterminate_system_unique():
    # two slack-able ropes pulling opposite ways, no load: equalities allow T1 = T2 = anything,
    # but a rope can't push, and nothing forces them taut... except they must be equal and ≥ 0:
    # with an upper limit of 0 on one (it's slack by construction) both are exactly 0.
    r = solve_equilibrium(
        [RING],
        [],
        [
            tension("T1", "T₁", "ring", vec(), EX),
            Unknown("T2", "tension", "T₂", (Action("ring", -EX, vec()),), lower=0.0, upper=0.0),
        ],
    )
    assert r.nullity == 1 and r.verdict == "unique"
    assert r.value("T1") == pytest.approx(0, abs=1e-9) and r.value("T2") == pytest.approx(0, abs=1e-9)


def test_partially_unbounded_and_unbounded():
    load = [weight("ring", 10, vec(), 9.81)]
    v = free_component("V", "V", "ring", vec(), EY)
    h1 = free_component("H1", "H₁", "ring", vec(), EX)
    h2 = free_component("H2", "H₂", "ring", vec(), -EX)
    r = solve_equilibrium([RING], load, [v, h1, h2])
    assert r.verdict == "partially_unbounded"
    assert r.value("V") == pytest.approx(W)
    assert r.ranges["H1"] == (None, None)
    r = solve_equilibrium([RING], [], [h1, h2])
    assert r.verdict == "unbounded"


def test_two_feet_share_friction_within_ranges():
    # a box on two feet at x = ±0.5 m, pushed at height 0.5 m by P = 20 N, W = 100 N, μ = 0.5.
    # Hand: N2 = 60, N1 = 40 (unique); f1 + f2 = −20 with |f1| ≤ 20, |f2| ≤ 30, so
    # f1 ∈ [−20, 10] and f2 ∈ [−30, 0].
    box = Body("box", vec(), rigid=True)
    loads = [Force("P", "applied", "box", vec(0, 0.5), vec(20, 0), "P"), Force("W", "gravity", "box", vec(0, 0.25), vec(0, -100), "W")]
    unknowns = [
        push("N1", "N₁", "box", vec(-0.5), EY),
        push("N2", "N₂", "box", vec(0.5), EY),
        free_component("f1", "f₁", "box", vec(-0.5), EX, kind="friction"),
        free_component("f2", "f₂", "box", vec(0.5), EX, kind="friction"),
    ]
    mu = 0.5
    ineq = [
        Inequality({"f1": 1, "N1": -mu}, 0, "friction at foot 1 is at most μ·N₁"),
        Inequality({"f1": -1, "N1": -mu}, 0, "friction at foot 1 is at most μ·N₁"),
        Inequality({"f2": 1, "N2": -mu}, 0, "friction at foot 2 is at most μ·N₂"),
        Inequality({"f2": -1, "N2": -mu}, 0, "friction at foot 2 is at most μ·N₂"),
    ]
    r = solve_equilibrium([box], loads, unknowns, ineq)
    assert r.verdict == "bounded_indeterminate"
    assert r.value("N1") == pytest.approx(40) and r.value("N2") == pytest.approx(60)
    assert r.ranges["f1"] == pytest.approx((-20, 10), abs=1e-6)
    assert r.ranges["f2"] == pytest.approx((-30, 0), abs=1e-6)
    # push harder than friction can resist: P = 60 > μ·W = 50
    loads[0] = Force("P", "applied", "box", vec(0, 0.5), vec(60, 0), "P")
    assert solve_equilibrium([box], loads, unknowns, ineq).verdict == "infeasible"


def test_effective_rank_uses_a_relative_tolerance():
    a = np.array([[1.0, 2.0], [2.0, 4.0 + 1e-17]])
    assert effective_rank(a)[0] == 1
    assert effective_rank(np.diag([1e6, 1e-3]))[0] == 2


def test_coordinate_invariance_under_rotation():
    # rotating the whole problem (loads and cable directions) leaves the tensions unchanged
    from mechanics.math import rotations as rot

    q = rot.normalize(np.array([0.9, 0.2, -0.3, 0.25]))
    us = [unit(vec(1, 1, 1)), unit(vec(-1, 1, 1)), unit(vec(0, 1, -1))]
    g = rot.rotate(q, vec(0, -W))
    r = solve_equilibrium(
        [RING],
        [Force("W", "gravity", "ring", vec(), g)],
        [tension(f"T{i}", "T", "ring", vec(), rot.rotate(q, u)) for i, u in enumerate(us)],
        planar=False,
    )
    assert r.value("T0") == pytest.approx(W * math.sqrt(3) / 4)
