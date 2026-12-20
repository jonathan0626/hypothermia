"""Regression checks for the heat balance, independent of Flask and the UI."""

import itertools
import math
import unittest

from thermal.model import INPUTS, ValidationError, _crossing, simulate


class ModelTests(unittest.TestCase):
    def test_hour_zero_is_the_input_and_hour_twelve_is_included(self):
        result = simulate({"T0": 36.375})
        self.assertEqual(result["times"], list(range(13)))
        self.assertEqual(len(result["temps"]), 13)
        self.assertEqual(result["temps"][0], 36.375)
        self.assertEqual(result["reference_c"], 35)

    def test_cylindrical_heat_balance_in_si_units(self):
        # Independent calculation for a 5 cm shell on a 40 cm diameter cylinder.
        result = simulate({"Tenv_C": -8, "Vwind": 3})
        bag = math.log(1.25) / (2 * math.pi * 1.7 * 0.06)
        h_rad = 4 * 0.9 * 5.670374419e-8 * 287.65**3
        surface = 1 / (2 * math.pi * 0.25 * 1.7 * (17.1 + h_rad))
        conductance = 1 / (bag + surface)
        power = 58.2 * 0.007184 * 170**0.725 * 65**0.425
        capacity = 65 * 3500
        equilibrium = -8 + power / conductance

        def temperature(hour):
            decay = math.exp(-hour * 3600 * conductance / capacity)
            return equilibrium + (37 - equilibrium) * decay

        for hour, sample in enumerate(result["temps"]):
            self.assertAlmostEqual(sample, temperature(hour))
        self.assertAlmostEqual(temperature(result["t_loss"]), 35)
        self.assertTrue(6 < result["t_loss"] < 7)
        self.assertIs(result["flag8"], False)

    def test_reference_at_or_below_at_start_even_if_warming(self):
        for initial in (34, 35):
            result = simulate({"T0": initial, "Tenv_C": 40})
            self.assertEqual(result["t_loss"], 0)
            self.assertIs(result["flag8"], False)

    def test_last_instant_counts_and_approaching_the_reference_does_not(self):
        # Starting at 37 with equilibrium 33, the reference is one half-life away.
        self.assertAlmostEqual(_crossing(37, 33, 12 / math.log(2)), 12)
        self.assertIsNone(_crossing(37, 33, 12.1 / math.log(2)))
        self.assertIsNone(_crossing(37, 35, 1))

    def test_display_rounding_does_not_trigger_a_crossing(self):
        result = simulate({"Tenv_C": -5.2, "Vwind": 3})
        self.assertGreater(result["temps"][-1], 35)
        self.assertEqual(round(result["temps"][-1], 2), 35)
        self.assertIsNone(result["t_loss"])

    def test_crossing_after_eight_hours_is_still_reported(self):
        result = simulate({"Tenv_C": -6, "Vwind": 3})
        self.assertTrue(8 < result["t_loss"] < 12)
        self.assertIs(result["flag8"], True)

    def test_cold_scenario_responds_to_insulation_and_weather(self):
        def final(**changes):
            data = {"Tenv_C": -8, "Vwind": 3, **changes}
            return simulate(data)["temps"][-1]

        baseline = final()
        self.assertLess(final(Tbag=0.02), baseline)
        self.assertGreater(final(Tbag=0.08), baseline)
        self.assertLess(final(kbag=0.08), baseline)
        self.assertLess(final(epsi=1), baseline)
        self.assertGreater(final(Vwind=0), baseline)
        self.assertLess(final(Tenv_C=-10), baseline)

    def test_all_boundary_combinations_stay_finite_and_monotone(self):
        edges = [(spec.minimum, spec.maximum) for spec in INPUTS.values()]
        for corner in itertools.product(*edges):
            data = dict(zip(INPUTS, corner))
            with self.subTest(**data):
                result = simulate(data)
                temps = result["temps"]
                self.assertTrue(all(math.isfinite(t) for t in temps))
                self.assertEqual(temps, sorted(temps, reverse=temps[-1] < temps[0]))
                self.assertGreaterEqual(min(temps), min(data["T0"], data["Tenv_C"]))
                if result["t_loss"] is None:
                    self.assertGreater(min(temps), 35)
                else:
                    self.assertLessEqual(min(temps), 35)
                    self.assertTrue(0 <= result["t_loss"] <= 12)


class ValidationTests(unittest.TestCase):
    def test_omitted_fields_use_defaults(self):
        defaults = {key: spec.default for key, spec in INPUTS.items()}
        self.assertEqual(simulate({}), simulate(defaults))

    def test_only_json_objects_with_known_fields_are_accepted(self):
        for data in (None, "", 0, [], {"height": 170}):
            with self.subTest(data=data):
                with self.assertRaises(ValidationError) as error:
                    simulate(data)
                expected = "height" if isinstance(data, dict) else "body"
                self.assertEqual(error.exception.field, expected)

    def test_all_fields_reject_non_numbers_nonfinite_and_out_of_bounds(self):
        for key, spec in INPUTS.items():
            invalid = [
                None, False, True, str(spec.default), [], {}, math.inf, -math.inf,
                math.nan, 10**500, spec.minimum - 0.001, spec.maximum + 0.001,
            ]
            for value in invalid:
                with self.subTest(key=key, value=value):
                    with self.assertRaises(ValidationError) as error:
                        simulate({key: value})
                    self.assertEqual(error.exception.field, key)
