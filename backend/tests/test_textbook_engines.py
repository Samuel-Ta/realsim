"""The engines that recreate Ethiopian Grade 11/12 textbook figures reproduce the books' worked values
and pass their own independent checks."""

import pytest
from fastapi.testclient import TestClient

import api
from engines.registry import ENGINES

client = TestClient(api.app)


def results(fig):
    return {r.id: r.value for r in fig.readouts if r.source == "result"}


@pytest.mark.parametrize("name", ["projectile", "atwood", "ballistic"])
def test_every_preset_passes_its_checks(name):
    e = ENGINES[name]
    for _, params in [("default", {}), *e.presets]:
        fig = e.run(params)
        assert fig.checks and all(c.ok for c in fig.checks), [c.name for c in fig.checks if not c.ok]
        assert fig.animation and len(fig.animation.frames) > 10


def test_grade12_figure_2_5_ranges():
    a = results(ENGINES["projectile"].run({"compare": "speed"}))  # 30, 40, 50 m/s at 45°
    assert [round(a[f"R{i}"], 1) for i in range(3)] == [91.8, 163.3, 255.1]  # the book: 91.8 m, 163 m, 255 m
    b = results(ENGINES["projectile"].run({"compare": "angle"}))  # 50 m/s at 15°, 45°, 75°
    assert round(b["R0"]) == 128 and round(b["R1"]) == 255 and b["R0"] == pytest.approx(b["R2"])


def test_grade11_figure_4_27_atwood():
    r = results(ENGINES["atwood"].run({"m1": 4, "m2": 6}))
    assert r["a"] == pytest.approx(1.96) and r["T"] == pytest.approx(47.04)  # the book: 1.96 m/s², 47 N


def test_ballistic_pendulum_conserves_momentum_then_energy():
    r = results(ENGINES["ballistic"].run({"m_bullet": 0.01, "v_bullet": 300, "m_block": 2.0}))
    vf = 0.01 * 300 / 2.01
    assert r["vf"] == pytest.approx(vf) and r["h"] == pytest.approx(vf**2 / (2 * 9.8))


def test_engines_api_lists_and_runs_them():
    names = {e["name"] for e in client.get("/api/engines").json()}
    assert {"projectile", "atwood", "ballistic"} <= names
    fig = client.post("/api/engines/atwood/run", json={"m1": 4, "m2": 6}).json()
    assert fig["engine"] == "atwood" and all(c["ok"] for c in fig["checks"])
