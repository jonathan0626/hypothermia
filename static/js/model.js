// Browser equivalent of thermal/model.py for the static manual simulator.
// Constants, limits and defaults come from the Python model at build time.
export function simulate(input, model) {
  if (!input || Array.isArray(input) || typeof input !== "object" ||
      Object.keys(input).some(name => !Object.hasOwn(model.fields, name))) {
    throw new TypeError("Invalid simulation input");
  }
  const values = {};
  for (const [name, spec] of Object.entries(model.fields)) {
    const value = Object.hasOwn(input, name) ? input[name] : spec.default;
    if (!Number.isFinite(value) || value < spec.minimum || value > spec.maximum) {
      throw new RangeError(name);
    }
    values[name] = value;
  }

  const { M: length, Wkg: mass, Wshould, Tbag, kbag, epsi, T0, Tenv_C, Vwind } = values;
  const inner = Wshould / 2;
  const outer = inner + Tbag;
  const insulation = Math.log(outer / inner) / (2 * Math.PI * length * kbag);
  const meanK = 273.15 + (T0 + Tenv_C) / 2;
  const radiation = 4 * epsi * model.sigma * meanK ** 3;
  const convection = 5.7 + 3.8 * Vwind;
  const area = 2 * Math.PI * outer * length;
  const resistance = insulation + 1 / (area * (convection + radiation));
  const power = model.flux * (0.007184 * (100 * length) ** 0.725 * mass ** 0.425);
  const equilibrium = Tenv_C + power * resistance;
  const tau = mass * model.heat * resistance / 3600;
  const times = Array.from({length: model.hours + 1}, (_, hour) => hour);
  const temps = times.map(hour => T0 + (T0 - equilibrium) * Math.expm1(-hour / tau));

  let crossing = null;
  if (T0 <= model.reference) crossing = 0;
  else if (equilibrium < model.reference) {
    const elapsed = tau * Math.log1p((T0 - model.reference) / (model.reference - equilibrium));
    if (elapsed <= model.hours) crossing = elapsed;
  }
  return {
    times, temps, reference_c: model.reference,
    t_loss: crossing, flag8: crossing === null || crossing > 8,
  };
}
