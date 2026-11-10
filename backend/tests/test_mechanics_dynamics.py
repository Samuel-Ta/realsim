"""Dynamics engine: generalized coordinates, constraints, contact, events and timelines.

Hand benchmarks:
- Pendulum, L = 1 m, g = 9.81: small-amplitude T = 2π·√(L/g) = 2.006 s; any amplitude
  T = 4·√(L/g)·K(k), k = sin(θ0/2) (complete elliptic integral of the first kind).
- Block on a frictionless table pulled by a hanging mass: a = m2·g/(m1 + m2), T = m1·m2·g/(m1 + m2).
- Atwood machine: a = (m1 − m2)·g/(m1 + m2).
- 30° incline, μs = 0.4, μk = 0.3: tan30° = 0.577 > 0.4, slides at a = g(sin30° − 0.3·cos30°) = 2.356 m/s².
  With μs = 0.7 it holds and friction = m·g·sin30°.
"""

import math

import numpy as np
import pytest
from scipy.special import ellipk

from mechanics.constraints.contact import single_contact
from mechanics.dynamics.generalized import ConstrainedSystem, ConstraintForce, GeneralizedSystem
from mechanics.math import frames
from mechanics.math.vectors import vec
from mechanics.numerical.integrators import Event, Tolerances, integrate
from simulation.state import BodyState, SimulationState
from simulation.timeline import Regime, run
from simulation.validation import energy_drift, no_penetration

G = 9.81


def pendulum(L=1.0):
    return GeneralizedSystem(1, M=lambda q: np.array([[1.0]]), G=lambda q: np.array([G / L * math.sin(q[0])]))


def period(theta0, L=1.0, tol=Tolerances()):
    sys = pendulum(L)
    # from rest at θ0 > 0, the first time θ crosses 0 going down is a quarter period
    seg = integrate(sys.rhs, np.array([theta0, 0.0]), 0.0, 10.0, [Event("bottom", lambda t, y: y[0], -1)], tol)
    return 4 * seg.t_end


def test_pendulum_period_small_and_large_amplitude():
    assert period(math.radians(1)) == pytest.approx(2 * math.pi * math.sqrt(1 / G), rel=1e-4)
    assert 2 * math.pi * math.sqrt(1 / G) == pytest.approx(2.006, abs=5e-4)
    th = math.radians(60)
    exact = 4 * math.sqrt(1 / G) * ellipk(math.sin(th / 2) ** 2)  # scipy's ellipk takes m = k²
    assert period(th) == pytest.approx(exact, rel=1e-9)


def test_integrator_error_shrinks_with_tolerance():
    th = math.radians(60)
    exact = 4 * math.sqrt(1 / G) * ellipk(math.sin(th / 2) ** 2)
    errs = [abs(period(th, tol=Tolerances(rtol=r, atol=r * 1e-2)) - exact) for r in (1e-4, 1e-7, 1e-10)]
    assert errs[0] > errs[1] > errs[2] and errs[2] < 1e-9


def pulley_minimal(m1, m2):
    # q = x: block 1 towards the pulley, hanging mass down by the same amount
    sys = GeneralizedSystem(1, M=lambda q: np.array([[m1 + m2]]), G=lambda q: np.array([-m2 * G]))
    return sys, lambda a: {"rope": ConstraintForce(float(m1 * a[0]), "unique")}  # tension from block 1's balance


def pulley_multiplier(m1, m2, length=2.0):
    # q = (x1, y2): block position along the table, hanging mass height; rope: x1 + y2 = const
    return ConstrainedSystem(
        2,
        M=lambda q: np.diag([m1, m2]),
        phi=lambda q, t: np.array([q[0] + q[1] - length]),
        J=lambda q, t: np.array([[1.0, 1.0]]),
        Jdot_qd=lambda q, qd, t: np.array([0.0]),
        names=("rope",),
        G=lambda q: np.array([0.0, m2 * G]),
    )


