"""The only module that talks to an LLM provider.

parse_problem() turns a plain-English problem into a ProblemSpec. It extracts
stated values and units; it never computes or converts anything.

Providers (REALSIM_LLM_PROVIDER):
  ollama    - free, local model served by Ollama (default)
  anthropic - Claude via the Anthropic API (needs ANTHROPIC_API_KEY)
"""

import json
import os
from pathlib import Path

import anthropic
import httpx
from dotenv import load_dotenv
from pydantic import ValidationError

from schemas import ProblemSpec
from units import find_quantities, to_si_acceleration, to_si_length, to_si_speed

load_dotenv(Path(__file__).parent / ".env")

DEFAULT_PROVIDER = "ollama"
DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434"
DEFAULT_OLLAMA_MODEL = "qwen2.5:3b"
DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5"
DEFAULT_EFFORT = "low"

PARSER_SYSTEM_PROMPT = """\
You read introductory physics problems for RealSim, a teaching app that \
compares textbook predictions with real experiments. Your only job is to \
extract what the problem states into the given schema. Deterministic code \
does every calculation afterwards, so:

- Copy numbers and units exactly as written. Do not convert units, round, or \
compute anything (not even an intermediate value such as a speed from a ramp).
- If a quantity is not stated, set it to null and name it in `missing`. \
Never guess a value. Leave `g` null unless the problem gives a number for it.
- `table_height` is the vertical height of the table, bench or desk. A \
horizontal distance (for example where the object lands) is never a height, \
and has no field in the schema.
- `motion`: "rolling_ball" only if the text says the object rolls; "sliding" \
only if it says the object slides or the surface is frictionless; otherwise \
"unspecified" (for example "moves", "comes down", "drives", "is pushed").
- `scenario`: "ramp_launch" whenever the object goes down a ramp or incline \
before leaving the table.
- `asked_for`: every quantity the question asks for. "how far" or "where does \
it land" -> range; "how long" or "time in the air" -> time_of_flight; "speed \
when it hits" -> impact_speed; "angle" -> impact_angle.
- `assumptions`: idealisations the problem states or clearly implies (e.g. \
"air resistance neglected", "launch is horizontal").
- Supported scenarios: an object leaving a table edge horizontally, optionally \
after a ramp. Anything else (angled launch, pendulum, collisions...) is \
"unsupported"; explain why in `unsupported_reason`.
"""

# Small local models do much better with the field meanings spelled out and a
# worked example. The JSON shape itself is enforced by Ollama's `format`.
OLLAMA_FIELD_GUIDE = """
Fields:
- scenario: "horizontal_launch" | "ramp_launch" | "unsupported"
- motion: "rolling_ball" | "sliding" | "unspecified"
- table_height: height of the table edge above the floor, {"value", "unit"} or null
- launch_speed: horizontal speed leaving the table, {"value", "unit"} or null. \
Null when the speed only comes from a ramp.
- ramp_height: vertical drop of the ramp, {"value", "unit"} or null
- g: gravitational acceleration if a number is stated, else null
- asked_for: any of "time_of_flight", "range", "impact_speed", "impact_angle", "trajectory"
- assumptions, missing: lists of short strings
- unsupported_reason: string or null
Length units: m, cm, mm, ft, in. Speed units: m/s, cm/s, km/h, ft/s, mph. \
Acceleration units: m/s^2, ft/s^2.
"""

# Worked examples for the local model. Deliberately unlike the cases in
# eval_parser.py, so a good score there means the model generalises.
EXAMPLES = [
    (
        "A wooden block slides down a frictionless incline that drops 20 cm, then "
        "leaves a 1.2 m high bench horizontally. Find its speed just before it hits the floor.",
        ProblemSpec(
            scenario="ramp_launch",
            motion="sliding",
            table_height={"value": 1.2, "unit": "m"},
            launch_speed=None,
            ramp_height={"value": 20, "unit": "cm"},
            g=None,
            asked_for=["impact_speed"],
            assumptions=["air resistance neglected", "no friction on the incline"],
            missing=[],
            unsupported_reason=None,
        ),
    ),
    (
        "On the Moon, where g = 1.62 m/s^2, a cart is pushed off a 40 cm high crate "
        "at 2 m/s. How long is it in the air?",
        ProblemSpec(
            scenario="horizontal_launch",
            motion="unspecified",
            table_height={"value": 40, "unit": "cm"},
            launch_speed={"value": 2, "unit": "m/s"},
            ramp_height=None,
            g={"value": 1.62, "unit": "m/s^2"},
            asked_for=["time_of_flight"],
            assumptions=["launch is horizontal"],
            missing=[],
            unsupported_reason=None,
        ),
    ),
]


class LLMError(Exception):
    """The LLM could not produce a usable answer."""


class LLMNotConfigured(LLMError):
    """The provider is not set up (no key, server not running, model missing)."""


def provider() -> str:
    return os.getenv("REALSIM_LLM_PROVIDER", DEFAULT_PROVIDER).strip().lower()


def status() -> str | None:
    """None if the problem reader is ready, otherwise a message for the student."""
    if provider() == "anthropic":
        if os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"):
            return None
        return "No ANTHROPIC_API_KEY set; enter the parameters by hand."
    if provider() == "ollama":
        return _ollama_status()
    return f"Unknown REALSIM_LLM_PROVIDER {provider()!r}; use 'ollama' or 'anthropic'."


def is_configured() -> bool:
    return status() is None


