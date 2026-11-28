"""Dr. Toby's Gemini voice: one reading per film, cut into lines by code. Gemini itself is stubbed here."""

import datetime as dt
import io
import wave

import httpx
import numpy as np
import pytest

import voice_gemini as vg

RATE = 24000
LINES = [
    "Have you ever wondered why a microwave heats your food?",
    "Inside, a little tube makes invisible waves. They bounce around the metal box.",
    "The waves make water in the food wiggle.",
    "All that wiggling is heat!",
    "So the food warms up from the water inside it.",
]


def reading(lines, line_gap=1.0, sentence_gap=0.32, word_gap=0.06, cps=15.0, seed=1, drop=None):
    """Fake speech: bursts of noise for words, short gaps between words and sentences, a long one between lines."""
    rng = np.random.default_rng(seed)
    out = [np.zeros(int(0.3 * RATE), np.float32)]
    for k, line in enumerate(lines):
        if k == drop:
            continue
        sentences = [s for s in line.replace("!", ".").replace("?", ".").split(".") if s.strip()]
        for si, sent in enumerate(sentences):
            for word in sent.split():
                n = int(len(word) / cps * RATE) + int(0.05 * RATE)
                out.append((0.3 * rng.standard_normal(n) * np.hanning(n)).astype(np.float32))
                out.append(np.zeros(int(word_gap * RATE), np.float32))
            if si < len(sentences) - 1:
                out.append(np.zeros(int(sentence_gap * RATE), np.float32))
        out.append(np.zeros(int(line_gap * RATE), np.float32))
    return np.concatenate(out)


def as_wav(x):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((x * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def boundaries(lines, **kw):
    # where each line really ends in the fake reading, in seconds
    ends = []
    t = 0.3
    for line in lines:
        x = reading([line], **kw)
        t += len(x) / RATE - 0.3
        ends.append(t)
    return ends


@pytest.mark.parametrize("line_gap", [1.0, 0.6])
def test_split_finds_the_line_breaks(line_gap):
    x = reading(LINES, line_gap=line_gap)
    clips = vg.split(x, RATE, LINES)
    assert len(clips) == len(LINES)
    # each clip is about as long as its line's words take to say
    for c, line in zip(clips, LINES):
        alone = vg.split(reading([line]), RATE, [line])[0]
        assert abs(len(c) - len(alone)) / RATE < 0.2


def test_split_refuses_when_a_line_is_missing():
    x = reading(LINES, drop=2)
    with pytest.raises(vg.NoVoice):
        vg.split(x, RATE, LINES)


def test_decode_reads_wav_and_bare_pcm():
    x = reading(LINES[:1])
    a, ra = vg.decode(as_wav(x))
    b, rb = vg.decode((x * 32767).astype("<i2").tobytes(), "audio/L16;codec=pcm;rate=24000")
    assert ra == rb == RATE and len(a) == len(b) == len(x)


def test_pacific_day_follows_daylight_saving():
    # 07:30 UTC is still the day before in California, both in summer (UTC-7) and winter (UTC-8)
    assert vg.pacific_day(dt.datetime(2026, 7, 2, 6, 30, tzinfo=dt.timezone.utc)) == "2026-07-01"
    assert vg.pacific_day(dt.datetime(2026, 7, 2, 7, 30, tzinfo=dt.timezone.utc)) == "2026-07-02"
    assert vg.pacific_day(dt.datetime(2026, 11, 28, 7, 30, tzinfo=dt.timezone.utc)) == "2026-11-27"
    assert vg.pacific_day(dt.datetime(2026, 11, 28, 8, 30, tzinfo=dt.timezone.utc)) == "2026-11-28"


def test_limit_kinds():
    assert vg._limit_kind('{"quotaValue": "0"}') == "none"
    assert vg._limit_kind("generate_content_free_tier_requests, limit: 10, GenerateRequestsPerDayPerProjectPerModel-FreeTier") == "day"
    assert vg._limit_kind("GenerateRequestsPerMinutePerProjectPerModel") == "minute"


@pytest.fixture
def gem(tmp_path, monkeypatch):
    monkeypatch.setattr(vg, "CACHE", tmp_path)
    monkeypatch.setattr(vg, "STATE", tmp_path / "state.json")
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.delenv("GEMINI_TTS", raising=False)
    monkeypatch.setattr(vg, "tts_models", lambda: ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"])
    calls = []

    def ask(model, lines, timeout):
        calls.append((model, list(lines)))
        return as_wav(reading(lines)), "audio/wav"

    monkeypatch.setattr(vg, "_ask", ask)
    vg.LAST.clear()
    return calls


def test_one_request_voices_a_whole_film_and_it_is_kept(gem):
    out = vg.film(LINES, "now")
    assert out["voice"] == "gemini" and all(out["clips"]) and len(gem) == 1
    # asked again: straight from the saved clips, no request
    again = vg.film(LINES, "cached")
    assert again["clips"] == out["clips"] and len(gem) == 1


def test_only_the_new_lines_are_sent(gem):
    vg.film(LINES[:3], "now")
    out = vg.film(LINES[:3] + ["Your numbers: nine point eight one metres per second squared."], "now")
    assert out["voice"] == "gemini" and len(gem) == 2 and len(gem[1][1]) == 1


def test_cached_mode_never_asks(gem):
    out = vg.film(LINES, "cached")
    assert out["voice"] == "piper" and not any(out["clips"]) and not gem


def test_spare_requests_stop_at_the_allowance(gem, monkeypatch):
    monkeypatch.setenv("GEMINI_TTS_SPARE", "1")
    assert vg.film(LINES[:2], "spare")["voice"] == "gemini"
    assert vg.film(LINES[2:4], "spare")["voice"] == "piper"
    # a question someone is waiting for still gets the voice
    assert vg.film(LINES[2:4], "now")["voice"] == "gemini" and len(gem) == 2


def test_daily_limit_moves_to_the_next_model_then_piper(gem, monkeypatch):
    seen = []

    def ask(model, lines, timeout):
        seen.append(model)
        msg = "Quota exceeded: limit: 10, GenerateRequestsPerDayPerProjectPerModel-FreeTier"
        raise httpx.HTTPStatusError("429", request=httpx.Request("POST", "x"), response=httpx.Response(429, text=msg))

    monkeypatch.setattr(vg, "_ask", ask)
    out = vg.film(LINES, "now")
    assert out["voice"] == "piper" and "limit" in out["reason"] and seen == ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"]
    # the rest of the day, no more requests are tried
    vg.film(LINES, "now")
    assert len(seen) == 2


def test_no_key_means_piper(gem, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    assert vg.film(LINES, "now")["voice"] == "piper" and not gem


def test_clip_names_are_checked():
    assert vg.clip_path("../../.env") is None and vg.clip_path("x" * 20) is None


def test_real_surfaces_only_from_the_list(tmp_path, monkeypatch):
    import realism

    monkeypatch.setattr(realism, "CACHE", tmp_path)
    assert realism.fetch("../.env") is None and realism.fetch("planets/pluto.jpg") is None
    (tmp_path / "planets").mkdir()
    (tmp_path / "planets" / "moon.jpg").write_bytes(b"x")
    assert realism.fetch("planets/moon.jpg") == tmp_path / "planets" / "moon.jpg"