def test_pulley_two_ways_agree_on_motion_and_tension():
    m1, m2 = 3.0, 2.0
    a_hand, t_hand = m2 * G / (m1 + m2), m1 * m2 * G / (m1 + m2)
    sys, recover = pulley_minimal(m1, m2)
    r1 = sys.solve(0.0, np.array([0.0]), np.array([0.0]), recover)
    assert r1.accelerations[0] == pytest.approx(a_hand)
    assert r1.constraint_forces["rope"].value == pytest.approx(t_hand)
    cs = pulley_multiplier(m1, m2)
    r2 = cs.solve(0.0, np.array([0.5, 1.5]), np.array([0.0, 0.0]))
    assert r2.accelerations[0] == pytest.approx(a_hand) and r2.accelerations[1] == pytest.approx(-a_hand)
    assert r2.constraint_forces["rope"].status == "unique"
    assert r2.constraint_forces["rope"].value == pytest.approx(t_hand)
    # over time: same positions and velocities, rope length held
    s1 = integrate(sys.rhs, np.array([0.5, 0.0]), 0.0, 1.0)
    s2 = integrate(cs.rhs, np.array([0.5, 1.5, 0.0, 0.0]), 0.0, 1.0)
    assert s2.y_end[0] == pytest.approx(s1.y_end[0], abs=1e-9) and s2.y_end[2] == pytest.approx(s1.y_end[1], abs=1e-9)
    assert abs(s2.y_end[0] + s2.y_end[1] - 2.0) < 1e-9


def test_atwood_machine():
    m1, m2 = 5.0, 3.0
    # both hang: q = how far mass 1 has gone down; mass 1 heavier pulls down
    sys = GeneralizedSystem(1, M=lambda q: np.array([[m1 + m2]]), G=lambda q: np.array([-(m1 - m2) * G]))
    assert sys.qdd(0, np.array([0.0]), np.array([0.0]))[0] == pytest.approx((m1 - m2) * G / (m1 + m2))


def test_redundant_constraints_leave_forces_undetermined():
    m1, m2 = 3.0, 2.0
    cs = pulley_multiplier(m1, m2)
    twice = ConstrainedSystem(
        2, cs.M,
        phi=lambda q, t: np.array([q[0] + q[1] - 2.0, 2 * (q[0] + q[1] - 2.0)]),
        J=lambda q, t: np.array([[1.0, 1.0], [2.0, 2.0]]),
        Jdot_qd=lambda q, qd, t: np.zeros(2),
        names=("rope", "rope_again"),
        G=cs.G,
    )
    r = twice.solve(0.0, np.array([0.5, 1.5]), np.zeros(2))
    assert r.constraint_status == "redundant constraints"
    assert r.accelerations[0] == pytest.approx(m2 * G / (m1 + m2))  # the motion is still unique
    assert all(f.status == "indeterminate" and f.value is None for f in r.constraint_forces.values())


def incline_forces(theta, m=1.0):
    f = frames.incline(theta)
    return f, vec(0, -m * G)


def test_contact_decisions_on_an_incline():
    f, w = incline_forces(30)
    slides = single_contact(w, f.y, f.x, mu_s=0.4, mu_k=0.3)
    assert slides.regime == "slides" and slides.direction == 1
    a = (w @ f.x + slides.friction) / 1.0
    assert a == pytest.approx(G * (0.5 - 0.3 * math.cos(math.radians(30))))
    assert a == pytest.approx(2.356, abs=5e-4)
    holds = single_contact(w, f.y, f.x, mu_s=0.7, mu_k=0.5)
    assert holds.regime == "holds" and holds.friction == pytest.approx(-G * 0.5)
    assert holds.friction_needed == pytest.approx(G * 0.5) and holds.friction_available == pytest.approx(0.7 * G * math.cos(math.radians(30)))
    lifted = single_contact(w + vec(0, 2 * G), f.y, f.x, mu_s=0.7, mu_k=0.5)
    assert lifted.regime == "separates"
    # at exactly tanθ = μs it still holds (the threshold), just above it slides
    mu = math.tan(math.radians(30))
    assert single_contact(w, f.y, f.x, mu_s=mu, mu_k=0.3).regime == "holds"
    assert single_contact(w, f.y, f.x, mu_s=mu - 1e-6, mu_k=0.3).regime == "slides"
    with pytest.raises(ValueError):
        single_contact(w, f.y, f.x, mu_s=0.3, mu_k=0.4)


