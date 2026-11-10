"""Buddy in the 3D lab: the AI's lesson is checked by code before it reaches the renderer."""

from fastapi.testclient import TestClient

import api
import llm
from teaching.ask import ONLY_THIS_PROBLEM, AskScript

client = TestClient(api.app)
BODY = {"family": "incline", "params": {}}  # 5 kg block, 30°, μs 0.4, μk 0.3: slides at 2.36 m/s²


def fake(monkeypatch, steps):
    seen = {}

    def structured(system, guide, messages, schema, role, **kw):
        seen["messages"] = messages
        seen["kw"] = kw
        return AskScript(steps=steps)

    monkeypatch.setattr(llm, "_structured", structured)
    return seen


def ask(q):
    return client.post("/api/lesson/ask", json={**BODY, "question": q}).json()


def test_a_good_answer_passes_through_and_sees_only_the_solution(monkeypatch):
    seen = fake(monkeypatch, [
        {"say": "Gravity pulls it down.", "action": "grow_force", "target": "W"},
        {"say": "Part of it points along the slope.", "action": "decompose", "target": "W"},
        {"say": "It speeds up at 2.36 metres per second squared.", "action": "show_answer", "target": "a0"},
    ])
    out = ask("Why does it slide?")
    assert out["source"] == "ai" and out["guards"] == []
    assert [a["type"] for a in out["lesson"]] == ["grow_force", "decompose", "show_answer"]
    assert out["lesson"][1]["params"]["frame"] == "incline"  # filled in by code from the scene
    assert '"a0"' in seen["messages"][0]["content"] and seen["kw"]["max_tokens"] == llm.LESSON_MAX_TOKENS


def test_made_up_targets_and_numbers_are_removed(monkeypatch):
    fake(monkeypatch, [
        {"say": "Look at the rope.", "action": "grow_force", "target": "T_rope"},
        {"say": "It accelerates at 7.5 metres per second squared.", "action": "show_answer", "target": "a0"},
        {"say": "Friction is what holds it back.", "action": "highlight_contact", "target": "contact"},
    ])
    out = ask("Why does it slide?")
    assert any("isn't in this problem" in g for g in out["guards"]) and any("numbers" in g for g in out["guards"])
    assert all("7.5" not in a.get("say", "") for a in out["lesson"])
    assert out["lesson"][-1]["type"] == "highlight_contact"


def test_off_topic_questions_are_declined(monkeypatch):
    fake(monkeypatch, [{"say": "The capital of France is Paris.", "action": "say"}])
    out = ask("What's the capital of France?")
    assert [a["say"] for a in out["lesson"]] == [ONLY_THIS_PROBLEM]


def test_an_answer_without_a_picture_gets_the_forces(monkeypatch):
    fake(monkeypatch, [{"say": "It can't stay put on this slope.", "action": "say"}])
    out = ask("Why doesn't it stay put?")
    assert out["lesson"][0]["type"] == "focus" and any(a["type"] == "grow_force" for a in out["lesson"])
    assert any("picture" in g for g in out["guards"])


def test_no_ai_means_the_code_written_lesson(monkeypatch):
    def down(*a, **k):
        raise llm.LLMNotConfigured("off")

    monkeypatch.setattr(llm, "_structured", down)
    out = ask("Why does it slide?")
    assert out["source"] == "code_ai_unavailable" and any(a["type"] == "decompose" for a in out["lesson"])


def test_spoken_lines_get_the_picture_they_describe(monkeypatch):
    fake(monkeypatch, [
        {"say": "Gravity pulls it down.", "action": "say"},
        {"say": "Part of that pull points along the slope.", "action": "say"},
        {"say": "Friction is too weak to hold it.", "action": "say"},
        {"say": "So it speeds up.", "action": "say"},
        {"say": "Watch it slide down.", "action": "say"},
    ])
    out = ask("Why does it slide?")
    assert [a["type"] for a in out["lesson"]] == ["grow_force", "decompose", "highlight_contact", "say", "play_motion"]
    assert any("matched" in g for g in out["guards"])
