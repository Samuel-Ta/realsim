"""Video endpoints: upload, sample, frames, and measure (on synthetic videos)."""

import uuid

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

import api
import videos
from synthetic import SceneConfig, generate

client = TestClient(api.app)


@pytest.fixture(autouse=True)
def upload_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(videos, "UPLOAD_DIR", tmp_path)
    return tmp_path


@pytest.fixture
def known_video(upload_dir):
    """A synthetic video stored as an upload, with its ground truth."""
    video_id = uuid.uuid4().hex
    cfg = SceneConfig(v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=5)
    truth = generate(cfg, upload_dir / f"{video_id}.mp4")
    return video_id, cfg, truth


def marks_from(truth, frame_index=10, **overrides):
    ball = truth.frames[frame_index]
    pt = lambda xy: {"x": xy[0], "y": xy[1]}  # noqa: E731
    body = dict(
        frame_index=frame_index,
        ball=pt((ball["x_px"], ball["y_px"])),
        ruler_a=pt(truth.ruler_px[0]),
        ruler_b=pt(truth.ruler_px[1]),
        ruler_length_m=truth.config["ruler_length"],
        table_edge=pt(truth.table_edge_px),
        floor=pt(truth.origin_px),
    )
    body.update(overrides)
    return body


def test_sample_video(upload_dir):
    r = client.post("/api/videos/sample")
    assert r.status_code == 200
    body = r.json()
    assert body["synthetic"] is True
    assert body["fps"] == pytest.approx(60)
    assert body["frame_count"] > 10
    assert (upload_dir / f"{body['video_id']}.mp4").exists()


def test_upload_and_frame(known_video, upload_dir):
    video_id, _, _ = known_video
    data = (upload_dir / f"{video_id}.mp4").read_bytes()
    r = client.post("/api/videos", files={"file": ("throw.mp4", data, "video/mp4")})
    assert r.status_code == 200
    info = r.json()
    assert info["width"] == 960 and info["height"] == 540 and info["synthetic"] is False

    f = client.get(f"/api/videos/{info['video_id']}/frames/5.jpg")
    assert f.status_code == 200 and f.headers["content-type"] == "image/jpeg"
    img = cv2.imdecode(np.frombuffer(f.content, np.uint8), cv2.IMREAD_COLOR)
    assert img.shape == (540, 960, 3)


@pytest.mark.parametrize(
    "name, data",
    [("notes.txt", b"hello"), ("broken.mp4", b"\x00" * 2048), ("noext", b"\x00")],
)
def test_upload_rejects_non_videos(name, data, upload_dir):
    r = client.post("/api/videos", files={"file": (name, data, "application/octet-stream")})
    assert r.status_code == 422
    assert list(upload_dir.iterdir()) == []  # nothing left behind


@pytest.mark.parametrize("video_id", ["0" * 32, "../../etc/passwd", "abc"])
def test_unknown_video(video_id):
    assert client.get(f"/api/videos/{video_id}/frames/0.jpg").status_code == 404


def test_frame_out_of_range(known_video):
    video_id, _, _ = known_video
    assert client.get(f"/api/videos/{video_id}/frames/99999.jpg").status_code == 422


def test_measure_recovers_true_path(known_video):
    video_id, cfg, truth = known_video
    r = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth))
    assert r.status_code == 200, r.text
    m = r.json()
    assert m["frames_found"] == m["frames_total"] == len(truth.frames)
    x = np.array(m["x_m"], float)
    y = np.array(m["y_m"], float)
    tx = np.array([f["x_m"] for f in truth.frames])
    ty = np.array([f["y_m"] for f in truth.frames])
    assert np.max(np.hypot(x - tx, y - ty)) < 0.003
    assert m["table_height_m"]["value"] == pytest.approx(cfg.h, abs=3 * m["table_height_m"]["sigma"])
    assert 0 < m["scale_rel_sigma"] < 0.02
    assert any("plane" in s for s in m["limitations"])

    fit = m["fit"]
    assert m["fit_error"] is None and fit is not None
    for name, true in (("g", cfg.g), ("v0", cfg.v0)):
        e = fit[name]
        assert abs(e["value"] - true) < 3 * e["sigma"]
        assert set(e["budget"]) == {"fit", "calibration", "camera"}
    assert set(fit["landing_x"]["budget"]) == {"fit", "calibration", "origin", "camera"}
    assert fit["table_height_m"] == m["table_height_m"]
    r, g, b = (int(m["ball_rgb"][i : i + 2], 16) for i in (1, 3, 5))
    assert r > 200 and 90 < g < 170 and b < 60  # the synthetic ball is orange
    assert len(fit["curve_x"]) == len(fit["curve_y"]) > 10