# --- A bouncing ball: impacts as events, position continuous, velocity jumps ---

R, E = 0.05, 0.8


def ball_state(t, y, regime="flight"):
    pos = vec(0, y[0])
    ke = 0.5 * y[1] ** 2
    pe = G * y[0]
    return SimulationState(t, {"ball": BodyState(pos, vec(0, y[1]), vec(0, -G))}, {"kinetic": ke, "potential": pe, "total": ke + pe}, regime)


def flight():
    return Regime("flight", lambda t, y: np.array([y[1], -G]), ball_state, [Event("floor", lambda t, y: y[0] - R, -1)])


def bounce(regime, event, t, y):
    v_after = -E * y[1]
    if v_after < 0.05:  # too small to see: it stops
        return None, np.array([R, 0.0]), "comes_to_rest", "the bounces have died away"
    return flight(), np.array([R, v_after]), "impact", f"bounces with e = {E}: speed after = e × speed before"


def test_bounces_flip_velocity_keep_position_and_never_enter_the_floor():
    tl = run(flight(), np.array([1.0, 0.0]), 5.0, bounce)
    impacts = [e for e in tl.events if e.type == "impact"]
    assert len(impacts) >= 3
    for e in impacts:
        pre, post = e.pre_state.bodies["ball"], e.post_state.bodies["ball"]
        assert post.position == pytest.approx(pre.position)  # continuous
        assert post.velocity[1] == pytest.approx(-E * pre.velocity[1])  # v+ = −e·v−
    # first impact at the free-fall time
    assert impacts[0].time == pytest.approx(math.sqrt(2 * (1.0 - R) / G), rel=1e-9)
    assert no_penetration(tl, "floor", lambda s: s.bodies["ball"].position[1] - R, tol=1e-9).ok
    # energy is conserved within each flight segment (the impacts remove it)
    first = type(tl)([tl.segments[0]], [], tl.segments[0].t1, "")
    assert energy_drift(first, 1e-9).ok


def test_frame_rate_does_not_change_the_physics():
    tl = run(flight(), np.array([1.0, 0.0]), 3.0, bounce)
    shared = np.arange(0, tl.t_end, 1 / 30)
    for fps in (30, 60, 120):
        times = np.arange(0, tl.t_end, 1 / fps)
        states = {round(t, 9): tl.state_at(float(t)) for t in times}
        for t in shared:
            s = states[round(float(t), 9)]
            ref = tl.state_at(float(t))
            assert s.bodies["ball"].position == pytest.approx(ref.bodies["ball"].position, abs=1e-12)


def test_interpolation_is_exact_for_constant_acceleration():
    tl = run(flight(), np.array([1.0, 0.0]), 0.3, bounce)
    for t in np.linspace(0, 0.3, 37):
        assert tl.state_at(float(t)).bodies["ball"].position[1] == pytest.approx(1.0 - 0.5 * G * t * t, abs=1e-12)


def test_a_static_regime_holds_until_the_end():
    hold = Regime("holds", None, lambda t, y: ball_state(t, y, "holds"))
    tl = run(hold, np.array([0.3, 0.0]), 2.0, bounce)
    assert tl.stop_reason == "holds" and tl.state_at(1.3).bodies["ball"].position[1] == pytest.approx(0.3)