def parse_problem(text: str) -> ProblemSpec:
    if provider() == "anthropic":
        spec = _parse_with_anthropic(text)
    elif provider() == "ollama":
        spec = _parse_with_ollama(text)
    else:
        raise LLMNotConfigured(status() or "Unknown provider.")
    return drop_ungrounded_values(spec, text)


# field -> (dimension, SI converter, label used when reporting it missing)
_QUANTITY_FIELDS = {
    "table_height": ("length", to_si_length, "table height"),
    "launch_speed": ("speed", to_si_speed, "launch speed"),
    "ramp_height": ("length", to_si_length, "ramp height"),
    "g": ("acceleration", to_si_acceleration, None),
}


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= 1e-6 * max(1.0, abs(b))


def drop_ungrounded_values(spec: ProblemSpec, text: str) -> ProblemSpec:
    """Remove any value that is not actually written in the problem.

    Every quantity must match, after conversion to SI, a number-with-unit found
    in the text by code (so "10 cm" may come back as 0.1 m, but not as 10 m),
    or a bare number in the text given in exactly that value. Anything else was
    invented: the field is cleared and, except for g (which falls back to 9.81
    as a labelled assumption), listed as missing.
    """
    quantities, bare = find_quantities(text)
    updates: dict = {}
    missing = list(spec.missing)
    for field, (dimension, to_si, label) in _QUANTITY_FIELDS.items():
        q = getattr(spec, field)
        if q is None:
            continue
        si = to_si(q)
        grounded = any(d == dimension and _close(si, v) for d, v in quantities) or any(
            _close(q.value, n) for n in bare
        )
        if not grounded:
            updates[field] = None
            if label and label not in missing:
                missing.append(label)
    if not updates:
        return spec
    return spec.model_copy(update={**updates, "missing": missing})


# --- Ollama (local) ---------------------------------------------------------


def _ollama_url() -> str:
    return os.getenv("OLLAMA_URL", DEFAULT_OLLAMA_URL).rstrip("/")


def _ollama_model() -> str:
    return os.getenv("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL)


def _ollama_status() -> str | None:
    try:
        r = httpx.get(f"{_ollama_url()}/api/tags", timeout=2.0)
        r.raise_for_status()
    except httpx.HTTPError:
        return "The local problem reader (Ollama) isn't running. Start Ollama, or enter the parameters by hand."
    model = _ollama_model()
    names = {m.get("name") for m in r.json().get("models", [])}
    if model not in names and f"{model}:latest" not in names:
        return f"The local model isn't downloaded yet. Run: ollama pull {model}"
    return None


def _parse_with_ollama(text: str) -> ProblemSpec:
    model = _ollama_model()
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": PARSER_SYSTEM_PROMPT + OLLAMA_FIELD_GUIDE},
            *(
                message
                for problem, answer in EXAMPLES
                for message in (
                    {"role": "user", "content": problem},
                    {"role": "assistant", "content": answer.model_dump_json()},
                )
            ),
            {"role": "user", "content": text},
        ],
        "format": ProblemSpec.model_json_schema(),
        "stream": False,
        "options": {"temperature": 0},
        "keep_alive": "30m",  # keep the model in memory between problems
    }
    try:
        r = httpx.post(f"{_ollama_url()}/api/chat", json=payload, timeout=180.0)
    except httpx.ConnectError as e:
        raise LLMNotConfigured(
            "The local problem reader (Ollama) isn't running. Start Ollama, or enter the parameters by hand."
        ) from e
    except httpx.TimeoutException as e:
        raise LLMError("The local model took too long to answer; try again.") from e
    except httpx.HTTPError as e:
        raise LLMError("Could not talk to the local model.") from e

    if r.status_code == 404:
        raise LLMNotConfigured(f"The local model isn't downloaded yet. Run: ollama pull {model}")
    if r.status_code != 200:
        raise LLMError(f"The local model failed (HTTP {r.status_code}).")

    try:
        content = r.json()["message"]["content"]
        return ProblemSpec.model_validate_json(content)
    except (KeyError, TypeError, json.JSONDecodeError, ValidationError) as e:
        raise LLMError("The local model gave an answer RealSim couldn't use; try rephrasing the problem.") from e


# --- Anthropic (Claude) -----------------------------------------------------

_client: anthropic.Anthropic | None = None


def _get_client() -> anthropic.Anthropic:
    global _client
    if reason := status():
        raise LLMNotConfigured(reason)
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def _parse_with_anthropic(text: str) -> ProblemSpec:
    client = _get_client()
    try:
        response = client.messages.parse(
            model=os.getenv("REALSIM_MODEL", DEFAULT_ANTHROPIC_MODEL),
            max_tokens=16000,
            system=PARSER_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": text}],
            output_format=ProblemSpec,
            output_config={"effort": os.getenv("REALSIM_EFFORT", DEFAULT_EFFORT)},
        )
    except anthropic.AuthenticationError as e:
        raise LLMNotConfigured("The API key was rejected; check ANTHROPIC_API_KEY.") from e
    except anthropic.RateLimitError as e:
        raise LLMError("The problem reader is busy (rate limited); try again shortly.") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"The problem reader failed (HTTP {e.status_code}).") from e
    except anthropic.APIConnectionError as e:
        raise LLMError("Could not reach the problem reader; check the network.") from e

    if response.stop_reason == "refusal":
        raise LLMError("The problem reader declined this text.")
    if response.stop_reason == "max_tokens":
        raise LLMError("The problem reader ran out of space; try a shorter problem.")
    if response.parsed_output is None:
        raise LLMError("The problem reader returned no structured result.")
    return response.parsed_output
