"""Buddy: scripts can only point at what the measurement contains, and it works with no AI at all."""

import json

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

import api
import buddy
import llm
from comparison import compare
from schemas import BuddyStep, Prediction
from synthetic import SceneConfig, generate
from test_comparison import measured_trial
from tracking import find_moving_ball

client = TestClient(api.app)
PRED = Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81)


def request(question="", **trial_kw):
    return {"compare": {"prediction": PRED.model_dump(), "trials": [measured_trial(**trial_kw).model_dump()]}, "question": question}


@pytest.fixture(autouse=True)
def ollama_env(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_URL", "http://ollama.test")


def fake_ollama(monkeypatch, steps):
    def post(url, json, timeout):
        import json as j

        return httpx.Response(200, json={"message": {"content": j.dumps({"steps": steps})}}, request=httpx.Request("POST", url))

    monkeypatch.setattr(llm.httpx, "post", post)


def test_tour_needs_no_ai_and_uses_the_measured_numbers(monkeypatch):
    def no_ai(*a, **k):
        raise AssertionError("the tour must not call an LLM")

    monkeypatch.setattr(llm.httpx, "post", no_ai)
    r = client.post("/api/buddy/tour", json=request(v0=1.3))
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["source"] == "code"
    actions = [s["action"] for s in out["steps"]]
    assert actions[:5] == ["play", "freeze", "velocity", "gravity", "ghost"]
    assert any(s["action"] == "row" and s["target"] in ("v0", "landing_x") for s in out["steps"])  # the biggest gap
    fit = measured_trial(v0=1.3)
    assert f"{fit.v0.value:.2f}" in out["steps"][1]["say"]
    assert f"{fit.g.value:.2f}" in out["steps"][3]["say"]


def test_tour_says_so_when_everything_agrees():
    steps = client.post("/api/buddy/tour", json=request()).json()["steps"]
    row = next(s for s in steps if s["action"] == "row")
    assert "agree" in row["say"]


def test_tour_mentions_a_flagged_check():
    steps = client.post("/api/buddy/tour", json=request(vy0=-0.3)).json()["steps"]
    assert any(s["action"] == "check" and s["target"] == "launch_angle" for s in steps)


def test_only_real_targets_survive():
    comp = compare(PRED, [measured_trial()])
    steps = [
        BuddyStep(say="Look at this row.", action="row", target="v0"),
        BuddyStep(say="And this imaginary one.", action="row", target="moon_phase"),
        BuddyStep(say="A check that doesn't exist.", action="check", target="vibes"),
        BuddyStep(say="Stop at some odd moment.", action="freeze", target="teatime"),
        BuddyStep(say="", action="play", target=None),
        BuddyStep(say="Replay.", action="play", target="v0"),
    ]
    kept, guards = buddy.check_script(steps, comp)
    assert [s.action for s in kept] == ["row", "freeze", "play"]
    assert kept[1].target == "middle" and kept[2].target is None
    assert "3 step(s)" in guards[0]


def test_ask_runs_the_ai_script_through_the_checks(monkeypatch):
    fake_ollama(
        monkeypatch,
        [
            {"say": "It may have left the edge more slowly than stated.", "action": "row", "target": "v0"},
            {"say": "Watch the pink arrow grow.", "action": "velocity", "target": None},
            {"say": "It lost exactly 0.37 metres per second to the wind.", "action": "say", "target": None},
            {"say": "This row is made up.", "action": "row", "target": "nope"},
        ],
    )
    out = client.post("/api/buddy/ask", json=request("Why did it land short?", v0=1.3)).json()
    assert out["source"] == "ai"
    assert [s["say"][:10] for s in out["steps"]] == ["It may hav", "Watch the "]
    assert any("isn't in your measurement" in g for g in out["guards"])
    assert any("numbers" in g for g in out["guards"])


def test_ask_sends_only_evidence_and_the_question(monkeypatch):
    sent = []

    def post(url, json, timeout):
        sent.append(json)
        import json as j

        return httpx.Response(200, json={"message": {"content": j.dumps({"steps": [{"say": "Hello.", "action": "say", "target": None}]})}}, request=httpx.Request("POST", url))

    monkeypatch.setattr(llm.httpx, "post", post)
    client.post("/api/buddy/ask", json=request("Why?"))
    messages = sent[0]["messages"]
    assert "Never state a cause as fact" in messages[0]["content"]
    assert "curve_x" not in json.dumps(messages) and messages[-1]["content"] == "Why?"
    assert sent[0]["options"]["num_predict"] == llm.BUDDY_MAX_TOKENS  # a small model can't write forever


def test_ask_falls_back_to_the_walk_through_without_ai(monkeypatch):
    def down(url, json, timeout):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(llm.httpx, "post", down)
    r = client.post("/api/buddy/ask", json=request("Why?"))
    assert r.status_code == 200
    out = r.json()
    assert out["source"] == "code_ai_unavailable"
    assert out["steps"][0]["action"] == "say" and out["steps"][1]["action"] == "play"


def test_ask_needs_a_question():
    assert client.post("/api/buddy/ask", json=request("   ")).status_code == 422


def test_finds_the_ball_to_point_at(tmp_path):
    cfg = SceneConfig(noise_sigma=4, blur=0.3)
    truth = generate(cfg, tmp_path / "v.mp4")
    frame, x, y = find_moving_ball(tmp_path / "v.mp4")
    f = truth.frames[frame]
    assert np.hypot(x - f["x_px"], y - f["y_px"]) < 15


def test_a_cut_off_answer_falls_back_to_the_walk_through(monkeypatch):
    def post(url, json, timeout):
        return httpx.Response(200, json={"message": {"content": '{"steps": [{"say": "It may'}}, request=httpx.Request("POST", url))

    monkeypatch.setattr(llm.httpx, "post", post)
    out = client.post("/api/buddy/ask", json=request("Why?")).json()
    assert out["source"] == "code_ai_unavailable" and out["steps"][1]["action"] == "play"


def test_a_question_about_something_else_is_not_answered(monkeypatch):
    fake_ollama(monkeypatch, [{"say": "The capital of France is Paris.", "action": "say", "target": None}])
    out = client.post("/api/buddy/ask", json=request("What's the capital of France?")).json()
    assert [s["say"] for s in out["steps"]] == [buddy.ONLY_THIS_EXPERIMENT]
    assert "Paris" not in str(out["steps"])


def test_a_gap_gets_a_hedged_cause_from_realsims_own_list(monkeypatch):
    fake_ollama(monkeypatch, [{"say": "It landed short of the prediction.", "action": "row", "target": "landing_x"}])
    out = client.post("/api/buddy/ask", json=request("Why did it land short?", v0=1.3)).json()
    last = out["steps"][-1]["say"]
    assert last.startswith("One thing that may explain it:") and any("possible cause" in g for g in out["guards"])


def test_a_hedged_cause_from_the_ai_is_kept_as_it_is(monkeypatch):
    fake_ollama(monkeypatch, [{"say": "It may have left the edge more slowly than stated.", "action": "row", "target": "v0"}])
    out = client.post("/api/buddy/ask", json=request("Why did it land short?", v0=1.3)).json()
    assert len(out["steps"]) == 1


def test_an_answer_without_a_picture_gets_the_biggest_gap(monkeypatch):
    fake_ollama(monkeypatch, [{"say": "It left the table more slowly than you said.", "action": "say", "target": None}])
    out = client.post("/api/buddy/ask", json=request("Why did it land shorter?", v0=1.3)).json()
    actions = [s["action"] for s in out["steps"]]
    assert actions[0] == "row" and "It left the table more slowly than you said." in [s["say"] for s in out["steps"]]
    assert out["steps"][-1]["say"].startswith("One thing that may explain it:")


def test_an_answer_without_a_picture_and_no_gap_shows_the_paths(monkeypatch):
    fake_ollama(monkeypatch, [{"say": "They agree well.", "action": "say", "target": None}])
    out = client.post("/api/buddy/ask", json=request("Did the ball match the prediction?")).json()
    assert [s["action"] for s in out["steps"]] == ["ghost", "say"]


def test_a_landing_gap_names_a_cause_in_the_inputs_and_speaks_it_cleanly(monkeypatch):
    fake_ollama(monkeypatch, [{"say": "It landed short.", "action": "row", "target": "landing_x"}])
    out = client.post("/api/buddy/ask", json=request("Why did it land short?", v0=1.3)).json()
    last = out["steps"][-1]["say"]
    assert "launch speed differing" in last and "(" not in last
