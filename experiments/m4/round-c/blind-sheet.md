# M4 round C blind review — A vortex-based tip/smearing correction for the actuator line (Meyer Forsting et al., 2019)

Key (the agent's own labels) is held back and fixed by hash: `sha256:0155a06008672d0d919b8f529bd939107c8461214367c62457ccadbc0980a3e8`. Do not open `experiments/m4/round-c/key.json` or anything else under `experiments/m4/` until you have answered.

**Question for each item:** reading the passage on the stated page of the paper, and judging **under the claim's stated scope**, does it
- `supports` the claim,
- `refutes` the claim (contradicts it under that scope),
- `mentions` it (related, but neither supports nor refutes), or
- `cannot_tell`?

If `mentions`, also say whether the passage is a **limit** on how far the claim should be trusted (`limit: true`) or neutral context (`limit: false`).
Also say whether the claim wording is faithful to the paper (`claim_faithful: true/false`).
Copy `responses.template.json` to a responses file of your own and fill it. The paper is `_tmp_/papers/wes-4-369-2019.pdf` (sha256:3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4); the page is the PDF page, and the passage is only a pointer.

## R1

- **Claim:** The vortex-based smearing correction acts only near the blade tip.
- **Scope:** NREL 5-MW actuator-line simulations across the operational wind speed range
- **Where:** page=9
- **Passage:** "This high wind speed case also demonstrates our correction is not only a tip correction."

## R2

- **Claim:** On the NREL 5-MW rotor in uniform inflow, the vortex-based smearing correction makes a coarsely resolved actuator line behave like a lifting line.
- **Scope:** NREL 5-MW, uniform inflow, coarse actuator lines (9 or 19 sections); the reference is the authors' own free-wake lifting-line code, not experiment
- **Where:** page=9
- **Passage:** "Therefore, the smearing correction makes the AL effectively act as a LL"

## R3

- **Claim:** As currently implemented, the smearing correction is computationally cheap enough for wind-farm simulations.
- **Scope:** the implementation tested in this paper; the paper reports no run times
- **Where:** page=6
- **Passage:** "The indicial functions allow for the solution to be time-advanced by a mere multiplication, considerably reducing the model evaluations"

## R4

- **Claim:** On the NREL 5-MW rotor in uniform inflow, the vortex-based smearing correction makes a coarsely resolved actuator line behave like a lifting line.
- **Scope:** NREL 5-MW, uniform inflow, coarse actuator lines (9 or 19 sections); the reference is the authors' own free-wake lifting-line code, not experiment
- **Where:** page=9
- **Passage:** "are not directly compared to avoid including any mean bias in the comparison"

## R5

- **Claim:** The agreement between Lamb–Oseen vortex-core swirl velocities and actuator-line velocities was first demonstrated by Dag et al. (2017).
- **Scope:** attribution to Dag et al. (2017) as stated by this paper; not a result of this paper
- **Where:** page=2
- **Passage:** "The startling agreement between the Lamb–Oseen and AL velocities was first demonstrated by Dag et al. (2017)."
