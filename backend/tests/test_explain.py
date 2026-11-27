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


# ---------- answers in words, for questions no film covers ----------

def areq(q):
    return explain.AnswerRequest(question=q, films=FILMS)


def test_word_answer_drops_numbers_and_units(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: True)
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: explain.AnswerDraft(
        answer="Sunlight is a mix of colours. Air scatters blue light the most. It travels 300000 km each second. "
               "So blue reaches your eyes from every part of the sky. The waves are about four hundred nanometres, roughly 0.4 microns",
        closest="pendulum", on_topic=True))
    r = explain.answer_in_words(areq("why is the sky blue"))
    assert r.source == "ai" and r.title == "Why is the sky blue?"
    assert "300000" not in r.answer and "0.4" not in r.answer and "km" not in r.answer
    assert r.answer.startswith("Sunlight is a mix of colours.") and "every part of the sky" in r.answer
    assert r.film == "pendulum"


def test_word_answer_rejects_unknown_film_and_off_topic(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: True)
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: explain.AnswerDraft(answer="Ice floats because it is less dense than water.", closest="volcano", on_topic=True))
    r = explain.answer_in_words(areq("why does ice float"))
    assert r.film is None  # 'volcano' is not one of the films, and no keyword matches
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: explain.AnswerDraft(answer="I answer physics questions. Ask me why or how something in the world works.", closest="ramp", on_topic=False))
    r = explain.answer_in_words(areq("what is the capital of france"))
    assert r.on_topic is False and r.film is None


def test_word_answer_without_ai(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: False)
    r = explain.answer_in_words(areq("why does a block slide down a slope"))
    assert r.source == "none" and r.film == "ramp" and "offline" in r.answer


# ---------- the film builder: same experiment, different worlds ----------
import builder  # noqa: E402
from engines import worlds  # noqa: E402


def test_worlds_engine_matches_nasa_for_every_world():
    keys = worlds.ORDER
    for i in range(0, len(keys), 4):
        four = (keys[i : i + 4] + ["earth"] * 4)[:4]
        fig = worlds.solve_worlds(worlds.WorldsParams(w1=four[0], w2=four[1], w3=four[2], w4=four[3]))
        assert all(c.ok for c in fig.checks), [c.name for c in fig.checks if not c.ok]
    assert abs(worlds.surface_g("earth") - 9.798) < 0.002 and abs(worlds.surface_g("jupiter") - 24.79) < 0.01


def test_builder_reads_questions_about_other_worlds():
    assert builder.read("why the weight is different at different planets") == ("weight", [])
    assert builder.read("How high could I jump on the Moon?") == ("jump", ["moon"])
    assert builder.read("Would a pendulum clock work on Mars?") == ("pendulum", ["mars"])
    # about orbits, or not about other worlds: not this template
    assert builder.read("Why doesn't the moon fall down?") is None
    assert builder.read("Why don't satellites orbit forever?") is None
    assert builder.read("Why is the sky blue?") is None
    assert builder.four(["mars"]) == ["earth", "mars", "moon", "jupiter"]


def test_built_film_numbers_come_from_the_engine(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: False)
    film = builder.build(builder.BuildRequest(question="How much would I weigh on Mars?"))
    assert film.params["experiment"] == "weight" and film.checks_passed == film.checks_total
    said = " ".join(s.say for s in film.shots)
    weights = {r["id"]: r["value"] for r in film.readouts}
    for i in range(1, 5):
        assert f"{weights[f'r{i}']:.0f} newtons" in said  # every weight in the script is the engine's
    assert film.shots[0].toby and film.shots[1].kind == "run"


def test_builder_declines_other_questions():
    import pytest

    with pytest.raises(builder.NoTemplate):
        builder.build(builder.BuildRequest(question="Why does a lens flip the picture?"))


# ---------- the film builder: change one thing in a lab ----------


def test_whatif_reads_which_lab_and_what_changes():
    lab, knob = builder.read_whatif("What happens to a pendulum if the string is longer?")
    assert lab == "pendulum" and knob.id == "length"
    lab, knob = builder.read_whatif("What happens to a gas when you heat it?")
    assert lab == "gas" and knob.id == "temperature"
    assert builder.read_whatif("What if the bullet is faster?")[0] == "ballistic"
    # questions a ready-made film answers as they are, with nothing changed
    assert builder.read_whatif("Why does a balloon shrink in the freezer?") is None
    assert builder.read_whatif("Why don't satellites fall down?") is None
    assert builder.read_whatif("How does a guitar string make a note?") is None


def test_every_whatif_film_runs_and_its_numbers_are_the_engines(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: False)
    for lab, knobs in builder.KNOBS.items():
        for knob in knobs:
            film = builder.build_whatif(builder.BuildRequest(question=f"what if the {lab} changes?"), lab, knob)
            assert film.template == "whatif" and film.engine == lab and len(film.variants) == 3
            assert film.checks_passed == film.checks_total > 0
            assert [s.kind for s in film.shots] == ["wide", "variant", "variant", "variant", "wide", "close", "wide"]
            for v, val in zip(film.variants, knob.values):
                assert v.params[knob.param] == val


def test_whatif_pendulum_lines_quote_the_engine(monkeypatch):
    monkeypatch.setattr(llm, "is_configured", lambda: False)
    film = builder.build(builder.BuildRequest(question="Why does a longer pendulum swing slower?"))
    periods = [next(r["value"] for r in v.readouts if r["id"] == "period_exact") for v in film.variants]
    said = " ".join(s.say for s in film.shots)
    for t in periods:
        assert builder.secs(t) in said


def test_generic_words_alone_do_not_pick_a_film():
    films = [Film(id="ballistic", title="How can a block of wood measure a ball's speed?", lines=["Then we can work out how fast it was going."])]
    # "work" is in the film, but it says nothing about TVs: no film, so Dr. Toby answers in words
    import pytest

    with pytest.raises(explain.NotSure):
        explain.plan(ExplainRequest(question="how does tv work", films=films))


def test_the_ai_may_say_no_film_fits():
    import pytest

    req = ExplainRequest(question="why does a pendulum swing", films=[Film(id="pendulum", title="Why does a pendulum keep time?", lines=["a", "b", "c", "d", "e"])])
    with pytest.raises(explain.NotSure):
        explain.check(ExplainDraft(film="none", intro="", lines=[], outro=""), req)


def test_plain_answer_drops_talk_about_films():
    t = explain.plain("A screen is made of tiny lights. I can't find a film in your list for this, but the bulb film helps.")
    assert t == "A screen is made of tiny lights."


def test_gemini_can_say_no_film_fits(monkeypatch):
    import director
    import pytest

    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(director, "gemini_json", lambda system, user: {"film": "none", "intro": "", "lines": [], "outro": ""})
    films = [Film(id="gas", title="Why does a balloon shrink in the freezer?", lines=["a", "Heat the gas.", "c", "d", "e"])]
    with pytest.raises(explain.NotSure):
        explain.plan(ExplainRequest(question="how does a microwave heat food", films=films))
