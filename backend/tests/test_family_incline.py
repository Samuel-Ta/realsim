"""The incline, the reference family: physics against hand calculations, the scene contract and the lesson.

Hand benchmarks (g = 9.81, m = 5 kg, L = 3 m, from rest at the top unless stated):
- 30°, μs 0.4, μk 0.3: slides (tan30° = 0.577 > 0.4); a = g(sin30° − 0.3·cos30°) = 2.3563 m/s²;
  t = √(2L/a) = 1.5957 s; v = a·t = 3.760 m/s; holds up to θ* = atan 0.4 = 21.80°.
- 30°, μs 0.7: holds; friction = m·g·sin30° = 24.525 N; N = m·g·cos30° = 42.479 N; θ* = atan 0.7 = 34.99°.
- Pushed up a 25° slope at 4 m/s, μk 0.2: slows at g(sin25° + 0.2·cos25°) = 5.9241 m/s², stops after
  4/5.9241 = 0.6752 s and 16/(2·5.9241) = 1.3504 m. tan25° = 0.466: μs 0.5 holds it there; μs 0.3 lets it slide
  back down at g(sin25° − 0.2·cos25°) = 2.3348 m/s².
- Solid ball rolling down 20°: a = 5/7·g·sin20° = 2.3966 m/s²; v at the bottom = √(2aL) = 3.792 m/s.
  Rolls while μs ≥ 2/7·tanθ, i.e. up to θ* = atan(3.5·μs).
- Solid ball on 60°, μs 0.1, μk 0.08: 2/7·tan60° = 0.495 > 0.1, so it slides while rotating:
  a = g(sin60° − 0.08·cos60°) = 8.1033 m/s², α = 5·μk·g·cos60°/(2r).
- Ball launched sliding without spin at 2 m/s on 10°, μs = μk = 0.5: slip speed falls at
  g(μk·cos10°·(1 + 1/k) − sin10°) = 15.204 m/s², so it grips after 2/15.204 = 0.1315 s and then rolls.
"""

import math

import numpy as np
import pytest

from families.incline import FAMILY, InclineParams, InclineSpec, Model, from_spec, solve
from mechanics.math.vectors import vec
from mechanics.statics.equilibrium import Body, free_component, push, solve_equilibrium
from mechanics.forces.force import weight
from simulation.scene import SCHEMA_VERSION
from simulation.timeline import run
from teaching.actions import LessonError, validate_lesson

G = 9.81


def results(scene):
    return {q.id: q.value for q in scene.educational.results}


def test_block_slides_with_kinetic_friction():
    s = solve(InclineParams())
    r = results(s)
    a = G * (0.5 - 0.3 * math.cos(math.radians(30)))
    assert s.educational.regime.name == "kinetic sliding"
    assert r["a0"] == pytest.approx(a) and r["a0"] == pytest.approx(2.3563, abs=1e-4)
    assert r["t_bottom"] == pytest.approx(math.sqrt(2 * 3 / a), rel=1e-9)
    assert r["v_bottom"] == pytest.approx(a * math.sqrt(2 * 3 / a), rel=1e-9)
    assert r["angle_crit"] == pytest.approx(math.degrees(math.atan(0.4)), abs=1e-9)
    assert "21.8" in s.educational.regime.threshold


def test_block_holds_when_friction_is_enough():
    s = solve(InclineParams(mu_s=0.7, mu_k=0.5))
    r = results(s)
    assert s.educational.regime.name == "static hold" and s.timeline.stop_reason == "holds"
    assert r["f_holds"] == pytest.approx(5 * G * 0.5)
    assert r["N"] == pytest.approx(5 * G * math.cos(math.radians(30)))
    assert r["angle_crit"] == pytest.approx(math.degrees(math.atan(0.7)), abs=1e-9)
    assert all(c.ok for c in s.checks) and any(c.name == "ΣF = 0 while holding" for c in s.checks)
    assert s.educational.predictions[0]["answer"] == "no"


def test_regime_switches_exactly_at_the_friction_angle():
    crit = math.degrees(math.atan(0.4))
    assert solve(InclineParams(angle_deg=crit - 1e-6)).educational.regime.name == "static hold"
    assert solve(InclineParams(angle_deg=crit + 1e-6)).educational.regime.name == "kinetic sliding"


