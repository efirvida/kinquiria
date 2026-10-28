# Bibliographic coupling of the test library — measurement spike

Generated 2026-10-28T08:24:39.237Z from `/tmp/rag-ws/test`. Disposable; nothing here is product code. No network call was made: GROBID/JATS/Elsevier references, the pdf-eval text blocks, the cached Crossref answers and `report.json` only.

## LIMITS (read first)

- **One library, one narrow topic.** 27 papers about IEA-15MW / offshore wind. Shared citations are high by construction (everybody cites the same reference turbine report, the same wind-load standards). The chance-null below only controls for how often a work is cited, not for topic.
- **Small denominators.** 27 papers = 351 possible pairs. One paper with a long list moves every percentage (S-0035 has 246 references).
- **Uneven reference lists.** GROBID lists (23 TEI + 3 XML-only sources) are the main route; the Node route covers 24 PDFs, but only the first 25 entries of each list were sent to Crossref. Entries after the cap have a key only when a DOI is printed in the entry.
- **DOI coverage is low** (G: 53% of references carry a DOI; N: 16.5% have a DOI printed). The rest is keyed by title of >=5 words (GROBID) or by an accepted Crossref hit (Node). References with neither are invisible to coupling, so every coupling count here is a **lower bound**.
- **Title keys are exact after normalisation** (lower-case, accents and punctuation removed). Two spellings of one title (subtitle, translation, preprint vs journal title) are not merged unless a DOI links them. Author+year keys (surname + year, only for references with no DOI and no usable title) are weak: they are excluded from every main number and appear only in the sensitivity row "with weak".
- **Wrong DOIs make false couplings.** GROBID attaches the citing paper's own DOI to some references (see report.md 2.1). A reference whose DOI (or title) equals the citing paper's own is dropped before counting (counts below). Other wrong DOIs cannot be told apart, and Crossref hits accepted by the title rule can still be another work or version.
- **Merging is global and transitive** (union-find over DOI and title keys): a wrong DOI can chain two unrelated works. A work cited twice in one paper counts once.
- **Topical baseline is thin.** There are no abstracts in the library records; the text baseline is title + abstract taken from the TEI/JATS/Elsevier file (title only when none), TF-IDF cosine. Keyword records exist for only 13/27 papers. The comparison is a plausibility check, not a validation: both measures describe the same narrow topic.
- **Direct edges** come from the earlier spike (`report.json`, all routes, taken as undirected pairs); they are as incomplete as that spike was.

## 1. Citing a work: how many references got a usable key

| route | references | strong key (DOI or title) | weak only (author+year) | no key | own DOI/title dropped | papers |
| --- | --- | --- | --- | --- | --- | --- |
| G: GROBID TEI + XML sources | 1118 | 940 (84.1%) | 143 (12.8%) | 23 (2.1%) | 12 | 26 |
| N: Node entries (+ Crossref, first 25) | 1006 | 395 (39.3%) | 0 (0%) | 602 (59.8%) | 9 | 24 |

Why the rest got no strong key:

- G: 13 — no DOI; title absent or under 5 words; no author+year
- G: 10 — no DOI and no title
- N: 411 — beyond the first 25 entries and no DOI printed in the entry
- N: 191 — Crossref hit rejected by the title/year rule (no title in the entry, or another work)

Route N detail: 429 entries were looked up in Crossref (cache), 238 accepted, 0 had no cached answer.

Distinct cited works with a strong key: G 842, N 362, union (merged) 890. Works cited by two or more library papers: 40.

## 2. Coupling between papers

| measure | G | N | union (main) | union + weak |
| --- | --- | --- | --- | --- |
| coupled pairs, >=1 shared | 42 | 73 | 115 | 125 |
| coupled pairs, >=2 shared | 10 | 12 | 25 | 27 |
| coupled pairs, >=3 shared | 2 | 0 | 7 | 7 |
| coupled pairs, >=5 shared | 0 | 0 | 0 | 0 |
| papers with a partner at >=1 | 20 | 19 | 24/27 | 26 |
| papers with a partner at >=2 | 10 | 7 | 15/27 | 15 |
| papers with a partner at >=3 | 3 | 0 | 8/27 | 8 |
| papers with a partner at >=5 | 0 | 0 | 0/27 | 0 |

Possible pairs: 351.

Distribution of shared works per coupled pair (union; 10 means 10 or more):

| shared | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| pairs | 90 | 18 | 6 | 1 |

Connected components of the coupling graph (union), over the 27 papers:

| threshold | components (size>1) | largest | isolated papers | sizes |
| --- | --- | --- | --- | --- |
| >=1 | 1 | 24 | 3 | 24 |
| >=2 | 1 | 15 | 12 | 15 |
| >=3 | 2 | 4 | 19 | 4, 4 |

