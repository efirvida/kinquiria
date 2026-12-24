/** The probabilities of the usual tests, from their statistic and degrees of freedom. */

/** ln Γ(x), by Lanczos. */
function lnGamma(x: number): number {
  const c = [
    76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  const sum = c.reduce((total, one, i) => total + one / (x + i + 1), 1.000000000190015);
  return -t + Math.log((2.5066282746310007 * sum) / x);
}

const TINY = 1e-300;
const guard = (x: number) => (Math.abs(x) < TINY ? TINY : x);

/** The regularized incomplete beta function, by its continued fraction. */
function beta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
  const front = Math.exp(
    lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  let c = 1;
  let d = 1 / guard(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m < 500; m++) {
    for (const n of [
      (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)),
      (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1)),
    ]) {
      d = 1 / guard(1 + n * d);
      c = guard(1 + n / c);
      h *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-12) break;
  }
  return (front * h) / a;
}

/** The upper regularized incomplete gamma function. */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 1000 && Math.abs(term) > Math.abs(sum) * 1e-14; n++) {
      term *= x / (a + n);
      sum += term;
    }
    return 1 - sum * front;
  }
  let b = x + 1 - a;
  let c = 1 / TINY;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = 1 / guard(an * d + b);
    c = guard(b + an / c);
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-12) break;
  }
  return front * h;
}

export type TestName = "t" | "F" | "χ²" | "r" | "z";
/** The p-value of a test; two-sided for t, r and z. */
export function pValue(test: TestName, value: number, df: readonly number[]): number {
  const [one = 1, two = 1] = df;
  switch (test) {
    case "t":
      return beta(one / (one + value * value), one / 2, 0.5);
    case "r":
      return beta(Math.max(0, 1 - value * value), one / 2, 0.5);
    case "F":
      return beta(two / (two + one * value), two / 2, one / 2);
    case "χ²":
      return gammaQ(one / 2, value / 2);
    case "z":
      return gammaQ(0.5, (value * value) / 2);
  }
}
