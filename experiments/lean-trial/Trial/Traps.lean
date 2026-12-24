import Trial.Miner
open Finset

/-- A gap, left in a lemma. -/
theorem gap (a b : ℝ) (h : a ≤ b) : a ^ 2 ≤ b ^ 2 := by sorry

/-- No `sorry` is written here, and it rests on the one above. It is false: a = -2, b = 1. -/
theorem rests_on_gap : ((-2 : ℝ)) ^ 2 ≤ 1 ^ 2 := gap (-2) 1 (by norm_num)
#print axioms rests_on_gap

/-- A step a hurried reader accepts: the plain mean of the stresses as the equivalent one.
    Proved false: one cycle at 1 and one at 3, with m = 2. -/
theorem plain_mean_is_wrong :
    ¬ ∀ (n σ : Fin 2 → ℝ) (C m : ℝ), 0 < C → 0 < m → (∀ i, 0 ≤ n i) → (∀ i, 0 ≤ σ i) →
      (∑ i, n i) / life C m ((∑ i, n i * σ i) / ∑ i, n i) = damage univ n σ C m := by
  intro h
  have := h ![1, 1] ![1, 3] 1 2 (by norm_num) (by norm_num)
    (by intro i; fin_cases i <;> simp) (by intro i; fin_cases i <;> simp)
  norm_num [damage, life, Fin.sum_univ_two, Real.rpow_two] at this
#print axioms plain_mean_is_wrong