### Strongest 15 pairs by shared works (union)

| shared | lists | cosine | A | B |
| --- | --- | --- | --- | --- |
| 4 | 239/39 | 0.041 | S-0035 Review of Computational Fluid Dynamics in the Design of Floating Offs… | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … |
| 3 | 21/20 | 0.146 | S-0001 The emergence of supersonic flow on wind turbines | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… |
| 3 | 43/20 | 0.102 | S-0012 Scale model and ship simulator towing of the IEA 15 MW wind turbine o… | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… |
| 3 | 20/44 | 0.101 | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… | S-0028 Semi-Supervised Domain-Adversarial Mooring Damage Detection for Float… |
| 3 | 39/43 | 0.073 | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … | S-0040 High-Fidelity Simulation and Sensitivity Study of Spanwise Stiffness … |
| 3 | 44/39 | 0.072 | S-0015 Large Eddy Simulation of the IEA 15-MW Wind Turbine Using a Two-Way C… | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … |
| 3 | 43/44 | 0.069 | S-0012 Scale model and ship simulator towing of the IEA 15 MW wind turbine o… | S-0028 Semi-Supervised Domain-Adversarial Mooring Damage Detection for Float… |
| 2 | 7/39 | 0.121 | S-0019 Multi-Scale Mapping of Sectional Stiffness Coupling in IEA 10MW,15 MW… | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … |
| 2 | 12/42 | 0.089 | S-0008 Gradient-based optimization of a 15 MW wind turbine spar floater | S-0024 Extended Dynamic Response Analysis of the IEA 15 MW Semi-Submersible … |
| 2 | 21/43 | 0.067 | S-0001 The emergence of supersonic flow on wind turbines | S-0012 Scale model and ship simulator towing of the IEA 15 MW wind turbine o… |
| 2 | 21/44 | 0.066 | S-0001 The emergence of supersonic flow on wind turbines | S-0028 Semi-Supervised Domain-Adversarial Mooring Damage Detection for Float… |
| 2 | 56/20 | 0.06 | S-0014 Aerodynamic characterisation of a thrust-scaled IEA 15 MW wind turbin… | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… |
| 2 | 44/26 | 0.059 | S-0015 Large Eddy Simulation of the IEA 15-MW Wind Turbine Using a Two-Way C… | S-0016 Aeroelastic Instabilities of the IEA 15 MW Rotor During Extreme Yaw M… |
| 2 | 21/56 | 0.058 | S-0001 The emergence of supersonic flow on wind turbines | S-0014 Aerodynamic characterisation of a thrust-scaled IEA 15 MW wind turbin… |
| 2 | 33/42 | 0.054 | S-0023 Design optimization of a TetraSpar-type floater and tower for the IEA… | S-0024 Extended Dynamic Response Analysis of the IEA 15 MW Semi-Submersible … |

### Strongest 15 pairs after normalisation (cosine = shared / sqrt(nA·nB), pairs with >=2 shared only)

| cosine | shared/min | shared | lists | A | B |
| --- | --- | --- | --- | --- | --- |
| 0.146 | 0.15 | 3 | 21/20 | S-0001 The emergence of supersonic flow on wind turbines | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… |
| 0.121 | 0.286 | 2 | 7/39 | S-0019 Multi-Scale Mapping of Sectional Stiffness Coupling in IEA 10MW,15 MW… | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … |
| 0.102 | 0.15 | 3 | 43/20 | S-0012 Scale model and ship simulator towing of the IEA 15 MW wind turbine o… | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… |
| 0.101 | 0.15 | 3 | 20/44 | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… | S-0028 Semi-Supervised Domain-Adversarial Mooring Damage Detection for Float… |
| 0.089 | 0.167 | 2 | 12/42 | S-0008 Gradient-based optimization of a 15 MW wind turbine spar floater | S-0024 Extended Dynamic Response Analysis of the IEA 15 MW Semi-Submersible … |
| 0.073 | 0.077 | 3 | 39/43 | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … | S-0040 High-Fidelity Simulation and Sensitivity Study of Spanwise Stiffness … |
| 0.072 | 0.077 | 3 | 44/39 | S-0015 Large Eddy Simulation of the IEA 15-MW Wind Turbine Using a Two-Way C… | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … |
| 0.069 | 0.07 | 3 | 43/44 | S-0012 Scale model and ship simulator towing of the IEA 15 MW wind turbine o… | S-0028 Semi-Supervised Domain-Adversarial Mooring Damage Detection for Float… |
| 0.067 | 0.095 | 2 | 21/43 | S-0001 The emergence of supersonic flow on wind turbines | S-0012 Scale model and ship simulator towing of the IEA 15 MW wind turbine o… |
| 0.066 | 0.095 | 2 | 21/44 | S-0001 The emergence of supersonic flow on wind turbines | S-0028 Semi-Supervised Domain-Adversarial Mooring Damage Detection for Float… |
| 0.06 | 0.1 | 2 | 56/20 | S-0014 Aerodynamic characterisation of a thrust-scaled IEA 15 MW wind turbin… | S-0018 A novel design of a hybrid glulam-steel substructure for the IEA 15-M… |
| 0.059 | 0.077 | 2 | 44/26 | S-0015 Large Eddy Simulation of the IEA 15-MW Wind Turbine Using a Two-Way C… | S-0016 Aeroelastic Instabilities of the IEA 15 MW Rotor During Extreme Yaw M… |
| 0.058 | 0.095 | 2 | 21/56 | S-0001 The emergence of supersonic flow on wind turbines | S-0014 Aerodynamic characterisation of a thrust-scaled IEA 15 MW wind turbin… |
| 0.054 | 0.061 | 2 | 33/42 | S-0023 Design optimization of a TetraSpar-type floater and tower for the IEA… | S-0024 Extended Dynamic Response Analysis of the IEA 15 MW Semi-Submersible … |
| 0.053 | 0.056 | 2 | 36/39 | S-0036 Application of a modular engineering aeroelastic framework to a utili… | S-0037 Study on the aeroelastic performance of 15 MW wind turbine under yaw … |

