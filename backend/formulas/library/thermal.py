"""Thermodynamics, kinetic theory and statistical mechanics."""

from ._dsl import F

IDEAL = "ideal gas"

FORMULAS = [
    F("specific_heat", "Specific heat capacity", "Q = m*c*dT", "Q:heat m:mass c:specific_heat dT:temperature_change", "thermo.temperature_heat.specific_heat",
      assume=["no change of state", "c constant over the range"], examples=["m=2 kg; c=4200 J/(kg K); dT=10 K -> Q=84000 J", "Q=84 kJ; m=2 kg; c=4200 J/(kg K) -> dT=10 K"]),
    F("latent_heat", "Latent heat", "Q = m*L", "Q:heat m:mass L:latent_heat", "thermo.temperature_heat.latent_heat",
      assume=["at the melting or boiling point"], examples=["m=0.5 kg; L=3.34e5 J/kg -> Q=1.67e5 J"]),
    F("linear_expansion", "Linear thermal expansion", "dL = alpha*L_0*dT", "dL:length_change alpha:expansion_coefficient L_0:original_length dT:temperature_change", "thermo.temperature_heat.thermal_expansion", "approximation",
      valid=["small temperature changes"], examples=["alpha=1.2e-5 1/K; L_0=10 m; dT=50 K -> dL=0.006 m"]),
    F("conduction", "Rate of heat conduction", "P = k*A*dT/d", "P:heat_flow_rate k:thermal_conductivity A:area dT:temperature_change d:thickness", "thermo.heat_transfer.conduction", "law",
      assume=["steady state", "flat slab"], examples=["k=0.8 W/(m K); A=2 m^2; dT=20 K; d=0.1 m -> P=320 W"]),
    F("stefan_boltzmann", "Stefan–Boltzmann law", "P = eps*sigma_SB*A*T**4", "P:radiated_power eps:emissivity A:area T:temperature", "thermo.heat_transfer.radiation",
      examples=["eps=1; A=1 m^2; T=1000 K -> P=56704 W"]),
    F("first_law", "First law of thermodynamics", "dU = Q - W", "dU:internal_energy_change Q:heat W:work_done_by_gas", "thermo.laws.first_law",
      assume=["Q is heat added to the gas; W is work done by the gas"], examples=["Q=500 J; W=200 J -> dU=300 J"]),
    F("isobaric_work", "Work done by a gas at constant pressure", "W = p*(V_2 - V_1)", "W:work_done_by_gas p:pressure V_1:volume_1 V_2:volume_2", "thermo.laws.processes",
      assume=["constant pressure"], examples=["p=1e5 Pa; V_1=1 L; V_2=3 L -> W=200 J"]),
    F("isothermal_work", "Work done by an ideal gas at constant temperature", "W = n*R_gas*T*log(V_2/V_1)", "W:work_done_by_gas n:amount T:temperature V_1:volume_1 V_2:volume_2", "thermo.laws.processes", "model",
      assume=[IDEAL, "reversible, constant temperature"], examples=["n=1 mol; T=300 K; V_1=1 L; V_2=2 L -> W=1729 J"]),
    F("carnot_efficiency", "Carnot efficiency", "eta = 1 - T_C/T_H", "eta:efficiency_carnot T_C:cold_temperature T_H:hot_temperature", "thermo.laws.heat_engines",
      valid=["the maximum for any engine between these temperatures"], requires=["T_C < T_H"], examples=["T_H=600 K; T_C=300 K -> eta=0.5", "T_H=327 °C; T_C=27 °C -> eta=0.49988"]),
    F("entropy_isothermal", "Entropy change at constant temperature", "dS = Q/T", "dS:entropy_change Q:heat T:temperature", "thermo.laws.second_law",
      assume=["reversible heat transfer at constant temperature"], examples=["Q=1000 J; T=250 K -> dS=4 J/K"]),
    # --- kinetic theory
    F("boyle", "Boyle's law", "p_1*V_1 = p_2*V_2", "p_1:pressure_gas_1 V_1:volume_1 p_2:pressure_gas_2 V_2:volume_2", "kinetic_theory.gas_laws.boyle_charles",
      assume=[IDEAL, "constant temperature", "fixed amount of gas"],
      examples=["p_1=1e5 Pa; V_1=2 L; V_2=1 L -> p_2=2e5 Pa"]),
    F("charles", "Charles's law", "V_1/T_1 = V_2/T_2", "V_1:volume_1 T_1:temperature_1 V_2:volume_2 T_2:temperature_2", "kinetic_theory.gas_laws.boyle_charles",
      assume=[IDEAL, "constant pressure", "fixed amount of gas"],
      examples=["V_1=1 L; T_1=300 K; T_2=600 K -> V_2=2 L"]),
    F("pressure_law", "Pressure law (Gay-Lussac)", "p_1/T_1 = p_2/T_2", "p_1:pressure_gas_1 T_1:temperature_1 p_2:pressure_gas_2 T_2:temperature_2", "kinetic_theory.gas_laws.boyle_charles",
      assume=[IDEAL, "constant volume", "fixed amount of gas"],
      examples=["p_1=1e5 Pa; T_1=300 K; T_2=450 K -> p_2=1.5e5 Pa"]),
    F("ideal_gas", "Ideal gas equation", "p*V = n*R_gas*T", "p:pressure V:volume n:amount T:temperature", "kinetic_theory.gas_laws.ideal_gas", "model",
      assume=[IDEAL], examples=["n=1 mol; T=273.15 K; p=101325 Pa -> V=0.022414 m^3", "p=1 atm; V=22.414 L; T=0 °C -> n=1 mol"]),
    F("ideal_gas_molecules", "Ideal gas equation (molecules)", "p*V = N*k_B*T", "p:pressure V:volume N:number_of_particles T:temperature", "kinetic_theory.gas_laws.ideal_gas", "model",
      assume=[IDEAL], examples=["p=1e5 Pa; V=1 L; T=300 K -> N=2.4143e22"]),
    F("moles", "Amount of substance", "n = m/M", "n:amount m:mass M:molar_mass", "kinetic_theory.gas_laws.ideal_gas", "definition",
      examples=["m=32 g; M=32 g/mol -> n=1 mol"]),
    F("mean_ke", "Mean kinetic energy of a molecule", "E = 3*k_B*T/2", "E:mean_kinetic_energy T:temperature", "kinetic_theory.molecular.kinetic_model", "model",
      assume=["monatomic ideal gas (translational energy)"], examples=["T=300 K -> E=6.2129e-21 J"]),
    F("rms_speed", "rms speed of gas molecules", "v_rms = sqrt(3*R_gas*T/M)", "v_rms:rms_speed T:temperature M:molar_mass", "kinetic_theory.molecular.molecular_speeds", "model",
      assume=[IDEAL], examples=["T=300 K; M=0.028 kg/mol -> v_rms=516.96 m/s"]),
    # --- statistical mechanics
    F("boltzmann_ratio", "Boltzmann population ratio", "r_N = exp(-dE/(k_B*T))", "r_N:population_ratio dE:energy_gap T:temperature", "stat_mech.ensembles.boltzmann_distribution", "law",
      assume=["thermal equilibrium", "non-degenerate levels"], examples=["dE=1.380649e-21 J; T=100 K -> r_N=0.36788"]),
    F("boltzmann_entropy", "Boltzmann entropy", "S = k_B*log(Omega)", "S:entropy Omega:multiplicity", "stat_mech.ensembles.microstates", "law",
      examples=["Omega=1e20 -> S=6.3581e-22 J/K"]),
]
