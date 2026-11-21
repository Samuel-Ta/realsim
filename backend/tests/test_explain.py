"""Explainers for any question: the rules hold whatever the AI writes."""

import pytest

import explain
import llm
from explain import ExplainDraft, ExplainRequest, Film, Line

FILMS = [
    Film(id="pendulum", title="Why a pendulum keeps perfect time", lines=[
        "A heavy ball and a light one. Which swings faster?", "This one is solid brass.", "This one is oak.",
        "You'd think the heavy one swings faster.", "Let go of both at once,", "and they stay perfectly in step.",
        "So what does change the timing? The length.", "A shorter string swings much faster.", "Now change the length yourself in the lab."]),
    Film(id="ramp", title="Why a block suddenly slides", lines=[
        "Why does a block sit still on a ramp, and then suddenly slide?", "Gravity pulls it straight down.",
        "Part of that pull runs down the slope.", "Even smooth wood is rough up close.", "That grip is friction.",
        "Tilt it far enough, and the grip gives way.", "Find the angle for yourself in the lab."]),
]


def req(q):
    return ExplainRequest(question=q, films=FILMS)


def test_keywords_pick_the_right_film(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: False)
    r = explain.plan(req("why does a longer pendulum swing slower?"))
    assert r.film == "pendulum" and r.source == "keywords"
    assert [l.shot for l in r.lines] == list(range(1, len(FILMS[0].lines) - 1))
    assert r.title == "Why does a longer pendulum swing slower?"
    r = explain.plan(req("what makes a box slide down a slope"))
    assert r.film == "ramp"


@pytest.mark.parametrize("ai", [False, True])
def test_unknown_topic_is_refused(monkeypatch, ai):
    # with or without an AI: a question that matches no film is declined, never force-fitted
    monkeypatch.setattr(llm, "is_configured", lambda: ai)
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: ExplainDraft(film="pendulum", intro="x", lines=[], outro="y"))
    with pytest.raises(explain.NotSure):
        explain.plan(req("what is the capital of france"))


def test_ai_lines_are_checked(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: True)
    draft = ExplainDraft(
        film="pendulum",
        intro="You want to know why a longer pendulum is slower.",
        lines=[
            Line(shot=3, say="Many people think weight sets the beat."),
            Line(shot=5, say="But both stay together for 10 swings."),  # a number: replaced by the film's own line
            Line(shot=2, say="Out of order."),  # out of order: dropped
            Line(shot=6, say="It is the length that sets the beat."),
            Line(shot=7, say="Shorter strings swing faster, longer ones slower."),
            Line(shot=8, say="The last shot can't be picked."),  # the closing shot: dropped
        ],
        outro="A longer string has further to swing, so each swing takes longer. Try it in the lab.",
    )
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: draft)
    r = explain.plan(req("why is a longer pendulum slower?"))
    assert r.source == "ai" and r.film == "pendulum"
    assert [l.shot for l in r.lines] == [3, 5, 6, 7]
    assert r.lines[1].say == FILMS[0].lines[5]
    assert not any(ch.isdigit() for l in r.lines for ch in l.say)
    assert r.notes


def test_ai_failure_falls_back_to_keywords(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: True)

    def boom(*a, **k):
        raise llm.LLMError("down")

    monkeypatch.setattr(llm, "_structured", boom)
    r = explain.plan(req("why does a block slide on a ramp"))
    assert r.film == "ramp" and r.source == "keywords" and r.notes


def test_ai_inventing_a_film_falls_back(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: True)
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: ExplainDraft(film="rockets", intro="x", lines=[], outro="y"))
    r = explain.plan(req("why does a pendulum keep time"))
    assert r.film == "pendulum" and r.source == "keywords"
