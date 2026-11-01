"""LLM module tests. HTTP to Ollama is faked; no model or network is used."""

import httpx
import pytest

import llm
from schemas import ProblemSpec

URL = "http://ollama.test"
VALID = llm.EXAMPLE_ANSWER.model_dump_json()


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
    spec = llm.parse_problem("A ball rolls down a 15 cm ramp...")
    assert isinstance(spec, ProblemSpec)
    assert spec.ramp_height.value == 15 and spec.ramp_height.unit == "cm"
    sent = calls[0]
    assert sent["model"] == "qwen2.5:3b"
    assert sent["stream"] is False
    assert sent["format"] == ProblemSpec.model_json_schema()
    assert sent["messages"][-1] == {"role": "user", "content": "A ball rolls down a 15 cm ramp..."}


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


def test_example_answer_follows_extraction_rules():
    # The few-shot example teaches the model; it must not convert units or invent a launch speed.
    ex = llm.EXAMPLE_ANSWER
    assert ex.launch_speed is None
    assert ex.ramp_height.unit == "cm" and ex.ramp_height.value == 15
