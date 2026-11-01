from dataclasses import dataclass

import pytest

from units import find_quantities, to_si_acceleration, to_si_length, to_si_speed


@dataclass
class Q:
    value: float
    unit: str


@pytest.mark.parametrize(
    "value, unit, expected",
    [(80, "cm", 0.80), (950, "mm", 0.95), (1.2, "m", 1.2), (3, "ft", 0.9144), (30, "in", 0.762)],
)
def test_length(value, unit, expected):
    assert to_si_length(Q(value, unit)) == pytest.approx(expected)


@pytest.mark.parametrize(
    "value, unit, expected",
    [(150, "cm/s", 1.5), (5.4, "km/h", 1.5), (2, "m/s", 2.0), (10, "ft/s", 3.048), (1, "mph", 0.44704)],
)
def test_speed(value, unit, expected):
    assert to_si_speed(Q(value, unit)) == pytest.approx(expected)


@pytest.mark.parametrize(
    "value, unit, expected",
    [(9.81, "m/s^2", 9.81), (32.17, "ft/s^2", 9.805416), (32.2, "ft/s^2", 9.81456)],
)
def test_acceleration(value, unit, expected):
    assert to_si_acceleration(Q(value, unit)) == pytest.approx(expected, rel=1e-6)


@pytest.mark.parametrize(
    "convert, unit",
    [(to_si_length, "furlong"), (to_si_speed, "m"), (to_si_acceleration, "m/s"), (to_si_length, "m/s")],
)
def test_unknown_unit_raises(convert, unit):
    with pytest.raises(ValueError):
        convert(Q(1.0, unit))


def test_find_quantities_in_problem_text():
    text = (
        "A ball rolls down a 10 cm ramp, leaves a 0.9 m table at 1.5m/s, "
        "and lands 45 centimetres away. Take g = 32.2 ft/s^2 (or 9.8)."
    )
    quantities, bare = find_quantities(text)
    expected = [("length", 0.10), ("length", 0.9), ("speed", 1.5), ("length", 0.45), ("acceleration", 9.81456)]
    assert [d for d, _ in quantities] == [d for d, _ in expected]
    for (_, got), (_, want) in zip(quantities, expected):
        assert got == pytest.approx(want)
    assert bare == [9.8]


@pytest.mark.parametrize(
    "text, dimension, si",
    [
        ("3 ft", "length", 0.9144),
        ("6 in", "length", 0.1524),
        ("950 mm", "length", 0.95),
        ("3.6 km/h", "speed", 1.0),
        ("10 mph", "speed", 4.4704),
        ("9.81 m/s²", "acceleration", 9.81),
        ("2 metres per second", "speed", 2.0),
    ],
)
def test_find_quantities_units(text, dimension, si):
    quantities, bare = find_quantities(text)
    assert len(quantities) == 1 and not bare
    assert quantities[0][0] == dimension
    assert quantities[0][1] == pytest.approx(si)
