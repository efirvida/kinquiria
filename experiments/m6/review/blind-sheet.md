# M6 blind review — Dağ & Sørensen (2019)

Key (the agent's own labels) is held back and fixed by hash: `sha256:8c418cb1eab1c67258613dd724a1343a5eaee62f990f0cb16af624f98b095005`. Do not open `experiments/m6/work/review-key.json` until you have answered.

**Question for each item:** reading the passage on the stated page of the paper, and judging **under the claim's stated scope**, does it
- `supports` the claim,
- `refutes` the claim (contradicts it under that scope),
- `mentions` it (related, but neither supports nor refutes), or
- `cannot_tell`?

If `mentions`, also say whether the passage is a **limit** on how far the claim should be trusted (`limit: true`) or neutral context (`limit: false`).
Also say whether the claim wording is faithful to the paper (`claim_faithful: true/false`).
Copy `review/responses.template.json` to `review/responses.json` and fill it. The paper is `_tmp_/papers/Wind Energy - 2019 - Dağ - A new tip correction for actuator line computations.pdf`; the page is the PDF page, and the passage is only a pointer.

## R1

- **Claim:** The new tip correction greatly improves normal and tangential loads, including on very coarse blade resolutions.
- **Scope:** validated against lifting-line and BEM, per the paper
- **Where:** page=11
- **Passage:** "Although experimental data are available for the Phase VI rotor, it was decided not to use them in the present"

## R2

- **Claim:** Fixing the projection width to twice the grid resolution is a good trade-off between accuracy and flow oscillations (Troldborg, as cited).
- **Scope:** attribution to Troldborg, not an independent result
- **Where:** page=1
- **Passage:** "is a good trade-off between having high accuracy and avoiding oscillations in the flow field"

## R3

- **Claim:** The new tip correction greatly improves normal and tangential loads, including on very coarse blade resolutions.
- **Scope:** validated against lifting-line and BEM, per the paper
- **Where:** page=1
- **Passage:** "greatly improves the results for both normal and tangential loads and that it is possible to obtain accurate results even when using a very coarse blade resolution"

## R4

- **Claim:** The Prandtl tip correction is a physically justified remedy for ALM tip loading.
- **Scope:** physical justification, not empirical usefulness
- **Where:** page=4
- **Passage:** "this merely corresponds to a curve fit, as it physically does not represent the aerodynamics of a finite rotor"
