"""The film director: the AI's plan is checked and repaired by code; web lookups are stubbed here."""

import pytest

import director
import llm

PLAN = {
    "title": "How does a TV work?",
    "props": [
        {"id": "tv", "name": "television", "look": "screen", "color": "#2b2e3a", "size": "large"},
        {"id": "ant", "name": "antenna 2000", "look": "coil", "color": "nope", "size": "small"},
    ],
    "shots": [
        {"say": "A TV turns signals into pictures.", "visual": {"kind": "show", "target": "tv", "label": "a TV"}},
        {"say": "Signals arrive as radio waves.", "visual": {"kind": "wave", "target": "ant", "to": "tv", "label": "radio waves"}},
        {"say": "It shows 25 pictures a second.", "visual": {"kind": "pulse", "target": "tv"}},
        {"say": "Look closer: the screen is made of tiny dots.", "visual": {"kind": "zoom", "target": "tv", "parts": ["pixels"]}},
        {"say": "Inside are layers.", "visual": {"kind": "cutaway", "target": "tv", "parts": ["glass"]}},
        {"say": "Each dot glows red, green or blue.", "visual": {"kind": "flow", "target": "tv", "to": "ghost"}},
    ],
    "answer": "A TV receives signals and lights up millions of tiny dots to make moving pictures.",
    "closest_lab": "engine:circuits",
}


def test_clean_repairs_the_plan():
    sb, notes = director.clean(director.Storyboard.model_validate(PLAN))
    assert [p.id for p in sb.props] == ["p1", "p2"] and sb.props[1].name == "antenna" and sb.props[1].color == "#c9cdd2"
    kinds = [s.visual.kind for s in sb.shots]
    # the line with a number is dropped; a one-part cutaway becomes a plain look; a flow to a missing prop goes to the other one
    assert kinds == ["show", "wave", "zoom", "show", "flow"]
    assert sb.shots[1].visual.target == "p2" and sb.shots[1].visual.to == "p1"
    assert sb.shots[4].visual.to == "p2"
    assert not any(ch.isdigit() for s in sb.shots for ch in s.say)
    assert sb.closest_lab == "engine:circuits" and notes


def test_direct_with_stubs(monkeypatch):
    monkeypatch.setattr(director, "wikipedia", lambda q: (director.Source(title="Television", url="https://en.wikipedia.org/wiki/Television"), "Television is a medium..."))
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(director, "gemini_json", lambda system, user: PLAN)
    monkeypatch.delenv("POLYPIZZA_KEY", raising=False)
    film = director.direct(director.DirectRequest(question="how does tv work"))
    assert film.ai == "gemini" and film.source.title == "Television" and film.lab == "engine:circuits"
    assert len(film.shots) == 5 and all(p.model_url is None for p in film.props)


def test_no_ai_no_film(monkeypatch):
    monkeypatch.setattr(director, "wikipedia", lambda q: None)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(llm, "is_configured", lambda: False)
    with pytest.raises(director.CantDirect):
        director.direct(director.DirectRequest(question="how does tv work"))


def test_topic_query_and_asset_names():
    assert director.topic_query("How does a TV work?") == "TV"
    assert director.asset_path("../../etc/passwd") is None and director.asset_path("0123456789abcdef.glb") is None


def test_gemini_limit_falls_back_to_the_local_model(monkeypatch):
    monkeypatch.setattr(director, "wikipedia", lambda q: None)
    monkeypatch.setenv("GEMINI_API_KEY", "test")

    def used_up(system, user):
        raise director.CantDirect("Gemini's free limit is used up for now.")

    monkeypatch.setattr(director, "gemini_json", used_up)
    monkeypatch.setattr(llm, "is_configured", lambda: True)
    monkeypatch.setattr(llm, "provider", lambda: "ollama")
    monkeypatch.setattr(llm, "_structured", lambda *a, **k: director.Storyboard.model_validate(PLAN))
    film = director.direct(director.DirectRequest(question="how does tv work"))
    assert film.ai == "ollama" and len(film.shots) == 5


def test_wikipedia_uses_the_article_gemini_names(monkeypatch):
    calls = []

    class Resp:
        status_code = 200
        headers = {"content-type": "application/json"}

        def __init__(self, data):
            self._d = data

        def json(self):
            return self._d

    class Client:
        def __init__(self, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, url, params=None):
            calls.append(params)
            return Resp({"query": {"pages": {"1": {"title": "Refrigerator", "extract": "A refrigerator is a cooling appliance."}}}})

    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(director, "gemini_json", lambda system, user, timeout=15: {"title": "Refrigerator"})
    monkeypatch.setattr(director.httpx, "Client", Client)
    src, text = director.wikipedia("how does a fridge keep food cold")
    assert src.title == "Refrigerator" and "cooling" in text and calls[0]["titles"] == "Refrigerator"


def test_the_same_question_replays_the_same_film(monkeypatch):
    from fastapi.testclient import TestClient

    import api

    made = []

    def direct(req):
        made.append(req.question)
        return director.DirectedFilm(title="How does a fridge work?", props=[], shots=[], answer="It moves heat out.", lab=None, source=None, ai="gemini", notes=[])

    monkeypatch.setattr(director, "direct", direct)
    c = TestClient(api.app)
    a = c.post("/api/direct", json={"question": "How does a fridge work?"}).json()
    b = c.post("/api/direct", json={"question": "how does a  fridge work"}).json()
    assert a == b and made == ["How does a fridge work?"]


def test_a_local_model_film_is_not_kept(monkeypatch):
    from fastapi.testclient import TestClient

    import api

    made = []

    def direct(req):
        made.append(1)
        return director.DirectedFilm(title="Why is the sky blue?", props=[], shots=[], answer="Light scatters.", lab=None, source=None, ai="ollama", notes=[])

    monkeypatch.setattr(director, "direct", direct)
    c = TestClient(api.app)
    c.post("/api/direct", json={"question": "Why is the sky blue?"})
    c.post("/api/direct", json={"question": "Why is the sky blue?"})
    assert len(made) == 2
