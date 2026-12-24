import Mathlib.Analysis.SpecialFunctions.Pow.Real
import Mathlib.Algebra.BigOperators.Field
import Mathlib.Tactic

/-! Palmgren–Miner damage with a Basquin line, and the equivalent stress of a load spectrum. -/
open Finset

/-- Basquin: cycles to failure at a stress amplitude `σ`, `N = C / σ^m`. -/
noncomputable def life (C m σ : ℝ) : ℝ := C / σ ^ m

/-- Miner: the damage of `n i` cycles at each `σ i`. -/
noncomputable def damage {ι : Type*} (s : Finset ι) (n σ : ι → ℝ) (C m : ℝ) : ℝ :=
  ∑ i ∈ s, n i / life C m (σ i)

/-- `σ_eq = (∑ nᵢ σᵢ^m / ∑ nᵢ)^(1/m)`. -/
noncomputable def eqStress {ι : Type*} (s : Finset ι) (n σ : ι → ℝ) (m : ℝ) : ℝ :=
  ((∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i) ^ (1 / m)

/-- All the cycles at the equivalent stress do the damage of the spectrum. -/
theorem damage_eqStress {ι : Type*} (s : Finset ι) (n σ : ι → ℝ) (C m : ℝ)
    (hC : 0 < C) (hm : 0 < m) (hn : ∀ i ∈ s, 0 ≤ n i) (hσ : ∀ i ∈ s, 0 ≤ σ i)
    (hN : 0 < ∑ i ∈ s, n i) :
    (∑ i ∈ s, n i) / life C m (eqStress s n σ m) = damage s n σ C m := by
  have h0 : 0 ≤ (∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i :=
    div_nonneg (sum_nonneg fun i hi => mul_nonneg (hn i hi) (Real.rpow_nonneg (hσ i hi) m)) hN.le
  have hp : eqStress s n σ m ^ m = (∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i := by
    unfold eqStress
    rw [← Real.rpow_mul h0, one_div, inv_mul_cancel₀ hm.ne', Real.rpow_one]
  unfold damage life
  rw [hp]
  simp_rw [div_div_eq_mul_div]
  rw [← sum_div]
  field_simp

#print axioms damage_eqStress
