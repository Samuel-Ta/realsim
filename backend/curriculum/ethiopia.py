"""Figures from the Ethiopian Ministry of Education physics textbooks, recreated as RealSim 3D labs.

Used with permission. Each entry names the book, unit and figure, and the lab (an engine with its
parameters, or a 3D family) that recreates it. The lab computes every number; the book only supplies
the picture's setup (and its worked values, which the engines reproduce and the tests check).
"""

from dataclasses import asdict, dataclass, field

BOOKS = {
    "g11": "Physics Grade 11, Student Textbook (Ministry of Education, Ethiopia, 2023)",
    "g12": "Physics Grade 12, Student Textbook (Ministry of Education, Ethiopia, 2023)",
    "g12_2011": "Physics Grade 12, Student Textbook (Ministry of Education, Ethiopia, 2011)",
}


@dataclass(frozen=True)
class TextbookFigure:
    id: str
    book: str  # a key of BOOKS
    grade: int
    unit: str
    figure: str  # the book's own figure number
    title: str
    lab: str  # "engine:<name>" or a 3D family name
    params: dict = field(default_factory=dict)
    section: str = ""  # RealSim curriculum section


FIGURES: tuple[TextbookFigure, ...] = (
    # Grade 11 (2023)
    TextbookFigure("g11-4.14", "g11", 11, "4 Dynamics", "4.14", "A block on an inclined plane", "incline", section="mechanics.forces.inclines"),
    TextbookFigure("g11-4.27", "g11", 11, "4 Dynamics", "4.27", "Two masses over a frictionless pulley", "engine:atwood", {"m1": 4, "m2": 6}, "mechanics.newtons_laws.connected_bodies"),
    TextbookFigure("g11-4.59", "g11", 11, "4 Dynamics", "4.59", "A ballistic pendulum", "engine:ballistic", {}, "momentum.collisions.elastic_inelastic"),
    TextbookFigure("g11-6.8", "g11", 11, "6 Electrostatics and electric circuits", "6.8", "Electric field lines of point charges", "engine:fields", {"arrangement": "dipole"}, "electrostatics.fields.electric_field"),
    TextbookFigure("g11-6.17", "g11", 11, "6 Electrostatics and electric circuits", "6.17 (b)", "Equipotential lines of a point charge", "engine:fields", {"arrangement": "single"}, "electrostatics.potential.potential"),
    TextbookFigure("g11-6.25", "g11", 11, "6 Electrostatics and electric circuits", "6.25", "Three resistors in series", "engine:circuits", {"topology": "series"}, "circuits.resistance.resistor_networks"),
    TextbookFigure("g11-6.26", "g11", 11, "6 Electrostatics and electric circuits", "6.26", "Resistors connected in parallel", "engine:circuits", {"topology": "parallel"}, "circuits.resistance.resistor_networks"),
    # Grade 12 (2023)
    TextbookFigure("g12-2.5a", "g12", 12, "2 Two-dimensional motion", "2.5 (a)", "Trajectories: the effect of launch speed", "engine:projectile", {"compare": "speed"}, "mechanics.kinematics.projectiles"),
    TextbookFigure("g12-2.5b", "g12", 12, "2 Two-dimensional motion", "2.5 (b)", "Trajectories: the effect of launch angle", "engine:projectile", {"compare": "angle"}, "mechanics.kinematics.projectiles"),
    TextbookFigure("g12-2.20", "g12", 12, "2 Two-dimensional motion", "2.20", "The motion of a planet about the Sun", "engine:orbits", {"speed_fraction": 1.2}, "gravitation.orbits.kepler"),
    # Grade 12 (2011)
    TextbookFigure("g12o-1.20", "g12_2011", 12, "1 Thermodynamics", "1.20", "The distribution of molecular speeds in a gas", "engine:gas", {}, "kinetic_theory.molecular.molecular_speeds"),
    TextbookFigure("g12o-2.1", "g12_2011", 12, "2 Oscillations and waves", "2.1", "A simple pendulum", "engine:pendulum", {"amplitude_deg": 10}, "oscillations.shm.pendulum"),
    TextbookFigure("g12o-2.41", "g12_2011", 12, "2 Oscillations and waves", "2.41", "Formation of a stationary wave", "engine:waves", {"harmonic": 3}, "waves.superposition.standing_waves"),
)


def catalogue() -> dict:
    return {"books": BOOKS, "credit": "Figures recreated from the Ethiopian Ministry of Education physics textbooks, with permission.", "figures": [asdict(f) for f in FIGURES]}
