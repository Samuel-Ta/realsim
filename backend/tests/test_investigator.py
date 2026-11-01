"""AI investigator: evidence it is given, and the guards on what it returns.

Ollama's HTTP API is faked; no model runs. The guards are what make the
investigator trustworthy whatever the model says: causes must cite real
evidence, 'likely' needs direct evidence, and numbers that are not in the
evidence are flagged.
"""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

import api
import llm
from comparison import candidate_causes, compare
from schemas import Cause, Investigation, InvestigationDraft, Prediction
from test_comparison import measured_trial

URL = "http://ollama.test"
PRED = Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81)


@pytest.fixture(autouse=True)
def ollama_env(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_URL", URL)


@pytest.fixture(scope="module")
def slow_ball():
    """The ball leaves at 1.3 m/s although 1.5 m/s was stated."""
    return compare(PRED, [measured_trial(v0=1.3)])


@pytest.fixture(scope="module")
def agreeing():
    return compare(PRED, [measured_trial()])


def fake_ollama(monkeypatch, answer: dict):
    calls = []

    def post(url, json, timeout):
        calls.append(json)
        return httpx.Response(200, json={"message": {"content": _json(answer)}}, request=httpx.Request("POST", url))

    monkeypatch.setattr(llm.httpx, "post", post)
    return calls


def _json(d):
    return json.dumps(d)


def cause(title="Launch speed lower than stated", likelihood="likely", evidence=("v0",), explanation="It may be slower.", test="Time it."):
    return {"title": title, "likelihood": likelihood, "explanation": explanation, "evidence": list(evidence), "test": test}


def investigation(*causes, summary="The launch speed differs.", next_trial="Measure v0 again.", caveat="One trial only."):
    return {"summary": summary, "causes": list(causes), "next_trial": next_trial, "caveat": caveat}


# --- evidence ---------------------------------------------------------------


def test_evidence_is_sorted_by_disagreement_and_in_words(slow_ball):
    ev = llm.evidence_for_llm(slow_ball)
    zs = [abs(r["z"]) for r in ev["comparisons"]]
    assert zs == sorted(zs, reverse=True)
    v0 = next(r for r in ev["comparisons"] if r["id"] == "v0")
    assert v0["in_words"].startswith("measured is lower than predicted by")
    assert ev["checks"][0]["status"] == "flag"  # flags first


def test_candidate_causes_follow_the_evidence(slow_ball, agreeing):
    cands = candidate_causes(slow_ball)
    v0_causes = [c for c in cands if "v0" in c["evidence"]]
    assert v0_causes and all(c["strength"] == "direct" for c in v0_causes)
    assert all(c["id"].startswith("cause_") for c in cands)
    # When everything agrees, only flagged checks (here: a single trial) suggest causes.
    assert {e for c in candidate_causes(agreeing) for e in c["evidence"]} <= {"trials"}


def test_evidence_contains_no_raw_tracking_data(slow_ball):
    text = json.dumps(llm.evidence_for_llm(slow_ball))
    assert "curve_x" not in text and "frames_used" not in text


# --- guards -----------------------------------------------------------------


def test_uncited_causes_are_dropped(slow_ball):
    inv = Investigation.model_validate(
        investigation(cause(), cause(title="Bad batteries", evidence=["moon_phase"]), cause(title="Nothing", evidence=[]))
    )
    res = llm.ground_investigation(inv, slow_ball)
    assert [c.title for c in res.investigation.causes] == ["Launch speed lower than stated"]
    assert res.dropped_causes == 2


def test_likely_needs_direct_evidence(slow_ball):
    inv = Investigation.model_validate(
        investigation(cause(title="Air drag", evidence=["no_air_resistance"]), cause(title="Speed", evidence=["v0"]))
    )
    causes = llm.ground_investigation(inv, slow_ball).investigation.causes
    assert causes[0].likelihood == "possible"  # a limitation alone is not direct evidence
    assert causes[1].likelihood == "likely"  # v0 differs: direct


def test_candidate_ids_expand_to_their_evidence_and_title(slow_ball):
    first = candidate_causes(slow_ball)[0]
    inv = Investigation.model_validate(investigation(cause(title=first["id"], evidence=[first["id"]])))
    c = llm.ground_investigation(inv, slow_ball).investigation.causes[0]
    assert c.evidence == first["evidence"]
    assert c.title.lower() == first["cause"].lower()


def test_ids_are_normalised(slow_ball):
    inv = Investigation.model_validate(investigation(cause(evidence=["check:launch_angle", " V0 "])))
    assert llm.ground_investigation(inv, slow_ball).investigation.causes[0].evidence == ["launch_angle", "v0"]


def test_at_most_four_causes(slow_ball):
    inv = Investigation.model_validate(investigation(*[cause(title=f"c{i}") for i in range(7)]))
    assert len(llm.ground_investigation(inv, slow_ball).investigation.causes) == llm.MAX_CAUSES


def test_numbers_not_in_the_evidence_are_flagged(slow_ball):
    v0 = next(r for r in slow_ball.rows if r.id == "v0")
    good = f"The ball left at {v0.measured.value:.3f} m/s, {abs(v0.relative) * 100:.1f}% slower than 1.5 m/s."
    inv = Investigation.model_validate(investigation(next_trial=good + " Air drag removed 0.37 m/s.", caveat="3 trials would help."))
    assert llm.ground_investigation(inv, slow_ball).unsupported_numbers == ["0.37"]


def test_unit_conversions_count_as_supported(slow_ball):
    h = next(r for r in slow_ball.rows if r.id == "table_height").measured.value
    assert llm.unsupported_numbers(f"The table is {h * 100:.1f} cm high.", [h]) == []


# --- end to end with a faked model -----------------------------------------


def test_investigate_sends_only_evidence(monkeypatch, slow_ball):
    calls = fake_ollama(monkeypatch, investigation(cause()))
    res = llm.investigate(slow_ball)
    sent = calls[0]
    assert sent["format"] == InvestigationDraft.model_json_schema()
    assert sent["messages"][0]["role"] == "system" and "Never state a cause as fact" in sent["messages"][0]["content"]
    evidence = json.loads(sent["messages"][1]["content"].removeprefix("Evidence:\n"))
    assert evidence == llm.evidence_for_llm(slow_ball)
    assert res.investigation.causes[0].evidence == ["v0"]


def test_investigate_endpoint(monkeypatch):
    fake_ollama(monkeypatch, investigation(cause(), cause(title="Invented", evidence=["nope"])))
    client = TestClient(api.app)
    body = {"prediction": PRED.model_dump(), "trials": [measured_trial(v0=1.3).model_dump()]}
    r = client.post("/api/investigate", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["dropped_causes"] == 1


def test_investigate_endpoint_model_down(monkeypatch):
    def post(url, json, timeout):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(llm.httpx, "post", post)
    client = TestClient(api.app)
    body = {"prediction": PRED.model_dump(), "trials": [measured_trial().model_dump()]}
    r = client.post("/api/investigate", json=body)
    assert r.status_code == 503 and "isn't running" in r.json()["detail"]


def test_ask_follow_up(monkeypatch, slow_ball):
    calls = fake_ollama(monkeypatch, {"answer": "It may have been pushed more gently; 9.99 is a guess.", "evidence": ["v0", "zzz"]})
    client = TestClient(api.app)
    prior = Investigation.model_validate(investigation(cause()))
    body = {
        "compare": {"prediction": PRED.model_dump(), "trials": [measured_trial(v0=1.3).model_dump()]},
        "investigation": prior.model_dump(),
        "history": [{"question": "Why slower?", "answer": "See v0."}],
        "question": "Could I have pushed it too gently?",
    }
    r = client.post("/api/investigate/ask", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["evidence"] == ["v0"]
    assert out["unsupported_numbers"] == ["9.99"]
    msgs = calls[0]["messages"]
    assert msgs[-1] == {"role": "user", "content": "Could I have pushed it too gently?"}
    assert msgs[-3:-1] == [{"role": "user", "content": "Why slower?"}, {"role": "assistant", "content": "See v0."}]
    assert "earlier_investigation" in msgs[1]["content"]


def test_cause_schema_requires_evidence_field():
    with pytest.raises(Exception):
        Cause.model_validate({"title": "x", "likelihood": "likely", "explanation": "y", "test": "z"})


def test_nothing_to_explain_when_everything_agrees(agreeing):
    inv = Investigation.model_validate(
        investigation(
            cause(title="no_air_resistance", likelihood="possible", evidence=["no_air_resistance"]),
            cause(title="Spread", likelihood="possible", evidence=["trials"]),
            summary="The ball landed slightly further, probably due to air resistance.",
        )
    )
    res = llm.ground_investigation(inv, agreeing)
    assert res.investigation.causes == []
    assert res.investigation.summary.startswith(llm.ALL_AGREE_SUMMARY)
    assert res.dropped_causes == 2
    assert any("agrees" in g for g in res.guards)


def test_flagged_check_still_explained_when_rows_agree(agreeing):
    checks = [
        c.model_copy(update={"status": "flag", "title": "Horizontal speed changes in flight"}) if c.id == "horizontal_accel" else c
        for c in agreeing.checks
    ]
    comp = agreeing.model_copy(update={"checks": checks})
    inv = Investigation.model_validate(investigation(cause(title="Camera tilt", evidence=["horizontal_accel"])))
    res = llm.ground_investigation(inv, comp)
    assert [c.title for c in res.investigation.causes] == ["Camera tilt"]
    assert res.investigation.summary.endswith("flagged: horizontal speed changes in flight.")


def test_limitation_id_as_title_becomes_its_text(slow_ball):
    inv = Investigation.model_validate(investigation(cause(title="no_air_resistance", evidence=["v0"])))
    assert llm.ground_investigation(inv, slow_ball).investigation.causes[0].title == "The model neglects air resistance."


def test_summary_is_written_by_code_not_the_model(slow_ball):
    inv = Investigation.model_validate(investigation(cause(), summary="Everything agrees perfectly."))
    summary = llm.ground_investigation(inv, slow_ball).investigation.summary
    assert "Everything agrees" not in summary
    assert summary.startswith("Landing distance") or summary.startswith("Launch speed")
    assert "lower than predicted" in summary and "Agree within the uncertainty" in summary