Examples of works shared by the 5 strongest pairs:

- S-0035–S-0037 (4): Aeroelastic analysis of a floating offshore wind turbine in…; Development of a free vortex wake method code for offshore …; In Comparison of the free vortex wake and actuator line met…; Strongly-coupled aeroelastic free-vortex wake framework for…
- S-0001–S-0018 (3): Definition of the UMaine VolturnUS-S reference platform dev…; Gaertner E, Rinker J, Sethuraman L, Zahle F, Anderson B, Ba…; Allen C, Viselli A, Dagher H, Goupe A, Gaertner E, Abbas N,…
- S-0012–S-0018 (3): Gaertner E, Rinker J, Sethuraman L, Zahle F, Anderson B, Ba…; Allen C, Viselli A, Dagher H, Goupe A, Gaertner E, Abbas N,…; Model test of a 1: 8-scale floating wind turbine offshore i…
- S-0018–S-0028 (3): Gaertner E, Rinker J, Sethuraman L, Zahle F, Anderson B, Ba…; Allen C, Viselli A, Dagher H, Goupe A, Gaertner E, Abbas N,…; The creation of a comprehensive metocean data set for offsh…
- S-0037–S-0040 (3): Gaertner E, Rinker J, Sethuraman L, Zahle F, Anderson B, Ba…; Predicting wind turbine blade loads and aeroelastic respons…; A novel forecasting method of flutter critical wind speed f…

### Overlap of the two routes

Only papers that have both routes count (23); pairs among them.

| threshold | pairs by G | pairs by N | by both | Jaccard of the pair sets |
| --- | --- | --- | --- | --- |
| >=1 | 32 | 71 | 15 | 0.17 |
| >=2 | 7 | 12 | 1 | 0.056 |
| >=3 | 1 | 0 | 0 | 0 |

Mean Jaccard of the *shared work sets* G vs N on the 88 pairs either route finds: 0.08. The routes disagree strongly: where G has no DOI and a differently worded title, only N's Crossref DOI joins the same work (e.g. the IEA 15 MW reference report in S-0001's pairs), and G alone reaches the entries beyond the Crossref cap.

## 3. Does coupling mean anything here?

**Plausibility check, not validation.** For each set of coupled pairs, the AUC is the chance that a coupled pair has a higher topical similarity than a pair that is not coupled (0.5 = no signal); p is a one-sided label-permutation test (2000 shuffles, fixed seed).

| coupled set | baseline | universe pairs | coupled | AUC | p | median similarity coupled / others |
| --- | --- | --- | --- | --- | --- | --- |
| >=1 shared | title+abstract TF-IDF | 351 | 115 | 0.557 | 0.038 | 0.057 / 0.05 |
| >=1 shared | keyword Jaccard | 78 | 22 | 0.528 | 0.314 | 0 / 0 |
| >=2 shared | title+abstract TF-IDF | 351 | 25 | 0.633 | 0.017 | 0.062 / 0.051 |
| >=2 shared | keyword Jaccard | 78 | 3 | 0.48 | 0.58 | 0 / 0 |
| >=3 shared | title+abstract TF-IDF | 351 | 7 | 0.67 | 0.067 | 0.069 / 0.051 |
| >=3 shared | keyword Jaccard | 78 | 0 | n/a | n/a | 0 / 0 |
| 15 strongest | title+abstract TF-IDF | 351 | 15 | 0.656 | 0.018 | 0.068 / 0.051 |
| 15 strongest | keyword Jaccard | 78 | 2 | 0.563 | 0.432 | 0.031 / 0 |