def test_pushed_up_stops_then_holds_or_slides_back():
    a_up = G * (math.sin(math.radians(25)) + 0.2 * math.cos(math.radians(25)))
    s = solve(InclineParams(angle_deg=25, mu_s=0.5, mu_k=0.2, initial_speed_m_s=-4))
    r = results(s)
    assert r["a0"] == pytest.approx(a_up) and r["t_stop"] == pytest.approx(4 / a_up, rel=1e-9) and r["d_stop"] == pytest.approx(16 / (2 * a_up), rel=1e-9)
    assert [e.type for e in s.timeline.events] == ["stops"]
    stop = s.timeline.events[0]
    assert stop.post.bodies["body"].v == pytest.approx((0, 0, 0))
    back = solve(InclineParams(angle_deg=25, mu_s=0.3, mu_k=0.2, initial_speed_m_s=-4))
    assert [e.type for e in back.timeline.events][:2] == ["reverses", "reaches_bottom"]
    seg = back.timeline.segments[1]
    a_down = G * (math.sin(math.radians(25)) - 0.2 * math.cos(math.radians(25)))
    d = np.array(seg.samples[0].bodies["body"].a)
    assert np.linalg.norm(d) == pytest.approx(a_down)
    # position continuous through the stop, and the regime card's threshold isn't claimed for a moving start
    assert back.timeline.events[0].pre.bodies["body"].p == pytest.approx(back.timeline.events[0].post.bodies["body"].p)


def test_ball_rolls_without_slipping():
    s = solve(InclineParams(body="round", angle_deg=20))
    r = results(s)
    a = 5 / 7 * G * math.sin(math.radians(20))
    assert s.educational.regime.name == "rolling without slipping"
    assert r["a0"] == pytest.approx(a) and r["v_bottom"] == pytest.approx(math.sqrt(2 * a * 3), rel=1e-9)
    assert r["angle_crit"] == pytest.approx(math.degrees(math.atan(3.5 * 0.4)), abs=1e-6)
    # rolling: v = ω·r at every sample
    radius = InclineParams(body="round").size
    for seg in s.timeline.segments:
        for smp in seg.samples:
            v = np.linalg.norm(smp.bodies["body"].v)
            w = abs(smp.bodies["body"].w[2])
            assert v == pytest.approx(w * radius, abs=1e-9)


def test_ball_slides_while_rotating_when_grip_is_short():
    p = InclineParams(body="round", angle_deg=60, mu_s=0.1, mu_k=0.08)
    s = solve(p)
    assert s.educational.regime.name == "sliding while rotating"
    r = results(s)
    assert r["a0"] == pytest.approx(G * (math.sin(math.radians(60)) - 0.08 * 0.5))
    smp = s.timeline.segments[0].samples[5].bodies["body"]
    alpha = 5 * 0.08 * G * 0.5 / (2 * p.size)
    # ω grows at α: compare two samples
    s2 = s.timeline.segments[0].samples[50]
    dt = s2.t - s.timeline.segments[0].samples[5].t
    assert abs(s2.bodies["body"].w[2] - smp.w[2]) / dt == pytest.approx(alpha, rel=1e-9)
    assert all(c.ok for c in s.checks)  # energy including the work done by kinetic friction


def test_sliding_ball_grips_and_starts_rolling():
    p = InclineParams(body="round", angle_deg=10, mu_s=0.5, mu_k=0.5, slope_length_m=10)
    m = Model(p)
    tl = run(m.regime("slides_spinning_down"), np.array([0.0, 2.0, 0.0, 0.0, 0.0]), 8.0, m.transition)
    grip = tl.events[0]
    k = 2 / 5
    t_hand = 2 / (G * (0.5 * math.cos(math.radians(10)) * (1 + 1 / k) - math.sin(math.radians(10))))
    assert grip.type == "starts_rolling" and grip.time == pytest.approx(t_hand, rel=1e-9) and t_hand == pytest.approx(0.1315, abs=1e-4)
    after = grip.post_state.bodies["body"]
    assert np.linalg.norm(after.velocity) == pytest.approx(abs(after.angular_velocity[2]) * m.r)
    assert tl.segments[1].regime == "rolls"


