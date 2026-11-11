"""Physical constants (CODATA 2018; the 2019 SI defining constants are exact). Values in SI.

Formulas refer to these by name; the worked solution states which ones were used.
"""

from dataclasses import dataclass

from .dimensions import Dim, parse_unit

# Quantities with a standard value the problem may leave unstated. The solution says when one was used.
DEFAULTS: dict[str, tuple[float, str, str]] = {
    "gravitational_field": (9.81, "m/s^2", "g = 9.81 m/s² (the Earth's surface)"),
    "sound_speed": (343.0, "m/s", "speed of sound = 343 m/s (air at 20 °C)"),
}


@dataclass(frozen=True)
class Constant:
    name: str
    symbol: str  # as written in equations (a SymPy name)
    tex: str
    value: float
    unit: str
    exact: bool = False
    note: str = ""

    @property
    def dim(self) -> Dim:
        return parse_unit(self.unit).dim


CONSTANTS: dict[str, Constant] = {
    c.symbol: c
    for c in (
        Constant("speed of light in vacuum", "c", "c", 299792458.0, "m/s", exact=True),
        Constant("Planck constant", "h", "h", 6.62607015e-34, "J s", exact=True),
        Constant("reduced Planck constant", "hbar", r"\hbar", 1.054571817e-34, "J s"),
        Constant("elementary charge", "e", "e", 1.602176634e-19, "C", exact=True),
        Constant("Boltzmann constant", "k_B", "k_B", 1.380649e-23, "J/K", exact=True),
        Constant("Avogadro constant", "N_A", "N_A", 6.02214076e23, "mol^-1", exact=True),
        Constant("molar gas constant", "R_gas", "R", 8.314462618, "J/(mol K)"),
        Constant("gravitational constant", "G", "G", 6.67430e-11, "N m^2/kg^2"),
        Constant("vacuum permittivity", "epsilon_0", r"\varepsilon_0", 8.8541878128e-12, "F/m"),
        Constant("vacuum permeability", "mu_0", r"\mu_0", 1.25663706212e-6, "H/m"),
        Constant("Coulomb constant", "k_e", "k", 8.9875517923e9, "N m^2/C^2"),
        Constant("electron mass", "m_e", "m_e", 9.1093837015e-31, "kg"),
        Constant("proton mass", "m_p", "m_p", 1.67262192369e-27, "kg"),
        Constant("neutron mass", "m_n", "m_n", 1.67492749804e-27, "kg"),
        Constant("atomic mass unit", "u_amu", "u", 1.66053906660e-27, "kg"),
        Constant("Stefan–Boltzmann constant", "sigma_SB", r"\sigma", 5.670374419e-8, "W/(m^2 K^4)", exact=True),
        Constant("Wien displacement constant", "b_W", "b", 2.897771955e-3, "m K"),
        Constant("Rydberg constant", "R_inf", r"R_\infty", 1.0973731568160e7, "m^-1"),
        Constant("hydrogen ground-state energy", "E_1H", "E_1", 13.605693122994 * 1.602176634e-19, "J", note="13.6 eV"),
        Constant("speed of sound in air at 20 °C", "v_air", r"v_{\text{air}}", 343.0, "m/s", note="dry air, 20 °C"),
        Constant("density of water", "rho_w", r"\rho_{\text{w}}", 1000.0, "kg/m^3", note="at about 4 °C"),
        Constant("standard atmospheric pressure", "p_atm", r"p_{\text{atm}}", 101325.0, "Pa", exact=True),
        Constant("threshold of hearing", "I_ref", "I_0", 1e-12, "W/m^2", exact=True, note="reference intensity for decibels"),
    )
}
