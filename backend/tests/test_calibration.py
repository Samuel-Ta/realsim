import math

import numpy as np
import pytest

from calibration import Calibration, origin_below_edge


def make(length=0.5, d_px=250.0, origin=(100.0, 400.0), **kw):
    return Calibration.from_ruler((50.0, 300.0), (50.0, 300.0 - d_px), length, origin, **kw)


def test_scale_from_ruler():
    # 0.5 m over 250 px -> 2 mm per pixel
    assert make().m_per_px == pytest.approx(0.002)


def test_scale_uses_true_distance_for_tilted_ruler():
    cal = Calibration.from_ruler((0, 0), (300, 400), 1.0, (0, 0))  # 500 px long
    assert cal.m_per_px == pytest.approx(0.002)


def test_scale_uncertainty_hand_calculated():
    # s_L/L = 0.0005/0.5 = 0.001; s_d/d = sqrt(2)*1/250 = 0.0056569
    # rel = sqrt(0.001^2 + 0.0056569^2) = 0.0057446 -> sigma = 0.002 * rel
    cal = make(length_sigma_m=0.0005, click_sigma_px=1.0)
    assert cal.scale_rel_sigma == pytest.approx(0.0057446, rel=1e-4)
    assert cal.m_per_px_sigma == pytest.approx(1.14891e-5, rel=1e-4)


def test_longer_ruler_in_pixels_gives_smaller_uncertainty():
    assert make(d_px=500, length=1.0).scale_rel_sigma < make().scale_rel_sigma


def test_to_world_flips_y_and_uses_origin():
    cal = make()  # 2 mm/px, origin (100, 400)
    x, y = cal.to_world([100, 150, 100], [400, 400, 300])
    np.testing.assert_allclose(x, [0.0, 0.1, 0.0])
    np.testing.assert_allclose(y, [0.0, 0.0, 0.2])  # 100 px *up* the image is +0.2 m


def test_length_between_marks():
    cal = make()
    value, sigma = cal.length_m((100, 400), (100, 0))  # 400 px
    assert value == pytest.approx(0.8)
    expected = math.hypot(400 * cal.m_per_px_sigma, math.sqrt(2) * 1.0 * 0.002)
    assert sigma == pytest.approx(expected)


def test_origin_below_edge():
    assert origin_below_edge((412.3, 120.0), (700.0, 515.5)) == (412.3, 515.5)


@pytest.mark.parametrize("length, b", [(0.0, (50, 50)), (-1.0, (50, 50)), (0.5, (52, 302))])
def test_bad_ruler_rejected(length, b):
    with pytest.raises(ValueError):
        Calibration.from_ruler((50, 300), b, length, (0, 0))