def test_measure_reports_unfittable_flight(known_video):
    """Marks that put the table edge beyond the whole path: tracking works, fitting can't."""
    video_id, _, truth = known_video
    r = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth, table_edge={"x": 955, "y": 100}))
    assert r.status_code == 200
    m = r.json()
    assert m["fit"] is None and "table edge" in m["fit_error"]


def test_measure_rejects_ball_mark_on_background(known_video):
    video_id, _, truth = known_video
    body = marks_from(truth, ball={"x": 900, "y": 40})  # plain wall
    r = client.post(f"/api/videos/{video_id}/measure", json=body)
    assert r.status_code == 422
    assert "doesn't move" in r.json()["detail"]


def test_measure_rejects_ball_mark_on_a_dark_static_object(known_video):
    video_id, _, truth = known_video
    ox, oy = truth.origin_px  # the grey floor: neither coloured nor bright
    r = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth, ball={"x": ox + 150, "y": oy + 12}))
    assert r.status_code == 422
    assert "doesn't move" in r.json()["detail"] or "moving" in r.json()["detail"]


def test_measure_rejects_degenerate_ruler(known_video):
    video_id, _, truth = known_video
    a = {"x": truth.ruler_px[0][0], "y": truth.ruler_px[0][1]}
    r = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth, ruler_b=a))
    assert r.status_code == 422


def test_samples_vary_like_real_repeats_and_state_their_truth(upload_dir):
    samples = [client.post("/api/videos/sample").json() for _ in range(3)]
    # Speeds are random to 1 mm/s, so two can coincide by chance; three can't all.
    assert len({s["truth"]["v0"] for s in samples}) > 1
    a = samples[0]
    for s in samples:
        assert s["synthetic"] is True
        assert s["truth"]["v0"] == pytest.approx(1.45, rel=0.08)
        assert s["truth"]["g"] == 9.81 and s["truth"]["h"] == 0.78
    # The truth file sits next to the video but is never served as the video.
    assert client.get(f"/api/videos/{a['video_id']}/frames/0.jpg").status_code == 200


def test_uploads_have_no_truth(known_video, upload_dir):
    video_id, _, _ = known_video
    data = (upload_dir / f"{video_id}.mp4").read_bytes()
    info = client.post("/api/videos", files={"file": ("throw.mp4", data, "video/mp4")}).json()
    assert info["synthetic"] is False and info["truth"] is None


def test_samples_share_one_scene(tmp_path):
    """Repeats are filmed with the same set-up: only the throw changes, so
    the ruler, table edge and floor sit at the same pixels in every sample."""
    a, b = (generate(videos.sample_config(seed), tmp_path / f"{seed}.mp4") for seed in (1, 99))
    assert a.config["v0"] != b.config["v0"]
    assert a.px_per_m == pytest.approx(b.px_per_m)
    for key in ("origin_px", "table_edge_px"):
        assert getattr(a, key) == pytest.approx(getattr(b, key))
    assert np.allclose(a.ruler_px, b.ruler_px)


def test_old_uploads_are_removed(upload_dir):
    import os
    import time

    old, new = upload_dir / f"{'a' * 32}.mp4", upload_dir / f"{'b' * 32}.mp4"
    old.write_bytes(b"x")
    new.write_bytes(b"x")
    two_days_ago = time.time() - 48 * 3600
    os.utime(old, (two_days_ago, two_days_ago))
    assert videos.remove_old(24 * 3600) == 1
    assert not old.exists() and new.exists()


def test_ball_moving_right_to_left(upload_dir):
    """The same throw filmed from the other side: mirror the video and the marks."""
    cfg = SceneConfig(v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=8)
    truth = generate(cfg, upload_dir / "src.mp4")
    video_id = uuid.uuid4().hex
    cap = cv2.VideoCapture(str(upload_dir / "src.mp4"))
    out = cv2.VideoWriter(str(upload_dir / f"{video_id}.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), cfg.fps, (cfg.width, cfg.height))
    while True:
        ok, f = cap.read()
        if not ok:
            break
        out.write(cv2.flip(f, 1))
    cap.release()
    out.release()

    def mirror(p):
        return {"x": cfg.width - 1 - p["x"], "y": p["y"]}

    body = marks_from(truth)
    for key in ("ball", "ruler_a", "ruler_b", "table_edge", "floor"):
        body[key] = mirror(body[key])
    m = client.post(f"/api/videos/{video_id}/measure", json=body).json()
    fit = m["fit"]
    assert fit is not None, m["fit_error"]
    assert any("right to left" in n for n in fit["notes"])
    for name, true in (("g", cfg.g), ("v0", cfg.v0)):
        assert abs(fit[name]["value"] - true) < 3 * fit[name]["sigma"]
    assert fit["landing_x"]["value"] > 0


@pytest.mark.parametrize("roll", [3.0, -6.0, 12.0])
def test_rotated_phone_is_corrected(upload_dir, roll):
    """A phone resting crooked: g and v0 come out right, and the student is told."""
    video_id = uuid.uuid4().hex
    cfg = SceneConfig(v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=5, camera_roll=roll)
    truth = generate(cfg, upload_dir / f"{video_id}.mp4")
    m = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth)).json()
    fit = m["fit"]
    assert fit is not None, m["fit_error"]
    assert abs(abs(fit["camera_roll_deg"]) - abs(roll)) < 0.5
    assert any("rotated" in n for n in fit["notes"])
    for name, true in (("g", cfg.g), ("v0", cfg.v0), ("launch_vy", 0.0)):
        e = fit[name]
        assert abs(e["value"] - true) < 3 * e["sigma"], (name, e)
    assert "camera" in fit["v0"]["budget"]
    assert abs(fit["table_height_m"]["value"] - cfg.h) < 3 * fit["table_height_m"]["sigma"]


