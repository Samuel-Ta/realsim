"""Mystery experiments: each hidden effect shows up where the explanation says it does."""

import pytest
from fastapi.testclient import TestClient

import api
import mystery
import videos

client = TestClient(api.app)


@pytest.fixture(autouse=True)
def upload_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(videos, "UPLOAD_DIR", tmp_path)
    return tmp_path


def pt(p):
    return {"x": p[0], "y": p[1]}


def solve(video_id, stated, capture_fps=None):
    """Measure the mystery video with exact marks and compare it with the stated problem."""
    m = mystery.marks(video_id)
    body = {k: pt(v) for k, v in m.items() if k != "frame_index"}
    body.update(frame_index=m["frame_index"], ruler_length_m=mystery.RULER_M)
    if capture_fps:
        body["capture_fps"] = capture_fps
    measured = client.post(f"/api/videos/{video_id}/measure", json=body).json()
    assert measured["fit"] is not None, measured.get("fit_error")
    prediction = {"table_height_m": stated["table_height_m"], "launch_speed_m_s": stated["launch_speed_m_s"], "g_m_s2": 9.81}
    comp = client.post("/api/compare", json={"prediction": prediction, "trials": [measured["fit"]]}).json()
    rows = {r["id"]: r["verdict"] for r in comp["rows"]}
    checks = {c["id"]: (c["status"], c["title"]) for c in comp["checks"]}
    return rows, checks


def test_start_hides_the_answer():
    r = client.post("/api/mystery")
    assert r.status_code == 200
    case = r.json()
    assert case["video"]["synthetic"] is True and case["video"]["truth"] is None
    assert "cm above the floor" in case["problem"]
    assert {s["id"] for s in case["suspects"]} == {c.id for c in mystery.CASES}
    assert "case" not in case and "real" not in case and "marks" not in case


@pytest.mark.parametrize("case_id", [c.id for c in mystery.CASES])
def test_each_case_shows_up_where_the_explanation_says(case_id):
    video_id, told = mystery.create(seed=3, case_id=case_id)
    rows, checks = solve(video_id, told["stated"])
    revealed = mystery.reveal(video_id, case_id)
    assert revealed["correct"] and revealed["answer_id"] == case_id
    shown = {e: rows.get(e) or checks.get(e) for e in revealed["evidence"]}
    if case_id == "none":
        assert all(v == "agrees" for v in rows.values()), rows
    elif case_id in ("mars", "slowmo"):
        assert rows["g"] == "differs"
    elif case_id == "slower":
        assert rows["v0"] == "differs" and rows["landing_x"] == "differs"
        assert rows["landing_x_measured_inputs"] == "agrees"  # the physics is fine; the input was wrong
    elif case_id == "taller":
        assert rows["table_height"] == "differs"
    elif case_id == "tilted":
        assert checks["launch_angle"][0] == "flag"
    elif case_id == "rotated":
        assert checks["horizontal_accel"][1] == "Camera rotation corrected"
        assert rows["g"] == "agrees"
    assert all(shown.values()), shown


def test_slow_motion_case_is_solved_by_the_real_frame_rate():
    video_id, told = mystery.create(seed=4, case_id="slowmo")
    rows, _ = solve(video_id, told["stated"], capture_fps=120)
    assert rows["g"] == "agrees" and rows["v0"] == "agrees"


def test_reveal_endpoint_and_a_wrong_guess():
    video_id, _ = mystery.create(seed=5, case_id="taller")
    r = client.post(f"/api/mystery/{video_id}/reveal", json={"guess": "mars"})
    assert r.status_code == 200
    out = r.json()
    assert out["correct"] is False and out["answer_id"] == "taller"
    assert "taller" in out["explanation"] or "tall" in out["explanation"]
    assert out["real"]["table_height_m"] > 0


def test_reveal_needs_a_mystery_video():
    sample = client.post("/api/videos/sample").json()["video_id"]
    assert client.post(f"/api/mystery/{sample}/reveal", json={"guess": "none"}).status_code == 404
    assert client.post(f"/api/mystery/{'0' * 32}/reveal", json={"guess": "none"}).status_code == 404
