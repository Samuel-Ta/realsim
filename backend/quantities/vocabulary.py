"""The shared vocabulary of physical quantities: one id per quantity, used by every engine and formula.

Each quantity has a name, a TeX symbol, its SI unit (which fixes its dimension) and a sign rule:
- "+": strictly positive (mass, resistance, time interval ...), so negative roots are rejected;
- "+0": zero or positive (a speed, a distance travelled);
- "any": either sign (a velocity component, a charge, a potential energy).
Temperatures marked absolute convert °C and °F with their offset; differences don't.
"""

from dataclasses import dataclass

from .dimensions import Dim, parse_unit


@dataclass(frozen=True)
class Quantity:
    id: str
    name: str
    tex: str
    unit: str  # SI unit, also the display unit
    sign: str = "+"
    absolute: bool = False  # an absolute temperature

    @property
    def dim(self) -> Dim:
        return parse_unit(self.unit).dim


_TABLE = r"""
# --- kinematics and dynamics
distance | distance | d | m | +0
displacement | displacement | s | m | any
height | height | h | m | +0
length | length | L | m | +
radius | radius | r | m | +
diameter | diameter | D | m | +
position | position | x | m | any
area | area | A | m^2 | +
volume | volume | V | m^3 | +
time | time | t | s | +0
period | period | T | s | +
frequency | frequency | f | Hz | +
angular_frequency | angular frequency | \\omega | rad/s | +
speed | speed | v | m/s | +0
launch_speed | launch speed | u | m/s | +0
initial_velocity | initial velocity | u | m/s | any
final_velocity | final velocity | v | m/s | any
velocity | velocity | v | m/s | any
average_speed | average speed | \\bar v | m/s | +0
acceleration | acceleration | a | m/s^2 | any
mass | mass | m | kg | +
mass_1 | first mass | m_1 | kg | +
mass_2 | second mass | m_2 | kg | +
force | force | F | N | any
net_force | net force | F_{\\text{net}} | N | any
weight | weight | W | N | +
normal_force | normal force | N | N | +0
friction_force | friction force | f | N | +0
friction_coefficient | coefficient of friction | \\mu | 1 | +0
gravitational_field | gravitational field strength | g | m/s^2 | +
angle | angle | \\theta | rad | any
launch_angle | launch angle | \\theta | rad | +
range | horizontal range | R | m | +0
max_height | maximum height | H | m | +0
time_of_flight | time of flight | t_f | s | +
tension | tension | T | N | +0
spring_constant | spring constant | k | N/m | +
extension | extension | x | m | any
centripetal_acceleration | centripetal acceleration | a_c | m/s^2 | +
centripetal_force | centripetal force | F_c | N | +
angular_velocity | angular velocity | \\omega | rad/s | any
# --- energy, work, power, momentum
work | work | W | J | any
energy | energy | E | J | any
kinetic_energy | kinetic energy | E_k | J | +0
potential_energy | potential energy | E_p | J | any
elastic_energy | elastic potential energy | E_e | J | +0
power | power | P | W | any
efficiency | efficiency | \\eta | 1 | +0
useful_energy | useful energy output | E_{\\text{out}} | J | +0
input_energy | energy input | E_{\\text{in}} | J | +
momentum | momentum | p | kg m/s | any
impulse | impulse | J | N s | any
velocity_1 | velocity of the first body | v_1 | m/s | any
velocity_2 | velocity of the second body | v_2 | m/s | any
final_velocity_1 | final velocity of the first body | v_1' | m/s | any
final_velocity_2 | final velocity of the second body | v_2' | m/s | any
common_velocity | common final velocity | v' | m/s | any
coefficient_of_restitution | coefficient of restitution | e | 1 | +0
# --- rotation and statics
torque | torque (moment) | \\tau | N m | any
lever_arm | perpendicular distance (lever arm) | d | m | +
moment_of_inertia | moment of inertia | I | kg m^2 | +
angular_acceleration | angular acceleration | \\alpha | rad/s^2 | any
angular_momentum | angular momentum | L | kg m^2/s | any
rotational_kinetic_energy | rotational kinetic energy | E_{\\text{rot}} | J | +0
angular_displacement | angular displacement | \\theta | rad | any
# --- gravitation
gravitational_force | gravitational force | F | N | +
gravitational_potential | gravitational potential | V_g | J/kg | any
gravitational_potential_energy | gravitational potential energy | U | J | any
orbital_radius | orbital radius | r | m | +
orbital_speed | orbital speed | v | m/s | +
orbital_period | orbital period | T | s | +
escape_speed | escape speed | v_{\\text{esc}} | m/s | +
central_mass | mass of the central body | M | kg | +
semi_major_axis | semi-major axis | a | m | +
# --- fluids
density | density | \\rho | kg/m^3 | +
pressure | pressure | p | Pa | any
pressure_difference | pressure difference | \\Delta p | Pa | any
depth | depth | h | m | +0
buoyant_force | buoyant force | F_b | N | +0
submerged_volume | submerged volume | V | m^3 | +
volume_flow_rate | volume flow rate | Q | m^3/s | +
flow_speed | flow speed | v | m/s | +0
flow_speed_1 | flow speed at point 1 | v_1 | m/s | +0
flow_speed_2 | flow speed at point 2 | v_2 | m/s | +0
area_1 | cross-section area at point 1 | A_1 | m^2 | +
area_2 | cross-section area at point 2 | A_2 | m^2 | +
pressure_1 | pressure at point 1 | p_1 | Pa | any
pressure_2 | pressure at point 2 | p_2 | Pa | any
height_1 | height of point 1 | h_1 | m | any
height_2 | height of point 2 | h_2 | m | any
viscosity | dynamic viscosity | \\eta | Pa s | +
drag_force | drag force | F_d | N | +0
terminal_speed | terminal speed | v_t | m/s | +
drag_coefficient | drag coefficient | C_d | 1 | +
# --- oscillations and waves
amplitude | amplitude | A | m | +
wavelength | wavelength | \\lambda | m | +
wave_speed | wave speed | v | m/s | +
wave_number | wave number | k | rad/m | +
phase | phase | \\phi | rad | any
pendulum_length | pendulum length | L | m | +
string_tension | string tension | T | N | +
linear_density | linear mass density | \\mu | kg/m | +
harmonic_number | harmonic number | n | 1 | +
intensity | intensity | I | W/m^2 | +
sound_level | sound intensity level | \\beta | dB | any
source_speed | speed of the source | v_s | m/s | any
observer_speed | speed of the observer | v_o | m/s | any
observed_frequency | observed frequency | f' | Hz | +
source_frequency | source frequency | f | Hz | +
beat_frequency | beat frequency | f_b | Hz | +0
frequency_1 | first frequency | f_1 | Hz | +
frequency_2 | second frequency | f_2 | Hz | +
damping_constant | damping constant | b | kg/s | +0
# --- thermodynamics and kinetic theory
temperature | temperature | T | K | + | abs
temperature_1 | initial temperature | T_1 | K | + | abs
temperature_2 | final temperature | T_2 | K | + | abs
temperature_change | temperature change | \\Delta T | K | any
heat | heat | Q | J | any
specific_heat | specific heat capacity | c | J/(kg K) | +
latent_heat | specific latent heat | L | J/kg | +
internal_energy_change | change in internal energy | \\Delta U | J | any
work_done_by_gas | work done by the gas | W | J | any
amount | amount of substance | n | mol | +
number_of_particles | number of particles | N | 1 | +
pressure_gas_1 | initial pressure | p_1 | Pa | +
pressure_gas_2 | final pressure | p_2 | Pa | +
volume_1 | initial volume | V_1 | m^3 | +
volume_2 | final volume | V_2 | m^3 | +
rms_speed | rms speed | v_{\\text{rms}} | m/s | +
molar_mass | molar mass | M | kg/mol | +
particle_mass | particle mass | m | kg | +
mean_kinetic_energy | mean kinetic energy per particle | \\bar E_k | J | +
thermal_conductivity | thermal conductivity | k | W/(m K) | +
heat_flow_rate | rate of heat flow | P | W | any
thickness | thickness | d | m | +
efficiency_carnot | Carnot efficiency | \\eta | 1 | +0
hot_temperature | hot reservoir temperature | T_H | K | + | abs
cold_temperature | cold reservoir temperature | T_C | K | + | abs
entropy_change | entropy change | \\Delta S | J/K | any
emissivity | emissivity | \\varepsilon | 1 | +
radiated_power | radiated power | P | W | +
expansion_coefficient | linear expansion coefficient | \\alpha | 1/K | +
length_change | change in length | \\Delta L | m | any
original_length | original length | L_0 | m | +
# --- electricity and magnetism
charge | charge | q | C | any
charge_1 | first charge | q_1 | C | any
charge_2 | second charge | q_2 | C | any
electric_force | electric force | F | N | any
electric_field | electric field strength | E | V/m | any
electric_potential | electric potential | V | V | any
potential_difference | potential difference | V | V | any
voltage | voltage | V | V | any
emf | emf | \\mathcal{E} | V | any
current | current | I | A | any
resistance | resistance | R | Ω | +
resistance_1 | first resistance | R_1 | Ω | +
resistance_2 | second resistance | R_2 | Ω | +
resistance_3 | third resistance | R_3 | Ω | +
equivalent_resistance | equivalent resistance | R_{\\text{eq}} | Ω | +
internal_resistance | internal resistance | r | Ω | +0
resistivity | resistivity | \\rho | Ω m | +
conductor_length | conductor length | L | m | +
cross_section_area | cross-sectional area | A | m^2 | +
electrical_power | electrical power | P | W | any
electrical_energy | electrical energy | E | J | any
capacitance | capacitance | C | F | +
capacitance_1 | first capacitance | C_1 | F | +
capacitance_2 | second capacitance | C_2 | F | +
equivalent_capacitance | equivalent capacitance | C_{\\text{eq}} | F | +
stored_energy | stored energy | U | J | +0
plate_separation | plate separation | d | m | +
plate_area | plate area | A | m^2 | +
relative_permittivity | relative permittivity | \\varepsilon_r | 1 | +
time_constant | time constant | \\tau | s | +
initial_charge | initial charge | Q_0 | C | any
magnetic_field | magnetic flux density | B | T | +0
magnetic_force | magnetic force | F | N | +0
magnetic_flux | magnetic flux | \\Phi | Wb | any
number_of_turns | number of turns | N | 1 | +
turns_primary | primary turns | N_p | 1 | +
turns_secondary | secondary turns | N_s | 1 | +
voltage_primary | primary voltage | V_p | V | +
voltage_secondary | secondary voltage | V_s | V | +
current_primary | primary current | I_p | A | +
current_secondary | secondary current | I_s | A | +
inductance | inductance | L | H | +
induced_emf | induced emf | \\mathcal{E} | V | any
flux_change | change in magnetic flux | \\Delta\\Phi | Wb | any
wire_length | length of wire in the field | L | m | +
distance_from_wire | distance from the wire | r | m | +
turns_per_length | turns per unit length | n | 1/m | +
peak_voltage | peak voltage | V_0 | V | +
rms_voltage | rms voltage | V_{\\text{rms}} | V | +
peak_current | peak current | I_0 | A | +
rms_current | rms current | I_{\\text{rms}} | A | +
capacitive_reactance | capacitive reactance | X_C | Ω | +
inductive_reactance | inductive reactance | X_L | Ω | +
impedance | impedance | Z | Ω | +
resonant_frequency | resonant frequency | f_0 | Hz | +
power_factor | power factor | \\cos\\varphi | 1 | +0
# --- optics and EM waves
refractive_index | refractive index | n | 1 | +
refractive_index_1 | refractive index of the first medium | n_1 | 1 | +
refractive_index_2 | refractive index of the second medium | n_2 | 1 | +
incidence_angle | angle of incidence | \\theta_1 | rad | +0
refraction_angle | angle of refraction | \\theta_2 | rad | +0
critical_angle | critical angle | \\theta_c | rad | +
focal_length | focal length | f | m | any
object_distance | object distance | u | m | +
image_distance | image distance | v | m | any
magnification | magnification | m | 1 | any
object_height | object height | h_o | m | +
image_height | image height | h_i | m | any
lens_power | lens power | P | 1/m | any
slit_separation | slit separation | d | m | +
fringe_spacing | fringe spacing | \\Delta y | m | +
screen_distance | slit-to-screen distance | D | m | +
order | order | n | 1 | +
grating_spacing | grating line spacing | d | m | +
slit_width | slit width | a | m | +
polarizer_angle | angle between polarizer axes | \\theta | rad | any
incident_intensity | incident intensity | I_0 | W/m^2 | +
transmitted_intensity | transmitted intensity | I | W/m^2 | +0
light_speed_medium | speed of light in the medium | v | m/s | +
# --- modern, atomic, nuclear, quantum, relativity
photon_energy | photon energy | E | J | +
work_function | work function | \\phi | J | +
max_kinetic_energy | maximum kinetic energy | E_{k,\\max} | J | +0
threshold_frequency | threshold frequency | f_0 | Hz | +
stopping_potential | stopping potential | V_s | V | +0
de_broglie_wavelength | de Broglie wavelength | \\lambda | m | +
quantum_number | principal quantum number | n | 1 | +
quantum_number_1 | lower level | n_1 | 1 | +
quantum_number_2 | upper level | n_2 | 1 | +
energy_level | energy of level n | E_n | J | any
atomic_number | atomic number | Z | 1 | +
half_life | half-life | t_{1/2} | s | +
decay_constant | decay constant | \\lambda | 1/s | +
activity | activity | A | Bq | +0
initial_activity | initial activity | A_0 | Bq | +
remaining_nuclei | nuclei remaining | N | 1 | +0
initial_nuclei | initial number of nuclei | N_0 | 1 | +
mass_defect | mass defect | \\Delta m | kg | +
binding_energy | binding energy | E_b | J | +
rest_mass | rest mass | m_0 | kg | +
rest_energy | rest energy | E_0 | J | +
lorentz_factor | Lorentz factor | \\gamma | 1 | +
proper_time | proper time | \\Delta t_0 | s | +
dilated_time | dilated time | \\Delta t | s | +
proper_length | proper length | L_0 | m | +
contracted_length | contracted length | L | m | +
relative_speed | relative speed | v | m/s | +0
position_uncertainty | position uncertainty | \\Delta x | m | +
momentum_uncertainty | momentum uncertainty | \\Delta p | kg m/s | +
box_length | box width | L | m | +
# --- astrophysics
luminosity | luminosity | L | W | +
stellar_radius | stellar radius | R | m | +
surface_temperature | surface temperature | T | K | + | abs
peak_wavelength | peak wavelength | \\lambda_{\\max} | m | +
recession_speed | recession speed | v | m/s | +
galaxy_distance | distance | d | m | +
hubble_constant | Hubble constant | H_0 | 1/s | +
schwarzschild_radius | Schwarzschild radius | r_s | m | +
redshift | redshift | z | 1 | +0
observed_wavelength | observed wavelength | \\lambda_{\\text{obs}} | m | +
emitted_wavelength | emitted wavelength | \\lambda_{\\text{emit}} | m | +
flux | flux (brightness) | F | W/m^2 | +
# --- electronics and semiconductors
gain | voltage gain | A_v | 1 | any
input_voltage | input voltage | V_{\\text{in}} | V | any
output_voltage | output voltage | V_{\\text{out}} | V | any
feedback_resistance | feedback resistance | R_f | Ω | +
input_resistance | input resistance | R_{\\text{in}} | Ω | +
base_current | base current | I_B | A | +
collector_current | collector current | I_C | A | +
current_gain | current gain | \\beta | 1 | +
forward_voltage | diode forward voltage | V_F | V | +
supply_voltage | supply voltage | V_S | V | +
# --- additions used across chapters
sound_speed | speed of sound | v | m/s | +
force_1 | first force | F_1 | N | +
force_2 | second force | F_2 | N | +
lever_arm_1 | distance of the first force from the pivot | d_1 | m | +
lever_arm_2 | distance of the second force from the pivot | d_2 | m | +
bending_moment | bending moment | M | N m | any
stress | stress | \sigma | Pa | any
strain | strain | \varepsilon | 1 | any
youngs_modulus | Young modulus | E | Pa | +
surface_tension | surface tension | \gamma | N/m | +
contact_angle | contact angle | \theta | rad | +0
reynolds_number | Reynolds number | Re | 1 | +
initial_amplitude | initial amplitude | A_0 | m | +
electric_potential_energy | electric potential energy | U | J | any
population_ratio | population ratio | N_2/N_1 | 1 | +
energy_gap | energy difference | \Delta E | J | +
entropy | entropy | S | J/K | +0
multiplicity | number of microstates | \Omega | 1 | +
wavelength_shift | wavelength shift | \Delta\lambda | m | +0
oscillator_level | oscillator level | n | 1 | +0
component_x | x-component | F_x | 1 | any
component_y | y-component | F_y | 1 | any
resultant | resultant magnitude | R | 1 | +0
mass_initial | initial mass | m_0 | kg | +
mass_final | final mass | m_f | kg | +
exhaust_speed | exhaust speed | v_e | m/s | +
speed_change | change in speed | \Delta v | m/s | +0
total_energy | total energy | E | J | +
# --- measurement
absolute_uncertainty | absolute uncertainty | \\Delta x | 1 | +0
measured_value | measured value | x | 1 | any
percentage_uncertainty | percentage uncertainty | \\% | 1 | +0
"""


def _load() -> dict[str, Quantity]:
    out: dict[str, Quantity] = {}
    for line in _TABLE.strip().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        parts = [p.strip() for p in line.split("|")]
        qid, name, tex, unit, sign = parts[:5]
        absolute = len(parts) > 5 and parts[5] == "abs"
        if qid in out:
            raise ValueError(f"quantity {qid} defined twice")
        out[qid] = Quantity(qid, name, tex.replace("\\\\", "\\"), unit, sign, absolute)
    return out


QUANTITIES: dict[str, Quantity] = _load()