def test_level_phone_is_left_alone(known_video):
    video_id, _, truth = known_video
    fit = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth)).json()["fit"]
    assert fit["camera_roll_deg"] == 0 and fit["camera_tilt_deg"] == 0
    # Still honest about how far a level-looking phone can be vouched for, and still tight.
    assert 0 < fit["g"]["budget"]["camera"] < 0.05 * fit["g"]["value"]
    assert fit["v0"]["sigma"] < 0.05 * fit["v0"]["value"]


def test_measure_with_the_ball_as_the_ruler(known_video):
    video_id, cfg, truth = known_video
    body = marks_from(truth, ball_diameter_m=2 * cfg.ball_radius, ball_diameter_sigma_m=0.0005)
    for key in ("ruler_a", "ruler_b", "ruler_length_m"):
        del body[key]
    r = client.post(f"/api/videos/{video_id}/measure", json=body)
    assert r.status_code == 200, r.text
    m = r.json()
    fit = m["fit"]
    assert fit["scale_source"] == "ball"
    assert m["scale_rel_sigma"] > 0.03  # wider than a ruler's, and honest about it
    for name, true in (("g", cfg.g), ("v0", cfg.v0)):
        assert abs(fit[name]["value"] - true) < 3 * fit[name]["sigma"]
    assert fit["ball_radius_m"] == pytest.approx(cfg.ball_radius)
    assert any("ball's stated size" in s for s in m["limitations"])
    assert not any("ruler lies" in s for s in m["limitations"])


def test_measure_needs_exactly_one_scale(known_video):
    video_id, _, truth = known_video
    both = marks_from(truth, ball_diameter_m=0.04)
    assert client.post(f"/api/videos/{video_id}/measure", json=both).status_code == 422
    neither = marks_from(truth)
    for key in ("ruler_a", "ruler_b", "ruler_length_m"):
        del neither[key]
    assert client.post(f"/api/videos/{video_id}/measure", json=neither).status_code == 422
    half = marks_from(truth)
    del half["ruler_b"]
    assert client.post(f"/api/videos/{video_id}/measure", json=half).status_code == 422


POSES = [
    dict(camera_pitch=12),
    dict(camera_pitch=20),
    dict(camera_pitch=-20),
    dict(camera_yaw=20),
    dict(camera_yaw=30),
    dict(camera_pitch=15, camera_yaw=15, camera_roll=5),
]


def _measure_with_ball(upload_dir, cfg):
    video_id = uuid.uuid4().hex
    truth = generate(cfg, upload_dir / f"{video_id}.mp4")
    body = marks_from(truth, ball_diameter_m=2 * cfg.ball_radius, ball_diameter_sigma_m=0.001)
    for key in ("ruler_a", "ruler_b", "ruler_length_m"):
        del body[key]
    return client.post(f"/api/videos/{video_id}/measure", json=body).json()


@pytest.mark.parametrize("pose", POSES, ids=lambda p: "-".join(f"{k[7:]}{v}" for k, v in p.items()))
def test_badly_placed_phone_is_detected_and_stays_within_its_uncertainty(upload_dir, pose):
    cfg = SceneConfig(ball_radius=0.0335, v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=7, **pose)
    fit = _measure_with_ball(upload_dir, cfg)["fit"]
    assert fit is not None
    assert fit["camera_tilt_deg"] > 3
    assert any("side-on" in n for n in fit["notes"])
    for name, true in (("g", cfg.g), ("v0", cfg.v0)):
        e = fit[name]
        assert "camera" in e["budget"]
        assert abs(e["value"] - true) < 3 * e["sigma"], (name, e)
    assert abs(fit["g"]["value"] - cfg.g) / cfg.g < 0.15  # usefully close, not just a wide error bar


