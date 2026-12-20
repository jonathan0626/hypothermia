# How the temperature curve works

The simulation tracks one uniformly heated cylinder inside a dry insulating shell.
Change one setting at a time to see how it affects heat flow.

> [!WARNING]
> The curve cannot predict a person's core temperature, diagnose hypothermia,
> establish a safe exposure time or rate a sleeping bag. For suspected
> hypothermia, seek emergency medical care. See the
> [CDC guidance](https://www.cdc.gov/winter-weather/prevention/index.html).

## Inputs

[`simulate(data)`](../thermal/model.py) accepts a JSON object with finite numbers.
Omitted fields use the defaults below. The bounds are inclusive limits for this
demonstration. Unknown keys, strings, booleans and nulls are rejected.

| Field | Quantity | Unit | Default | Range |
| --- | --- | --- | ---: | ---: |
| `M` | Height | m | 1.7 | 1–2.5 |
| `Wkg` | Mass | kg | 65 | 30–250 |
| `Wshould` | Shoulder width | m | 0.4 | 0.2–0.8 |
| `Tbag` | Insulation thickness | m | 0.05 | 0.001–0.5 |
| `kbag` | Thermal conductivity | W/(m·K) | 0.06 | 0.01–0.5 |
| `epsi` | Outer emissivity | dimensionless | 0.9 | 0.7–1 |
| `T0` | Initial temperature | °C | 37 | 30–42 |
| `Tenv_C` | Air temperature | °C | 10 | −60–50 |
| `Vwind` | Wind speed | m/s | 0 | 0–60 |

## Energy balance

The cylinder has length `L = M`, inner radius `r = Wshould / 2` and outer radius
`b = r + Tbag`. Heat crosses the insulation before it leaves the outer surface
by convection and radiation. Both resistances are in K/W.
See [MIT's derivation for a cylindrical layer](https://web.mit.edu/course/16/16.unified/www/FALL/thermodynamics/notes/node123.html).

```math
R = \frac{\ln(b/r)}{2\pi L k_{bag}} + \frac{1}{2\pi b L (h_c + h_r)}
```

- **Convection** uses `h_c = 5.7 + 3.8 × Vwind` as an illustrative outdoor
  approximation. The [McAdams correlation](https://energyplus.net/assets/nrel_custom/pdfs/pdfs_v25.1.0/EngineeringReference.pdf#page=107)
  has no calibration here for sleeping bags.
- **Radiation** uses [a linear approximation](https://web.mit.edu/lienhard/www/papers/conf/Lienhard-Internal-fractional-function-lecture-pdfa2b.pdf#page=37)
  `h_r = 4 ε σ T_mean³`. For simplicity, the mean of the initial and air
  temperatures in kelvin stays fixed. Both coefficients are in W/(m²·K).
- **Heat storage and generation** retain the original specific heat and
  source flux. Heat capacity now uses the supplied mass directly,
  `C = 3500 × Wkg` J/K. A constant source supplies
  `P = 58.2 × A` W, where the [Du Bois area](https://www.ncbi.nlm.nih.gov/books/NBK559005/)
  is `A = 0.007184 × (100 × M)^0.725 × Wkg^0.425` m².
  This area scales only the heat source.

With time in seconds, the cylinder obeys `C dT/dt = P − (T − Tair)/R`.
The exact solution approaches the equilibrium temperature without overshooting it.

```math
T(t) = T_{\infty} + (T_0 - T_{\infty}) e^{-t/(RC)}, \qquad
T_{\infty} = T_{air} + P R
```

The model keeps weather and heat production constant. It omits thermoregulation,
respiration, moisture, ground contact, compressed insulation and losses through
the ends. Some settings therefore produce temperatures far outside human ranges.

## Reading a result

The 13 samples in `temps` correspond to `times` from hour 0 through hour 12.
`t_loss` is the first time in hours at or below `reference_c` (35 °C).
It is zero if the run starts there or lower and null if the curve never reaches
the line during the run. The solver inverts the exponential before display
rounding. The legacy `flag8` is true when there is no crossing through hour 8.
It conveys no safety assessment.

For example, `simulate({"Tenv_C": -8, "Vwind": 3})` yields 37.00 °C at hour 0,
35.77 °C at hour 4 and 33.87 °C at hour 12. The curve meets the reference
at about 6 h 55 min. The [regression tests](../tests/test_model.py) check the
hourly values and crossing against the energy balance.
