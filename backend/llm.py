"""The only module that talks to an LLM provider.

parse_problem() turns a plain-English problem into a ProblemSpec. It extracts
stated values and units; it never computes or converts anything. Swap the
provider here without touching the rest of the app.
"""

import os
from pathlib import Path

import anthropic
from dotenv import load_dotenv

from schemas import ProblemSpec

load_dotenv(Path(__file__).parent / ".env")

DEFAULT_MODEL = "claude-sonnet-5-5"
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
- `motion`: "rolling_ball" only if the text says the object rolls (or is a \
ball/marble that rolls); "sliding" only if it slides or is frictionless; \
otherwise "unspecified".
- `assumptions`: idealisations the problem states or clearly implies (e.g. \
"air resistance neglected", "launch is horizontal").
- Supported scenarios: an object leaving a table edge horizontally, optionally \
after a ramp. Anything else (angled launch, pendulum, collisions...) is \
"unsupported"; explain why in `unsupported_reason`.
"""


class LLMError(Exception):
    """The LLM could not produce a usable answer."""


class LLMNotConfigured(LLMError):
    """No API credentials available."""


def is_configured() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"))


_client: anthropic.Anthropic | None = None


def _get_client() -> anthropic.Anthropic:
    global _client
    if not is_configured():
        raise LLMNotConfigured("No ANTHROPIC_API_KEY set; enter the parameters by hand.")
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def parse_problem(text: str) -> ProblemSpec:
    client = _get_client()
    try:
        response = client.messages.parse(
            model=os.getenv("REALSIM_MODEL", DEFAULT_MODEL),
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
