import Mathlib.Analysis.Normed.Operator.Basic
import Mathlib.Analysis.Normed.Operator.NNNorm
import Mathlib.Topology.Baire.CompleteMetrizable
import Mathlib.Topology.Baire.Lemmas
import Mathlib.Tactic

/-! Mathematics in Lean, 12.2.2: the Banach–Steinhaus theorem, with its `sorry`s filled. -/
open Set Metric
variable {𝕜 : Type*} [NontriviallyNormedField 𝕜] {E : Type*} [NormedAddCommGroup E]
  [NormedSpace 𝕜 E] {F : Type*} [NormedAddCommGroup F] [NormedSpace 𝕜 F]

theorem banachSteinhaus' {ι : Type*} [CompleteSpace E] {g : ι → E →L[𝕜] F}
    (h : ∀ x, ∃ C, ∀ i, ‖g i x‖ ≤ C) : ∃ C', ∀ i, ‖g i‖ ≤ C' := by
  let e : ℕ → Set E := fun n ↦ ⋂ i : ι, { x : E | ‖g i x‖ ≤ n }
  have hc : ∀ n : ℕ, IsClosed (e n) := fun n ↦
    isClosed_iInter fun i ↦ isClosed_le (g i).continuous.norm continuous_const
  have hU : (⋃ n : ℕ, e n) = univ := by
    refine eq_univ_of_forall fun x ↦ ?_
    obtain ⟨C, hC⟩ := h x
    obtain ⟨m, hm⟩ := exists_nat_ge C
    exact mem_iUnion.mpr ⟨m, mem_iInter.mpr fun i ↦ (hC i).trans hm⟩
  obtain ⟨m, x, hx⟩ : ∃ m, ∃ x, x ∈ interior (e m) := nonempty_interior_of_iUnion_of_closed hc hU
  obtain ⟨ε, ε_pos, hε⟩ : ∃ ε > 0, ball x ε ⊆ interior (e m) := isOpen_iff.mp isOpen_interior x hx
  obtain ⟨k, hk⟩ : ∃ k : 𝕜, 1 < ‖k‖ := NormedField.exists_one_lt_norm 𝕜
  have real_norm_le : ∀ z ∈ ball x ε, ∀ i : ι, ‖g i z‖ ≤ m := fun z hz i ↦
    mem_iInter.mp (interior_subset (hε hz)) i
  have εk_pos : 0 < ε / ‖k‖ := div_pos ε_pos (zero_lt_one.trans hk)
  refine ⟨(m + m : ℕ) / (ε / ‖k‖), fun i ↦ ContinuousLinearMap.opNorm_le_of_shell ε_pos ?_ hk ?_⟩
  · positivity
  intro y le_y y_lt
  calc
    ‖g i y‖ = ‖g i (y + x) - g i x‖ := by rw [map_add, add_sub_cancel_right]
    _ ≤ ‖g i (y + x)‖ + ‖g i x‖ := norm_sub_le _ _
    _ ≤ m + m := add_le_add (real_norm_le (y + x) (by simpa [add_comm y x] using y_lt) i)
        (real_norm_le x (mem_ball_self ε_pos) i)
    _ = (m + m : ℕ) := by norm_cast
    _ ≤ (m + m : ℕ) * (‖y‖ / (ε / ‖k‖)) :=
        le_mul_of_one_le_right (Nat.cast_nonneg _) ((one_le_div εk_pos).2 le_y)
    _ = (m + m : ℕ) / (ε / ‖k‖) * ‖y‖ := by ring

#print axioms banachSteinhaus'
