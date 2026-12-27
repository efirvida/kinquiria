import assert from "node:assert/strict";
import { test } from "node:test";
import { besideOf, texUnit, unitOf } from "./table-beside.js";

const table = (csv: string) => csv.split("\n").map((row) => row.split(","));

test("a unit is what stands between brackets at the end of a name, when it is one", () => {
  for (const [column, unit] of [
    ["Stress (MPa)", "MPa"],
    ["Rate [m s^-1]", "m s^-1"],
    ["Flux (kg m⁻² s⁻¹)", "kg m⁻² s⁻¹"],
    ["Water (%)", "%"],
    ["T (°C)", "°C"],
    ["Life (cycles)", "cycles"],
  ])
    assert.equal(unitOf(column as string), unit);
  for (const column of ["Slope (adjusted)", "Coverage (95% CI)", "Sex (M)", "b", "Change (log10)"])
    assert.equal(unitOf(column), undefined, column);
});

test("the error, the interval and the cases beside a number are of that number", () => {
  const strength = table(
    "batch,Strength (MPa),SE,b,b_se,n\nB1,40.12,0.91,-0.08,0.004,16\nB2,41.7,0.9,-0.09,0.005,18",
  );
  assert.deepEqual(besideOf(strength, 0, 1, 1), {
    unit: "MPa",
    spread: "se",
    uncertainty: "0.9",
    n: "16",
  });
  assert.deepEqual(besideOf(strength, 0, 3), { spread: "se", uncertainty: "0.004", n: "16" });
  // Rounded to nothing it would say the number is exact.
  assert.equal(besideOf(strength, 0, 3, 2).uncertainty, "0.004");
  assert.deepEqual(besideOf(strength, 0, 2), {}, "the error has no error");
});

test("the table of a fit says its standard error and the level of its interval", () => {
  const fit = table(
    ",coef,std err,t,P>|t|,[0.025,0.975]\nmass,0.7132,0.015,47.5,0.000,0.6815,0.7403",
  );
  assert.deepEqual(besideOf(fit, 0, 1, 2), {
    spread: "se",
    uncertainty: "0.02",
    low: "0.68",
    high: "0.74",
    level: "95",
  });
  assert.deepEqual(besideOf(fit, 0, 3), {}, "a statistic is not an estimate");
  assert.equal(besideOf(table("x,est,2.5 %,97.5 %\na,1,0.5,1.5"), 0, 1).level, "95");
  assert.equal(besideOf(table("x,est,90% CI lower,90% CI upper\na,1,0.5,1.5"), 0, 1).level, "90");
  assert.equal(besideOf(table("x,est,ci95_low,ci95_high\na,1,0.5,1.5"), 0, 1).level, "95");
});

test("nothing is made up: no level, no interval that leaves the number out, no error of two that could be", () => {
  assert.deepEqual(besideOf(table("term,estimate,low,high\nslope,0.71,0.68,0.74"), 0, 1), {
    low: "0.68",
    high: "0.74",
  });
  assert.deepEqual(besideOf(table("term,ratio,low,high\nslope,2.03,0.68,0.74"), 0, 1), {});
  assert.deepEqual(besideOf(table("batch,b,A,n,n\nB1,1,2,3,4"), 0, 1), {});
  assert.deepEqual(besideOf(table("a,b\n1,2"), 5, 1), {});
  assert.deepEqual(besideOf(table("Stress (MPa),±,Cycles,±\n41.2,0.3,100,2.1 %"), 0, 2), {
    spread: "±",
    uncertainty: "2.1 %",
  });
});

test("a unit is written as TeX writes it", () => {
  assert.equal(texUnit("MPa"), "MPa");
  assert.equal(texUnit("%"), "\\%");
  assert.equal(texUnit("m s^-1"), "m~s$^{-1}$");
  assert.equal(texUnit("kg m⁻²"), "kg~m$^{-2}$");
  assert.equal(texUnit("°C"), "$^{\\circ}$C");
  assert.equal(texUnit("\\input{x}"), "inputx");
});
