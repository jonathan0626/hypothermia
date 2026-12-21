"""Compare the exact browser module and configuration shipped in dist/."""

import json
import math
from pathlib import Path
import random
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from thermal.model import INPUTS, simulate


def main():
    page = (ROOT / "dist/index.html").read_text(encoding="utf-8")
    assert 'id="locate"' not in page and 'data-weather="off"' in page
    assert "connect-src 'none'" in page and 'src="/' not in page and 'href="/' not in page
    params = json.loads(re.search(r'id="thermal-model">(.+?)</script>', page)[1])
    cases = [{}, {"Tenv_C": -8, "Vwind": 3}, {"Tbag": 0.08, "Tenv_C": -8, "Vwind": 3},
             {"T0": 35}, {"T0": 34.5}, {"Tenv_C": 45}]
    for bound in ("minimum", "maximum"):
        cases.append({name: getattr(spec, bound) for name, spec in INPUTS.items()})
    rng = random.Random(182)
    for _ in range(128):
        cases.append({name: rng.uniform(spec.minimum, spec.maximum) for name, spec in INPUTS.items()})
    invalid = [None, [], {"unknown": 1}, {"Tbag": "0.05"}, {"Vwind": True}, {"M": 170}, {"T0": None}]
    code = """
        import { readFileSync } from "node:fs";
        import assert from "node:assert/strict";
        import { simulate } from "./dist/static/js/model.js";
        const { config, valid, invalid } = JSON.parse(readFileSync(0,"utf8"));
        for (const bad of invalid) assert.throws(() => simulate(bad,config));
        console.log(JSON.stringify(valid.map(data => simulate(data, config))));
    """
    results = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", code], cwd=ROOT,
        input=json.dumps(dict(config=params, valid=cases, invalid=invalid)), text=True,
    ))
    for case, actual in zip(cases, results, strict=True):
        expected = simulate(case)
        for field in ["times", "reference_c", "flag8"]:
            assert actual[field] == expected[field], (case, field)
        for a, b in zip(actual["temps"], expected["temps"], strict=True):
            assert math.isclose(a, b, rel_tol=1e-12, abs_tol=1e-10), (case, a, b)
        a, b = actual["t_loss"], expected["t_loss"]
        if b is None:
            assert a is None, case
        else:
            assert math.isclose(a, b, rel_tol=1e-12, abs_tol=1e-10), (case, a, b)
    print(f"Static solver matched Python for {len(cases)} scenarios and rejected {len(invalid)} invalid inputs.")


if __name__ == "__main__":
    main()
