"""One heated, insulated cylinder in steady weather. See docs/model.md.

This educational heat balance cannot estimate an individual's core temperature
or determine safe exposure times.
"""

import math
from dataclasses import dataclass

HOURS = 12
REFERENCE_C = 35.0
SPECIFIC_HEAT = 3500.0  # J/(kg·K)
SOURCE_FLUX = 58.2  # W/m²
STEFAN_BOLTZMANN = 5.670374419e-8  # W/(m²·K⁴)


@dataclass(frozen=True)
class InputSpec:
    minimum: float
    maximum: float
    default: float


# Inclusive numerical limits for this demonstration. All lengths are metres.
INPUTS = {
    "M": InputSpec(1, 2.5, 1.7),
    "Wkg": InputSpec(30, 250, 65),
    "Wshould": InputSpec(0.2, 0.8, 0.4),
    "Tbag": InputSpec(0.001, 0.5, 0.05),
    "kbag": InputSpec(0.01, 0.5, 0.06),
    "epsi": InputSpec(0.7, 1, 0.9),
    "T0": InputSpec(30, 42, 37),
    "Tenv_C": InputSpec(-60, 50, 10),
    "Vwind": InputSpec(0, 60, 0),
}


class ValidationError(ValueError):
    def __init__(self, field: str, message: str):
        self.field = field
        super().__init__(message)


def _validate(data: dict) -> dict[str, float]:
    if not isinstance(data, dict):
        raise ValidationError("body", "Expected a JSON object.")
    for key in data:
        if key not in INPUTS:
            raise ValidationError(key, "Unknown input field.")

    values = {}
    for field, spec in INPUTS.items():
        value = data.get(field, spec.default)
        # Bound before casting to reject NaN, infinities and oversized integers.
        # JSON booleans are a subclass of int in Python.
        if type(value) not in (int, float) or not spec.minimum <= value <= spec.maximum:
            raise ValidationError(
                field, f"Expected a number between {spec.minimum} and {spec.maximum}."
            )
        values[field] = float(value)
    return values


def _resistance(values: dict[str, float]) -> float:
    """Return total radial resistance in K/W, including the outer surface."""
    length = values["M"]
    inner = values["Wshould"] / 2
    outer = inner + values["Tbag"]
    bag = math.log(outer / inner) / (2 * math.pi * length * values["kbag"])

    # Freeze both surface coefficients for the entire run. Only radiation
    # needs absolute temperature. The two modes act on the same outer area.
    mean_k = 273.15 + (values["T0"] + values["Tenv_C"]) / 2
    radiation = 4 * values["epsi"] * STEFAN_BOLTZMANN * mean_k**3
    convection = 5.7 + 3.8 * values["Vwind"]
    area = 2 * math.pi * outer * length
    surface = 1 / (area * (convection + radiation))
    return bag + surface


def _crossing(initial: float, equilibrium: float, tau_hours: float) -> float | None:
    """First time at or below the reference, solved between hourly samples."""
    if initial <= REFERENCE_C:
        return 0.0
    if equilibrium >= REFERENCE_C:
        return None

    elapsed = tau_hours * math.log1p((initial - REFERENCE_C) / (REFERENCE_C - equilibrium))
    return elapsed if elapsed <= HOURS else None


def simulate(data: dict) -> dict:
    """Solve C dT/dt = P − (T − T_air)/R and sample in °C from 0 to 12 h."""
    values = _validate(data)
    initial = values["T0"]
    mass = values["Wkg"]
    capacity = mass * SPECIFIC_HEAT
    # Du Bois area (height in cm) scales the source only.
    source_area = 0.007184 * (100 * values["M"]) ** 0.725 * mass**0.425
    power = SOURCE_FLUX * source_area
    resistance = _resistance(values)
    equilibrium = values["Tenv_C"] + power * resistance
    tau_hours = capacity * resistance / 3600

    times = list(range(HOURS + 1))
    temps = [
        initial + (initial - equilibrium) * math.expm1(-hour / tau_hours)
        for hour in times
    ]
    crossing = _crossing(initial, equilibrium, tau_hours)
    return {
        "times": times,
        "temps": temps,
        "reference_c": REFERENCE_C,
        "t_loss": crossing,
        "flag8": crossing is None or crossing > 8,  # Legacy API field only.
    }
