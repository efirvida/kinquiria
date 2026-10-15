# M0-lite cases (generated from cases.json)

Read this to fill `../references.json`. Page numbers are PDF pages (1-14), not journal pages (91-104). *Constructed* cases were built by the author on purpose; they are not defects of the paper.

## C1 — real

**Claim C-001:** Evaluating the element stiffness matrix and internal force vector of the MITC3+ element takes clearly more computational time than for the MITC3 element.

- **E-001** (supports, asset v1) at `page=9&viewrect=43,727,251,29, page=9&viewrect=312,487,251,18`
  > Hence, since also 6 tying points and the fourth node are used, compared to the MITC3 shell element (using 3 tying points and 3-point Gauss integration), the MITC3+ shell element requires for the evaluation of these element quantities clearly more compu- tational time.

## C2 — real

**Claim C-002:** For the fully clamped plate under uniform pressure, the MITC3 solutions become too stiff for the thin plates (h/L = 1/1,000 and 1/10,000), while the MITC3+ and MITC4 solutions follow the reference.

- **E-002** (supports, asset v1) at `page=12&viewrect=95,195,415,390`

## X1 — constructed

**Claim C-003:** In the slit annular plate problem, the MITC3 shell element behaves too stiffly.

- **E-003** (supports, asset v1) at `page=11&viewrect=33,151,251,18`
  > As seen, the MITC3 shell element displays too stiff a behav- ior.
  - constructed error: page 11 written instead of 12

## X2 — constructed

**Claim C-004:** The MITC3+ element is more accurate than the MITC4 element in geometric nonlinear analysis.

- **E-004** (supports, asset v1) at `page=14&viewrect=33,383,251,18`
  > Indeed, the MITC3+ element gave practically as accurate results as the MITC4 shell element.

## X3 — constructed

**Claim C-005:** Under the maximum end moment, the tip of the cantilever plate deflects vertically by pi*L, about 37.7 length units.

- **E-005** (mentions, asset v1) at `page=10&viewrect=302,228,251,19`
  > We use the end moment M max 2 p M 0 with M 0 EI/L, and hence the cantilever rolls up into a complete circle.

- **E-006** (supports) → `results/x3-run.json`. *Expressiveness gap:* Evidence lives in results/x3-run.json, a run output. The Locator contract requires a PDF FragmentSelector, so a non-PDF asset cannot be located without a hack.

## X4 — constructed

**Claim C-001:** Same claim as C1.

- **E-007** (supports, asset v2) at `page=9&viewrect=43,727,251,29, page=9&viewrect=312,487,251,18`
  > Hence, since also 6 tying points and the fourth node are used, compared to the MITC3 shell element (using 3 tying points and 3-point Gauss integration), the MITC3+ shell element requires for the evaluation of these element quantities clearly more compu- tational time.

## X5 — real

**Claim C-006:** The MITC3+ shell element is a 3-node element.

- **E-008** (supports, asset v1) at `page=3&viewrect=312,576,251,29`
  > Of course, static condensation can be carried out on the element level for the rotations a 4 and b 4 and hence in practice the element is really a 3-node element.

- **E-009** (refutes, asset v1) at `page=3&viewrect=312,391,251,29`
  > Unlike the standard 3-node shell elements, the MITC3+ shell element has an internal node and the corresponding cubic bubble function in the geometry interpolation.

## X6 — constructed

**Claim C-007:** For the clamped semi-cylindrical shell with uniform meshes, the MITC3, MITC3+ and MITC4 elements give the same accuracy.

- **E-010** (supports, asset v1) at `page=13&viewrect=312,99,251,29`
  > The three shell elements show good performance in the solution of this shell problem with the meshes used.

## X7 — real

**Claim C-008:** The nonlinear equations were iterated in each load step to a convergence tolerance of 0.1 percent on the relative incremental energy.

- **E-011** (supports, asset v1) at `page=9&viewrect=549,747,14,8, page=10&viewrect=33,68,251,29`
  > The iterations to solve the nonlinear equations have been performed in each load step to a convergence tolerance of 0.1 percent on the rel- ative incremental energy.
