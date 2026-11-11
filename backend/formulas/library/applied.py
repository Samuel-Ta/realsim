"""Semiconductors and electronics, astrophysics, experimental physics and mathematical tools."""

from ._dsl import F

FORMULAS = [
    # --- semiconductors and electronics
    F("transistor_gain", "Transistor current gain", "I_C = beta*I_B", "I_C:collector_current beta:current_gain I_B:base_current", "semiconductors.devices.transistors", "model",
      assume=["bipolar transistor in its active region"], examples=["beta=100; I_B=20 µA -> I_C=2 mA"]),
    F("led_resistor", "Series resistor for an LED or diode", "R = (V_S - V_F)/I", "R:resistance V_S:supply_voltage V_F:forward_voltage I:current", "semiconductors.devices.diodes", "model",
      assume=["constant forward voltage"], requires=["V_S > V_F"], examples=["V_S=9 V; V_F=2 V; I=20 mA -> R=350 Ω"], cues=[r"led|diode"]),
    F("inverting_amplifier", "Inverting amplifier", "V_out = -R_f*V_in/R_in", "V_out:output_voltage R_f:feedback_resistance V_in:input_voltage R_in:input_resistance", "electronics.analogue.amplifiers", "model",
      assume=["ideal op-amp", "output within the supply rails"], cues=[r"(?<!non-)(?<!non )\binverting\b"], examples=["R_f=100 kΩ; R_in=10 kΩ; V_in=0.5 V -> V_out=-5 V"]),
    F("noninverting_amplifier", "Non-inverting amplifier", "V_out = (1 + R_f/R_in)*V_in", "V_out:output_voltage R_f:feedback_resistance V_in:input_voltage R_in:input_resistance", "electronics.analogue.amplifiers", "model",
      assume=["ideal op-amp", "output within the supply rails"], cues=[r"non-?\s?inverting"], examples=["R_f=100 kΩ; R_in=10 kΩ; V_in=0.5 V -> V_out=5.5 V"]),
    F("rc_cutoff", "RC filter cut-off frequency", "f = 1/(2*pi*R*C)", "f:frequency R:resistance C:capacitance", "electronics.analogue.filters",
      examples=["R=1 kΩ; C=1 µF -> f=159.15 Hz"]),
    # --- astrophysics
    F("stellar_luminosity", "Luminosity of a star", "L = 4*pi*R**2*sigma_SB*T**4", "L:luminosity R:stellar_radius T:surface_temperature", "astro.stars.stellar_properties", "model",
      assume=["the star radiates as a black body"], examples=["R=6.96e8 m; T=5772 K -> L=3.831e26 W"], cues=[r"star|sun|luminosity"]),
    F("stellar_wien", "Peak wavelength of a star", "lam_max*T = b_W", "lam_max:peak_wavelength T:surface_temperature", "astro.stars.stellar_properties", "model",
      assume=["black-body spectrum"], examples=["T=5772 K -> lam_max=502.04 nm"], cues=[r"star|sun|peak"]),
    F("inverse_square_flux", "Flux from a star", "F = L/(4*pi*d**2)", "F:flux L:luminosity d:galaxy_distance", "astro.stars.distances", "model",
      assume=["no absorption between source and observer"], examples=["L=3.828e26 W; d=1.496e11 m -> F=1361.1 W/m^2"], cues=[r"star|sun|flux|brightness|luminosity"]),
    F("hubble", "Hubble's law", "v = H_0*d", "v:recession_speed H_0:hubble_constant d:galaxy_distance", "astro.cosmology.expansion", "empirical",
      valid=["galaxies far enough away that their own motion is negligible"], examples=["H_0=70 km/s/Mpc; d=100 Mpc -> v=7000 km/s"]),
    F("redshift", "Redshift", "z = (lam_obs - lam_emit)/lam_emit", "z:redshift lam_obs:observed_wavelength lam_emit:emitted_wavelength", "astro.cosmology.expansion", "definition",
      examples=["lam_obs=700 nm; lam_emit=656.3 nm -> z=0.066585"]),
    F("redshift_speed", "Recession speed from a small redshift", "v = z*c", "v:recession_speed z:redshift", "astro.cosmology.expansion", "approximation",
      valid=["z much less than 1"], examples=["z=0.01 -> v=2.9979e6 m/s"]),
    # --- experimental physics
    F("percentage_uncertainty", "Percentage uncertainty", "p_u = dx/x", "p_u:percentage_uncertainty dx:absolute_uncertainty x:measured_value", "experimental.measurement.uncertainty", "definition",
      examples=["dx=0.5; x=20 -> p_u=2.5 %"]),
    # --- mathematical tools
    F("vector_magnitude", "Magnitude of a vector", "R = sqrt(F_x**2 + F_y**2)", "R:resultant F_x:component_x F_y:component_y", "tools.vectors.vector_basics",
      examples=["F_x=3; F_y=4 -> R=5"], also=["tools.vectors.vector_algebra"]),
    F("vector_direction", "Direction of a vector", "tan(theta) = F_y/F_x", "theta:angle F_x:component_x F_y:component_y", "tools.vectors.vector_basics",
      valid=["θ measured from the +x axis, first quadrant"], examples=["F_x=3; F_y=4 -> theta=53.13 deg"]),
    F("vector_component_x", "Horizontal component", "F_x = R*cos(theta)", "F_x:component_x R:resultant theta:angle", "tools.vectors.vector_basics",
      examples=["R=10; theta=30 deg -> F_x=8.6603"]),
    F("vector_component_y", "Vertical component", "F_y = R*sin(theta)", "F_y:component_y R:resultant theta:angle", "tools.vectors.vector_basics",
      examples=["R=10; theta=30 deg -> F_y=5"]),
]
