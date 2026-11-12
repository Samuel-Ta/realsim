"""The 2D engines: every configuration passes its own checks, and the numbers match hand calculations."""

import math

import pytest
from fastapi.testclient import TestClient

import api
from engines import circuits
from engines.registry import ENGINES

client = TestClient(api.app)


def configurations():
    for name, eng in ENGINES.items():
        yield name, {}
        for key, options in eng.choices.items():
            for value, _ in options:
                yield name, {key: value}
        for _, params in eng.presets:
            yield name, params


@pytest.mark.parametrize("name, params", list(configurations()), ids=lambda x: str(x))
def test_every_configuration_passes_its_checks(name, params):
    fig = ENGINES[name].run(params)
    assert fig.checks, "every engine checks itself"
    assert all(c.ok for c in fig.checks), [(c.name, c.value, c.tolerance) for c in fig.checks if not c.ok]
    assert fig.controls and fig.readouts


def _r(fig):
    return {x.id: x.value for x in fig.readouts}


def test_lens_and_mirror_images_by_hand():
    # f = 10 cm, u = 30 cm: 1/v = 1/10 − 1/30 → v = 15 cm, m = −0.5
    r = _r(ENGINES["optics"].run({"element": "converging_lens", "focal_length": 0.1, "object_distance": 0.3}))
    assert r["image_distance"] == pytest.approx(0.15) and r["magnification"] == pytest.approx(-0.5)
    # magnifying glass: u = 6 cm → v = −15 cm (virtual), m = 2.5
    r = _r(ENGINES["optics"].run({"element": "converging_lens", "focal_length": 0.1, "object_distance": 0.06}))
    assert r["image_distance"] == pytest.approx(-0.15) and r["magnification"] == pytest.approx(2.5)
    r = _r(ENGINES["optics"].run({"element": "concave_mirror", "focal_length": 0.1, "object_distance": 0.15}))
    assert r["image_distance"] == pytest.approx(0.3) and r["magnification"] == pytest.approx(-2.0)


def test_circuit_currents_by_hand():
    r = _r(ENGINES["circuits"].run({"topology": "series", "emf_1": 12, "internal_resistance": 0.5, "r_1": 4, "r_2": 6}))
    assert r["I_R1"] == pytest.approx(12 / 10.5)
    # two cells: mesh analysis by hand, [[7.5, −3], [−3, 9.5]]·J = [12, −6] → I₃ = J₁ − J₂ = 105/62.25
    r = _r(ENGINES["circuits"].run({"topology": "two_loop", "emf_1": 12, "emf_2": 6, "internal_resistance": 0.5, "r_1": 4, "r_2": 6, "r_3": 3}))
    assert r["I_R3"] == pytest.approx(105 / 62.25)


def test_a_broken_loop_description_is_reported_not_hidden(monkeypatch):
    real = circuits._netlist

    def broken(p):
        parts, wires, loops = real(p)
        return parts, wires, [["R3", "R2", "r2", "E2"], *loops[1:]]  # these parts don't join up in this order

    monkeypatch.setattr(circuits, "_netlist", broken)
    fig = ENGINES["circuits"].run({"topology": "two_loop"})
    assert not all(c.ok for c in fig.checks)


def test_pendulum_period_grows_with_amplitude_as_the_elliptic_integral_says():
    r = _r(ENGINES["pendulum"].run({"length": 1, "amplitude_deg": 30}))
    assert r["period_small"] == pytest.approx(2 * math.pi * math.sqrt(1 / 9.81))
    assert r["period_exact"] / r["period_small"] == pytest.approx(1.01741, rel=1e-4)  # tabulated: +1.74% at 30°
    r = _r(ENGINES["pendulum"].run({"length": 1, "amplitude_deg": 90}))
    assert r["period_exact"] / r["period_small"] == pytest.approx(1.18034, rel=1e-4)  # tabulated: +18.0% at 90°


def test_standing_wave_frequency():
    r = _r(ENGINES["waves"].run({"harmonic": 3, "length": 1.0, "tension": 100, "linear_density": 0.01}))
    assert r["wave_speed"] == pytest.approx(100) and r["frequency"] == pytest.approx(150)


def test_orbit_shapes():
    assert _r(ENGINES["orbits"].run({"speed_fraction": 1.0}))["eccentricity"] == pytest.approx(0, abs=1e-9)
    assert _r(ENGINES["orbits"].run({"speed_fraction": 1.2}))["eccentricity"] == pytest.approx(1.2**2 - 1)
    escaping = _r(ENGINES["orbits"].run({"speed_fraction": 1.45}))
    assert escaping["semi_major_axis"] is None and escaping["eccentricity"] > 1


def test_gas_pressure_is_well_above_the_ideal_value_when_the_molecules_are_big():
    r = _r(ENGINES["gas"].run({"particles": 40, "radius": 0.03, "seed": 3}))
    assert r["pressure_measured"] > 1.15 * r["pressure_ideal"]  # the molecules' size matters at this density


def test_engine_api():
    names = {e["name"] for e in client.get("/api/engines").json()}
    assert names == set(ENGINES)
    fig = client.post("/api/engines/optics/run", json={"element": "diverging_lens"}).json()
    assert fig["engine"] == "optics" and all(c["ok"] for c in fig["checks"])
    assert client.post("/api/engines/optics/run", json={"focal_length": -1}).status_code == 422
    assert client.post("/api/engines/nope/run", json={}).status_code == 404
