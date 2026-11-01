"""Check the problem reader against problems with known answers.

Runs each case through the configured provider (see .env.example) and
compares the extracted fields after SI conversion. Uses the real model,
so it is slow and is not part of pytest.

    cd backend && python eval_parser.py
"""

import sys
import time

import llm
from api import resolve_problem

# expected: scenario, motion, SI values (None = must be absent), asked_for subset
CASES = [
    dict(
        text="A marble rolls off the edge of an 80 cm high table at 1.5 m/s. "
        "How far from the table does it land, and how long is it in the air?",
        scenario="horizontal_launch", motion="rolling_ball",
        h=0.80, v0=1.5, ramp=None, g=None, asked={"range", "time_of_flight"},
    ),
    dict(
        text="A ball rolls down a ramp with a vertical drop of 10 cm, then rolls off "
        "a table 0.9 m high. Where does it hit the floor?",
        scenario="ramp_launch", motion="rolling_ball",
        h=0.90, v0=None, ramp=0.10, g=None, asked={"range"},
    ),
    dict(
        text="A small block slides down a frictionless ramp 10 cm high and leaves a "
        "75 cm tall table horizontally. Find its speed when it hits the floor.",
        scenario="ramp_launch", motion="sliding",
        h=0.75, v0=None, ramp=0.10, g=None, asked={"impact_speed"},
    ),
    dict(
        text="An object comes down a 12 cm high ramp and then leaves a 1.0 m high "
        "table horizontally. How long is it in the air?",
        scenario="ramp_launch", motion="unspecified",
        h=1.0, v0=None, ramp=0.12, g=None, asked={"time_of_flight"},
    ),
    dict(
        text="A coin slides off a 3 ft high desk at 6 ft/s. Use g = 32.2 ft/s^2. "
        "How far from the desk does it land?",
        scenario="horizontal_launch", motion="sliding",
        h=0.9144, v0=1.8288, ramp=None, g=9.81456, asked={"range"},
    ),
    dict(
        text="A toy car drives off a 50 cm table at 3.6 km/h. At what angle does it hit the floor?",
        scenario="horizontal_launch", motion="unspecified",
        h=0.50, v0=1.0, ramp=None, g=None, asked={"impact_angle"},
    ),
    dict(
        text="A ball rolls off a lab bench and lands 45 cm away. How high is the bench?",
        scenario="horizontal_launch", motion="rolling_ball",
        h=None, v0=None, ramp=None, g=None, asked=set(),
    ),
    dict(
        text="A pendulum 1.2 m long swings with a small amplitude. What is its period?",
        scenario="unsupported", motion=None,
        h=None, v0=None, ramp=None, g=None, asked=set(),
    ),
]


def close(a, b):
    if a is None or b is None:
        return a is b
    return abs(a - b) <= 1e-6 * max(1.0, abs(b))


def check(case, parsed):
    spec = parsed.spec
    got = {
        "scenario": spec.scenario,
        "motion": spec.motion,
        "h": parsed.table_height_m,
        # v0 as stated, not as derived from a ramp
        "v0": parsed.launch_speed_m_s if parsed.launch_speed_source == "given" else None,
        "ramp": parsed.ramp_height_m,
        "g": None if parsed.g_assumed else parsed.g_m_s2,
    }
    problems = []
    for key in ("scenario", "motion"):
        if case[key] is not None and got[key] != case[key]:
            problems.append(f"{key}: got {got[key]!r}, want {case[key]!r}")
    if case["scenario"] != "unsupported":
        for key in ("h", "v0", "ramp", "g"):
            if not close(got[key], case[key]):
                problems.append(f"{key}: got {got[key]}, want {case[key]}")
        missing_asked = case["asked"] - set(spec.asked_for)
        if missing_asked:
            problems.append(f"asked_for missing {sorted(missing_asked)}")
    return problems


def main() -> int:
    if reason := llm.status():
        print(f"Problem reader not ready ({llm.provider()}): {reason}")
        return 2
    print(f"Provider: {llm.provider()}\n")
    passed = 0
    total_time = 0.0
    for i, case in enumerate(CASES, 1):
        start = time.perf_counter()
        try:
            parsed = resolve_problem(llm.parse_problem(case["text"]))
            problems = check(case, parsed)
        except Exception as e:  # report and keep going
            problems = [f"error: {e}"]
        elapsed = time.perf_counter() - start
        total_time += elapsed
        ok = not problems
        passed += ok
        print(f"[{'PASS' if ok else 'FAIL'}] {i}. ({elapsed:.1f} s) {case['text'][:70]}...")
        for p in problems:
            print(f"        {p}")
    print(f"\n{passed}/{len(CASES)} passed, average {total_time / len(CASES):.1f} s per problem")
    return 0 if passed == len(CASES) else 1


if __name__ == "__main__":
    sys.exit(main())