def test_level_phone_keeps_its_precision(upload_dir):
    cfg = SceneConfig(ball_radius=0.0335, v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=7)
    fit = _measure_with_ball(upload_dir, cfg)["fit"]
    assert fit["camera_tilt_deg"] == 0
    assert fit["camera_angle_precision_deg"] > 0  # says how far it can vouch for that
    assert fit["g"]["sigma"] < 0.10 * fit["g"]["value"]


@pytest.mark.parametrize("yaw", [-20, -15, -8, 8, 15, 20])
def test_turned_phone_with_a_ruler_is_no_longer_confidently_wrong(upload_dir, yaw):
    """Before: g off by +16% at 16 sigma with a phone turned 15 degrees, and -8% at 12 sigma at -8."""
    video_id = uuid.uuid4().hex
    cfg = SceneConfig(ball_radius=0.0335, v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=5, camera_yaw=yaw)
    truth = generate(cfg, upload_dir / f"{video_id}.mp4")
    fit = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth)).json()["fit"]
    assert abs(fit["g"]["value"] - cfg.g) < 3 * fit["g"]["sigma"], fit["g"]


def test_real_frame_rate_for_a_slow_motion_file(upload_dir):
    """A file that says 30 fps but was recorded at 120: g is 16x off unless told the truth."""
    video_id = uuid.uuid4().hex
    cfg = SceneConfig(v0=1.4, h=0.8, fps=120, noise_sigma=4, blur=0.3, seed=9)
    truth = generate(cfg, upload_dir / "src.mp4")
    cap = cv2.VideoCapture(str(upload_dir / "src.mp4"))
    out = cv2.VideoWriter(str(upload_dir / f"{video_id}.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 30, (cfg.width, cfg.height))
    while True:
        ok, f = cap.read()
        if not ok:
            break
        out.write(f)
    cap.release()
    out.release()

    wrong = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth)).json()["fit"]
    assert wrong["g"]["value"] == pytest.approx(cfg.g / 16, rel=0.1)

    told = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth, capture_fps=120)).json()
    fit = told["fit"]
    assert told["fps"] == 120 and any("recording rate" in n for n in fit["notes"])
    for name, true in (("g", cfg.g), ("v0", cfg.v0)):
        assert abs(fit[name]["value"] - true) < 3 * fit[name]["sigma"]


@pytest.mark.parametrize(
    "pose",
    [{}, {"camera_roll": 6.0}, {"camera_pitch": 15.0, "camera_yaw": 15.0, "camera_roll": 4.0}],
    ids=["level", "rotated", "turned-and-rotated"],
)
def test_metres_map_back_onto_the_real_footage(upload_dir, pose):
    """Anything drawn in metres must land on the ball in the video, whatever the camera did."""
    video_id = uuid.uuid4().hex
    cfg = SceneConfig(v0=1.4, h=0.8, noise_sigma=4, blur=0.4, seed=5, **pose)
    truth = generate(cfg, upload_dir / f"{video_id}.mp4")
    m = client.post(f"/api/videos/{video_id}/measure", json=marks_from(truth)).json()
    H = np.array(m["fit"]["world_to_px"])
    for i in m["fit"]["frames_used"]:
        p = H @ np.array([m["x_m"][i], m["y_m"][i], 1.0])
        assert p[0] / p[2] == pytest.approx(m["x_px"][i], abs=0.01)
        assert p[1] / p[2] == pytest.approx(m["y_px"][i], abs=0.01)


def test_prepared_frames_match_single_frames(known_video):
    video_id, _, _ = known_video
    direct = cv2.imdecode(np.frombuffer(client.get(f"/api/videos/{video_id}/frames/10.jpg").content, np.uint8), cv2.IMREAD_GRAYSCALE)
    r = client.post(f"/api/videos/{video_id}/frames/prepare", params={"first": 4, "last": 20, "stride": 2})
    assert r.status_code == 200 and r.json()["frames"] == 9
    assert (video_id, 10) in videos._frame_cache and (video_id, 11) not in videos._frame_cache
    cached = cv2.imdecode(np.frombuffer(client.get(f"/api/videos/{video_id}/frames/10.jpg").content, np.uint8), cv2.IMREAD_GRAYSCALE)
    assert np.abs(cached.astype(int) - direct.astype(int)).mean() < 2  # the same frame, re-encoded


def test_prepare_rejects_silly_ranges(known_video):
    video_id, _, _ = known_video
    assert client.post(f"/api/videos/{video_id}/frames/prepare", params={"first": 0, "last": 999999}).status_code == 422