Keyword records exist for 13/27 papers; the keyword rows cover only pairs where both papers have some.

**Chance reference** (who cites each multiply-cited work shuffled at random, keeping how many papers cite each work and how many such works each paper cites; 1000 trials; it does not control for topic), mean counts vs observed:

| pairs with | observed | chance mean |
| --- | --- | --- |
| >=1 shared | 115 | 109 |
| >=2 shared | 25 | 29.7 |
| >=3 shared | 7 | 7.4 |
| papers with partner at >=2 | 15 | 14.7 |

**Hub works.** Coupling can be carried by a few works that nearly every paper cites. Most cited works in the library:

- cited by 11: Gaertner E, Rinker J, Sethuraman L, Zahle F, Anderson B, Barter G, Abbas N, Meng F, Bortolotti P, Sk
- cited by 9: Allen C, Viselli A, Dagher H, Goupe A, Gaertner E, Abbas N, Hall M and Barter G 2020 Definition of t
- cited by 4: Y. Zhang, Y. Song, C. Shen, N.Z. Chen, «Aerodynamic and structural analysis for blades of a 15MW flo
- cited by 4: Comparison of loads from HAWC2 and OpenFAST for the IEA Wind 15 MW Reference Wind Turbine
- cited by 4: Definition of a 5-MW Reference Wind Turbine for Offshore System Development
- cited by 3: The force exerted by surface waves on piles
- cited by 3: Predicting wind turbine blade loads and aeroelastic response using a coupled CFD-CSD method
- cited by 2: Definition of the UMaine VolturnUS-S reference platform developed for the IEA wind 15megawatt offshore refere…
- cited by 2: Veers P, Dykes K, Lantz E, Barth S, Bottasso C L, Carlson O, Clifton A, Green J, Green P, Holttinen 
- cited by 2: How 2 HAWC2 , the user's manual

Removing the 2 work(s) cited by >=6 papers (20% of the library): pairs with >=1 / >=2 / >=3 shared = 46 / 8 / 2; papers with a partner at >=1 / >=2 = 22 / 8 of 27.

**Direct citation vs coupling.**

Direct 'A cites B' pairs inside the library (earlier spike, all routes, undirected): 5: S-0003|S-0035, S-0004|S-0036, S-0008|S-0023, S-0015|S-0036, S-0020|S-0026. Of these, 2 are also coupled (S-0008|S-0023: 1, S-0015|S-0036: 2).

| coupled at | pairs | without a direct citation |
| --- | --- | --- |
| >=1 | 115 | 113 (98.3%) |
| >=2 | 25 | 24 (96%) |
| >=3 | 7 | 7 (100%) |

## 4. What this means for linking articles (printed rules)

USABLE at or above the first threshold, PARTIAL at or above the second, otherwise NOT SUPPORTED. R1–R3 and R5 thresholds were set before the numbers; R4 (chance shuffle) and R6 (hubs removed) were added after a first look at the pair counts, to check whether R1 was an artefact, and their thresholds were chosen then.

| rule | value | usable at | partial at | detail | verdict |
| --- | --- | --- | --- | --- | --- |
| R1 papers with a partner at >=2 shared works | 55.6 % | 50 | 25 | 15/27 | **USABLE** |
| R2 largest component at >=2 shared works covers | 55.6 % of papers | 50 | 25 | 15/27 | **USABLE** |
| R3 coupled pairs (>=2) with no direct citation | 96 % | 80 | 50 | 24/25 | **USABLE** |
| R4 observed pairs (>=2) over chance-null mean | 0.84 x | 2 | 1.2 | 25 vs 29.7 | **NOT SUPPORTED** |
| R6 papers with a partner at >=2 once the works cited by >=6 papers are removed | 29.6 % | 50 | 25 | 8/27 | **PARTIAL** |
| R5 AUC of pairs (>=2) against the text baseline | 0.633 | 0.65 | 0.55 | p=0.017 | **PARTIAL** |

Reading: R1 says coupling is a usable link signal in this library. Verdicts of the other rules: R2 USABLE, R3 USABLE, R4 NOT SUPPORTED (R4 compares the observed pair count with a random shuffle of who cites the multiply-cited works), R5 PARTIAL (topical plausibility), R6 PARTIAL (R1 again, with the hub works removed: how much of the signal is the few works everybody cites).

The limits above (narrow topic, 53% DOI coverage in G, lower-bound counts, 27 papers) apply to every verdict; a different library may land elsewhere.