def test_world_axes_and_slope_axes_agree():
    # the same held block solved by the general equilibrium solver in world axes
    p = InclineParams(mu_s=0.7, mu_k=0.5)
    m = Model(p)
    r = solve_equilibrium(
        [Body("b", vec())],
        [weight("b", p.mass_kg, vec(), p.g)],
        [push("N", "N", "b", vec(), m.n), free_component("f", "f", "b", vec(), m.d, kind="friction")],
    )
    res = results(solve(p))
    assert r.value("N") == pytest.approx(res["N"]) and abs(r.value("f")) == pytest.approx(res["f_holds"])


def test_units_dont_change_the_answer():
    base, _, _ = from_spec(InclineSpec(body="block", mass={"value": 5, "unit": "kg"}, angle={"value": 30, "unit": "deg"}, mu_s=0.4, mu_k=0.3))
    grams, _, _ = from_spec(InclineSpec(body="block", mass={"value": 5000, "unit": "g"}, angle={"value": math.pi / 6, "unit": "rad"}, mu_s=0.4, mu_k=0.3))
    assert results(solve(base))["a0"] == pytest.approx(results(solve(grams))["a0"])
    with pytest.raises(ValueError):
        InclineSpec(mass={"value": 5, "unit": "N"})  # a force isn't a mass


def test_from_spec_marks_what_came_from_the_problem():
    p, given, assumed = from_spec(InclineSpec(body="ball", angle={"value": 20, "unit": "deg"}, frictionless=False))
    assert p.body == "round" and p.shape == "solid_sphere"
    assert given == ["angle_deg"] and "mass_kg" in assumed and "mu_s" in assumed
    p, given, _ = from_spec(InclineSpec(body="block", angle={"value": 20, "unit": "deg"}, frictionless=True))
    assert p.mu_s == p.mu_k == 0 and "mu_s" in given


def test_scene_graph_round_trips_and_keeps_layers_apart():
    s = solve(InclineParams())
    again = type(s).model_validate_json(s.model_dump_json())
    assert again == s and s.schema_version == SCHEMA_VERSION
    # display sizes live in the visual layer only; physical magnitudes are untouched by them
    phys = {f.id: f.magnitude for f in s.physical.forces}
    for d in s.visual.forces:
        assert d.length > 0 and d.force_id in phys
    w = next(f for f in s.physical.forces if f.id == "W")
    assert w.magnitude == pytest.approx(5 * G)


def test_the_lesson_validates_and_cites_only_real_ids():
    for p in (InclineParams(), InclineParams(mu_s=0.7, mu_k=0.5), InclineParams(body="round", angle_deg=20), InclineParams(angle_deg=25, mu_s=0.3, mu_k=0.2, initial_speed_m_s=-4)):
        s = solve(p)
        acts = validate_lesson(s.educational.lesson, s)
        assert acts[0].type == "show_scene" and any(a.type == "decompose" for a in acts)


def test_lessons_cannot_change_physics():
    s = solve(InclineParams())
    good = s.educational.lesson[:2]
    for bad in (
        {"id": "x", "type": "grow_force", "target": "W", "params": {"value": 100}},  # no such field
        {"id": "x", "type": "set_force", "target": "W"},  # no such action
        {"id": "x", "type": "grow_force", "target": "W", "magnitude": 5},  # no such field
        {"id": "x", "type": "focus", "target": "body", "position": [0, 0, 0]},
        {"id": "x", "type": "grow_force", "target": "made_up_force"},
        {"id": "x", "type": "decompose", "target": "W", "params": {"frame": "nowhere"}},
        {"id": "x", "type": "say", "say": "", "clock": "event", "on_event": "e1"},
    ):
        with pytest.raises(LessonError):
            validate_lesson([*good, bad], s)


def test_compare_card_names_the_regime_change_and_threshold():
    old_p, new_p = InclineParams(angle_deg=20), InclineParams(angle_deg=35)
    card = FAMILY.compare(old_p, solve(old_p), new_p, solve(new_p))
    assert card["regime"] == {"from": "static hold", "to": "kinetic sliding"}
    assert card["inputs"] == [{"id": "angle_deg", "symbol": "θ", "from": 20.0, "to": 35.0, "unit": "°"}]
    assert "21.8" in card["reason"]
    a = next(v for v in card["values"] if v["id"] == "a0")
    assert a["from"] == 0 and a["to"] == pytest.approx(G * (math.sin(math.radians(35)) - 0.3 * math.cos(math.radians(35))))
