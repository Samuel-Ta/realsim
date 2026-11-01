"""LLM module tests. HTTP to Ollama is faked; no model or network is used."""

import httpx
import pytest

import llm
from schemas import Acceleration, Length, ProblemSpec, Speed

URL = "http://ollama.test"
SPEC = llm.EXAMPLES[0][1]  # ramp 20 cm, table 1.2 m, sliding
VALID = SPEC.model_dump_json()
TEXT = "A block slides down a 20 cm ramp and off a 1.2 m table."


@pytest.fixture(autouse=True)
def ollama_env(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_URL", URL)
    monkeypatch.setenv("OLLAMA_MODEL", "qwen2.5:3b")


def response(status, body, method="POST", path="/api/chat"):
    return httpx.Response(status, json=body, request=httpx.Request(method, URL + path))


def fake_post(monkeypatch, result):
    calls = []

    def post(url, json, timeout):
        calls.append(json)
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(llm.httpx, "post", post)
    return calls


def fake_tags(monkeypatch, result):
    def get(url, timeout):
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(llm.httpx, "get", get)


# --- parse_problem ----------------------------------------------------------


def test_ollama_valid_answer(monkeypatch):
    calls = fake_post(monkeypatch, response(200, {"message": {"content": VALID}}))
    spec = llm.parse_problem(TEXT)
    assert isinstance(spec, ProblemSpec)
    assert spec == SPEC
    sent = calls[0]
    assert sent["model"] == "qwen2.5:3b"
    assert sent["stream"] is False
    assert sent["format"] == ProblemSpec.model_json_schema()
    assert sent["messages"][-1] == {"role": "user", "content": TEXT}


@pytest.mark.parametrize(
    "content",
    [
        "not json at all",
        '{"scenario": "horizontal_launch"}',  # missing fields
        VALID.replace('"cm"', '"furlong"'),  # unit outside the enum
    ],
)
def test_ollama_unusable_answer(monkeypatch, content):
    fake_post(monkeypatch, response(200, {"message": {"content": content}}))
    with pytest.raises(llm.LLMError) as e:
        llm.parse_problem("x")
    assert not isinstance(e.value, llm.LLMNotConfigured)


def test_ollama_not_running(monkeypatch):
    fake_post(monkeypatch, httpx.ConnectError("refused"))
    with pytest.raises(llm.LLMNotConfigured, match="isn't running"):
        llm.parse_problem("x")


def test_ollama_model_missing(monkeypatch):
    fake_post(monkeypatch, response(404, {"error": "model not found"}))
    with pytest.raises(llm.LLMNotConfigured, match="ollama pull qwen2.5:3b"):
        llm.parse_problem("x")


def test_ollama_timeout(monkeypatch):
    fake_post(monkeypatch, httpx.ReadTimeout("slow"))
    with pytest.raises(llm.LLMError, match="too long"):
        llm.parse_problem("x")


def test_ollama_server_error(monkeypatch):
    fake_post(monkeypatch, response(500, {"error": "boom"}))
    with pytest.raises(llm.LLMError, match="HTTP 500"):
        llm.parse_problem("x")


# --- status -----------------------------------------------------------------


def test_status_ready(monkeypatch):
    fake_tags(monkeypatch, response(200, {"models": [{"name": "qwen2.5:3b"}]}, "GET", "/api/tags"))
    assert llm.status() is None
    assert llm.is_configured()


def test_status_model_not_pulled(monkeypatch):
    fake_tags(monkeypatch, response(200, {"models": [{"name": "llama3.2:latest"}]}, "GET", "/api/tags"))
    assert "ollama pull qwen2.5:3b" in llm.status()


def test_status_server_down(monkeypatch):
    fake_tags(monkeypatch, httpx.ConnectError("refused"))
    assert "isn't running" in llm.status()


def test_status_anthropic_without_key(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "anthropic")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    assert "ANTHROPIC_API_KEY" in llm.status()
    with pytest.raises(llm.LLMNotConfigured):
        llm.parse_problem("x")


def test_unknown_provider(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "gpt-magic")
    assert "Unknown" in llm.status()
    with pytest.raises(llm.LLMNotConfigured):
        llm.parse_problem("x")


@pytest.mark.parametrize("problem, answer", llm.EXAMPLES)
def test_worked_examples_follow_extraction_rules(problem, answer):
    # The examples teach the local model, so they must obey the rules themselves:
    # every value appears verbatim in the text, nothing is converted or invented.
    assert llm.drop_ungrounded_values(answer, problem) == answer


# --- drop_ungrounded_values --------------------------------------------------


def spec_with(**fields):
    return SPEC.model_copy(update=fields)


def test_grounding_keeps_stated_values():
    assert llm.drop_ungrounded_values(SPEC, TEXT) == SPEC


def test_grounding_drops_invented_g():
    invented = spec_with(g=Acceleration(value=9.8, unit="m/s^2"))
    cleaned = llm.drop_ungrounded_values(invented, TEXT)
    assert cleaned.g is None
    assert cleaned.missing == []  # g falls back to 9.81 as a labelled assumption


def test_grounding_keeps_correct_conversion():
    converted = spec_with(table_height=Length(value=120, unit="cm"))  # text says 1.2 m
    assert llm.drop_ungrounded_values(converted, TEXT) == converted


def test_grounding_drops_wrong_unit_and_reports_missing():
    wrong = spec_with(ramp_height=Length(value=20, unit="m"))  # text says 20 cm
    cleaned = llm.drop_ungrounded_values(wrong, TEXT)
    assert cleaned.ramp_height is None
    assert "ramp height" in cleaned.missing
    assert cleaned.table_height == SPEC.table_height


def test_grounding_accepts_bare_number_for_g():
    text = "A ball rolls off a 1.2 m table at 2 m/s. Take g = 9.8."
    spec = spec_with(ramp_height=None, launch_speed=Speed(value=2, unit="m/s"), g=Acceleration(value=9.8, unit="m/s^2"))
    assert llm.drop_ungrounded_values(spec, text) == spec


def test_grounding_handles_decimals_and_integers():
    text = "A coin slides off a 3 ft desk at 6.5 ft/s with g = 32.2 ft/s^2."
    spec = spec_with(
        table_height=Length(value=3, unit="ft"),
        launch_speed=Speed(value=6.5, unit="ft/s"),
        ramp_height=None,
        g=Acceleration(value=32.2, unit="ft/s^2"),
    )
    assert llm.drop_ungrounded_values(spec, text) == spec


def test_parse_problem_applies_grounding(monkeypatch):
    invented = spec_with(g=Acceleration(value=9.8, unit="m/s^2")).model_dump_json()
    fake_post(monkeypatch, response(200, {"message": {"content": invented}}))
    assert llm.parse_problem(TEXT).g is None


def test_provider_none_switches_ai_off(monkeypatch):
    monkeypatch.setenv("REALSIM_LLM_PROVIDER", "none")
    assert "switched off" in llm.status()
    with pytest.raises(llm.LLMNotConfigured, match="switched off"):
        llm.parse_problem("A ball rolls off a 1 m table at 2 m/s.")
