# Reference and citation recovery without GROBID — measurement spike

Generated 2026-10-28T07:22:19.009Z from `/tmp/rag-ws/test` (40 sources; 24 with a PDF, 23 with GROBID TEI, 5 with JATS/Elsevier XML). Disposable; nothing here is product code.

## LIMITS (read first)

- **GROBID is the yardstick and is itself imperfect.** Everything reported as "agreement with GROBID" is agreement, not accuracy: where Node and GROBID disagree, either may be right. 23 of 24 PDFs have a TEI; S-0002 (Greek thesis, 179 pages) has none, so it is scored on Node-only numbers.
- **The Node path starts from the text blocks cached by `experiments/pdf-eval`** (pdfjs, liteparse). I did not rerun the engines; their seconds are the cached ones. `pdfjs` was fixed as the primary engine before looking at any number (its entries are the ones sent to Crossref); liteparse is reported for steps 1 and 4 only.
- **Crossref covers the first 25 entries of each list** (hard cap), so for papers with longer lists (S-0035 has 246 references) the resolution and library-edge numbers of the Node-Crossref route see only a prefix. The like-for-like GROBID comparison (`G25`) uses the same prefix.
- **The title-similarity rule had to be interpreted.** "Token Jaccard >= 0.6 between returned title and entry" cannot pass literally: an entry is mostly authors and venue. Primary rule = Jaccard of the returned title against the best same-length window of entry words (>= 0.6, >= 3 title words), and year within one year when both exist (online-first vs print). The literal whole-entry Jaccard is also computed (8 accepted vs 342 for the window rule) and every raw Crossref answer is cached, so the rule can be changed and the report regenerated offline (`node run.mjs --offline`).
- **Reference styles without titles cannot be resolved by a title-similarity rule.** Several IOP papers print "Author Year Journal vol pages" with no title; Crossref may still find the work but the acceptance rule has nothing to compare against, so those entries are rejected by construction.
- **Matching Node entries to GROBID references** is by DOI in the entry, else GROBID title words (>= 4, >= 80% contained) in the entry, else first-author surname + year (weak; reported separately). A GROBID reference with no title and no DOI can only be matched weakly.
- **Contexts.** Gold = GROBID `<ref type="bibr">` with its `<s>` sentence, the XML equivalent where present. Node = the containing sentence plus the previous one found in a single text block; context never crosses a block, and a sentence split across blocks (page break) is cut. "Same sentence" = word Jaccard >= 0.5 or containment >= 0.8. Numeric markers are `[3]`, `[3,5]`, `[3-7]`; parenthesised numerals `(3)` and **superscript numerals are not recoverable from plain text** and are not attempted. Author-year linking is by first-author surname + year (+ a/b suffix); ambiguous or unknown pairs are counted and left unlinked.
- **The author-year splitter and the author-year linker were each adjusted once after a first run** (manuscript line numbers glued to entries, organisation entries "DHI:" / "Principle Power, 2024a.", initials followed by "and"), looking at S-0007, S-0012 and S-0014. The reference-list numbers are therefore optimistic for those styles on these same papers; the linker adjustment (multi-word surnames such as Le Pivert, organisations such as The Crown Estate; taking the entry year from the end of the entry instead of the first year, which was a page number in Copernicus style) was made after reading S-0012 and S-0026's unlinked markers. No other tuning was done. The splitter adjustment moved S-0007 from 24 to 34 entries (GROBID 33) and S-0012 from 26 to 33 (36).
- **"Mislinked" can be the yardstick's fault.** Entry↔GROBID-reference matching fails when GROBID's own list is mangled; for example S-0018 has GROBID references merged and split around the Allen et al. entry, so Node's correct link to [9] is scored as a mislink. Read the mislink count as an upper bound.
- **GROBID attaches the citing paper's own DOI to some references** (see 2.1). The agreement figures are printed with and without those references.
- **Library edges are few** because the 40-source test library is a loose collection (not a citation-closed set); the counts are small and a single edge moves a percentage a lot.
- Crossref answered with HTTP 429 at one request per second during this run; the resolver backed off and retried (see Cost). No PDF or text beyond reference strings left the machine.

## Headline numbers

| Question | Number |
| --- | --- |
| Reference lists: Node (pdfjs) length within 10% of GROBID's | 22/23 papers (exactly equal: 11) |
| GROBID references matched by DOI or title (pdfjs), macro / pooled | 84% / 88% |
| … including weak author+year matches, macro / pooled | 96% / 97% |
| Crossref-resolved entries (accepted), primary rule | 342/545 = 63% |
| GROBID references (first 25 of each list) that carry a DOI at all — the population of the DOI rules | 232/518 = 45% |
| DOI agreement with GROBID, end to end, Crossref only | 198/232 = 85% (differ 15, unresolved 10, entry not found 9) |
| … same, DOI printed in the entry used first | 202/232 = 87% |
| … conditional: accepted Crossref hit on an entry whose GROBID ref has a DOI | 201/216 = 93% |
| Library sources cited by another library source — GROBID (all refs) | 5 sources, 5 edges |
| … Node entries matched to library locally (no network) | 5 sources, 5 edges (5 also found by GROBID) |
| … Node + Crossref (first 25 entries) | 3 sources, 3 edges (3 of 3 GROBID edges within the same prefix) |
| … publisher XML (5 sources) | 1 sources, 1 edges |
| … union of all routes | 5 cited sources, 5 edges |
| Contexts: GROBID contexts recovered by Node with the same target + sentence | 1091/1238 = 88% |
| Contexts: Node contexts checked against GROBID that are mislinked | 53/1115 = 4.8% (228 not checkable) |

## 1. Reference lists

Columns: entries found by Node vs GROBID's reference count; share of GROBID references matched by DOI/title (any = also weak author+year). `sec` = how the section was found (heading, or numbered chain at the tail).

| paper | style (GROBID) | GROBID refs | pdfjs entries | sec | split as | DOI/title | any | liteparse entries | DOI/title | XML refs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-0001 | numeric-bracket | 17 | 18 | heading | numeric-bracket | 82% | 100% | 18 | 82% |  |
| S-0002 | no TEI (not classified by GROBID) | – | 88 | numbered-tail | numeric-bracket | – | – | 88 | – |  |
| S-0004 | numeric-bracket | 29 | 29 | heading | numeric-bracket | 28% | 90% | 27 | 28% |  |
| S-0005 | numeric-bracket | 15 | 15 | heading | numeric-bracket | 60% | 87% | 12 | 47% |  |
| S-0007 | author-year | 33 | 34 | heading | author-year | 88% | 88% | 30 | 79% |  |
| S-0008 | numeric-bracket | 18 | 18 | heading | numeric-bracket | 67% | 100% | 18 | 67% |  |
| S-0009 | numeric-bracket | 32 | 32 | numbered-tail | numeric-bracket | 100% | 100% | 32 | 100% |  |
| S-0010 | numeric-bracket | 47 | 44 | heading | numeric-dot | 87% | 94% | 46 | 91% |  |
| S-0011 | numeric-bracket | 32 | 32 | heading | numeric-bracket | 50% | 91% | 31 | 50% |  |
| S-0012 | author-year | 36 | 33 | heading | author-year | 81% | 92% | 31 | 75% | 37 |
| S-0014 | author-year | 54 | 51 | heading | author-year | 93% | 93% | 41 | 74% |  |
| S-0018 | numeric-bracket | 18 | 18 | numbered-tail | numeric-bracket | 94% | 94% | 18 | 94% |  |
| S-0019 | none | 7 | 7 | numbered-tail | numeric-dot | 100% | 100% | 7 | 100% |  |
| S-0022 | numeric-bracket | 22 | 24 | heading | numeric-bracket | 32% | 91% | 24 | 32% |  |
| S-0023 | numeric-bracket | 34 | 34 | heading | numeric-bracket | 94% | 97% | 34 | 94% | 34 |
| S-0024 | numeric-bracket | 47 | 46 | heading | numeric-dot | 94% | 98% | 46 | 94% |  |
| S-0026 | author-year | 26 | 29 | heading | author-year | 100% | 100% | 23 | 88% |  |
| S-0028 | numeric-bracket | 47 | 46 | heading | numeric-dot | 96% | 98% | 43 | 89% |  |
| S-0029 | numeric-bracket | 23 | 22 | heading | numeric-dot | 91% | 96% | 18 | 78% |  |
| S-0030 | numeric-bare(superscript?) | 23 | 23 | heading | numeric-dot | 100% | 100% | 23 | 96% |  |
| S-0035 | numeric-bracket | 246 | 247 | heading | numeric-dot | 98% | 100% | 87 | 35% |  |
| S-0036 | numeric-bracket | 35 | 35 | heading | numeric-bracket | 100% | 100% | 20 | 57% |  |
| S-0037 | author-year | 37 | 36 | heading | author-year | 92% | 95% | 8 | 19% |  |
| S-0040 | numeric-bracket | 45 | 45 | heading | numeric-dot | 100% | 100% | 44 | 98% |  |

| engine | length within 10% | exactly equal | DOI/title macro | DOI/title pooled | any macro | section by heading / tail / none |
| --- | --- | --- | --- | --- | --- | --- |
| pdfjs | 22/23 | 11 | 84% | 88% | 96% | 20 / 4 / 0 |
| liteparse | 15/23 | 6 | 73% | 64% | 84% | 21 / 3 / 0 |

### Structured XML against GROBID (the two sources that have both)

| paper | XML kind | XML refs | with DOI | GROBID refs | GROBID refs matched by an XML ref | XML DOI = GROBID DOI (of those both have) |
| --- | --- | --- | --- | --- | --- | --- |
| S-0012 | elsevier | 37 | 0 | 36 | 34 | 0/0 |
| S-0023 | elsevier | 34 | 3 | 34 | 32 | 3/3 |

All sources with publisher XML (S-0015, S-0016 and S-0039 have no PDF and no GROBID):

| paper | XML kind | refs | with DOI | with title | contexts | refs cited in text |
| --- | --- | --- | --- | --- | --- | --- |
| S-0012 | elsevier | 37 | 0 (0%) | 36 | 76 | 37 |
| S-0015 | jats | 60 | 44 (73%) | 0 | 97 | 58 |
| S-0016 | jats | 34 | 26 (76%) | 0 | 58 | 33 |
| S-0023 | elsevier | 34 | 3 (9%) | 31 | 57 | 34 |
| S-0039 | jats | 30 | 24 (80%) | 0 | 54 | 27 |

## 2. Resolution to identifiers (Crossref, first entries of the primary engine)

| paper | looked up | accepted | whole-entry rule | DOI printed in entry | GROBID refs with DOI (pos < cap) | agree | differ | unresolved | entry not found | agree incl. printed DOI |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-0001 | 18 | 13 (72%) | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0002 | 25 | 12 (48%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0004 | 25 | 0 (0%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0005 | 15 | 2 (13%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0007 | 25 | 15 (60%) | 0 | 15 | 19 | 12 | 1 | 2 | 4 | 13 |
| S-0008 | 18 | 3 (17%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0009 | 25 | 21 (84%) | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0010 | 25 | 18 (72%) | 0 | 0 | 17 | 16 | 1 | 0 | 0 | 16 |
| S-0011 | 25 | 1 (4%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0012 | 25 | 16 (64%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0014 | 25 | 16 (64%) | 0 | 18 | 18 | 11 | 2 | 3 | 2 | 13 |
| S-0018 | 18 | 8 (44%) | 0 | 1 | 1 | 0 | 0 | 1 | 0 | 1 |
| S-0019 | 7 | 7 (100%) | 1 | 1 | 2 | 0 | 2 | 0 | 0 | 1 |
| S-0022 | 24 | 0 (0%) | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| S-0023 | 25 | 18 (72%) | 1 | 2 | 2 | 2 | 0 | 0 | 0 | 2 |
| S-0024 | 25 | 21 (84%) | 1 | 0 | 19 | 18 | 1 | 0 | 0 | 18 |
| S-0026 | 25 | 20 (80%) | 0 | 21 | 23 | 19 | 0 | 2 | 2 | 19 |
| S-0028 | 25 | 25 (100%) | 1 | 0 | 20 | 19 | 1 | 0 | 0 | 19 |
| S-0029 | 22 | 17 (77%) | 1 | 0 | 13 | 12 | 1 | 0 | 0 | 12 |
| S-0030 | 23 | 22 (96%) | 0 | 18 | 21 | 19 | 2 | 0 | 0 | 19 |
| S-0035 | 25 | 24 (96%) | 1 | 0 | 19 | 19 | 0 | 0 | 0 | 19 |
| S-0036 | 25 | 17 (68%) | 1 | 16 | 16 | 12 | 2 | 2 | 0 | 16 |
| S-0037 | 25 | 22 (88%) | 1 | 20 | 20 | 19 | 0 | 0 | 1 | 14 |
| S-0040 | 25 | 24 (96%) | 0 | 0 | 22 | 20 | 2 | 0 | 0 | 20 |

Pooled: 342/545 accepted (63%); 116 entries print a DOI themselves; of GROBID's DOI-bearing references in the prefix, Crossref-only agrees on 198/232, with printed DOIs used first on 202/232.

### False-match examples (accepted by the rule, DOI differs from GROBID's; 15 in total)

- S-0007: entry "Henkel, M., Weijtjens, W., and Devriendt, C.: Fatigue stress estimation for submerged and sub-soil welds of offshore wind turbines on monopiles using modal expa" → Crossref 10.3390/en14227576 "Fatigue Stress Estimation for Submerged and Sub-Soil Welds of Offshore Wind Turbines on Monopiles Using Modal Expansion" (score 1); GROBID DOI 10.5194/wes-2025-89preprint
- S-0010: entry "Bradari´c, M.; Kranstauber, B.; Bouten, W.; Van Gasteren, H.; Baranes, J.S. Drivers of Flight Altitude during Nocturnal Bird Migration over the North Sea and Im" → Crossref 10.1111/csp2.13114 "Drivers of flight altitude during nocturnal bird migration over the North Sea and implications for offshore wind energy" (score 1); GROBID DOI 10.3390/app16147354
- S-0014: entry "Cho, T. and Kim, C.: Wind tunnel test for the NREL phase VI rotor with 2 m diameter, Renew. Energ., 65, 265–274, https://doi.org/10.1016/j.renene.2013.10.009, 2" → Crossref 10.1002/we.1658 "3D load estimation on a horizontal axis wind turbine using SPIV" (score 1); GROBID DOI 10.1016/j.renene.2013.10.009
- S-0014: entry "Fritz, E., Ribeiro, A., Boorsma, K., and Ferreira, C.: Supporting data belonging to the publication Aerodynamic characterisation of a thrust-scaled IEA 15 MW wi" → Crossref 10.5194/wes-2024-3 "Aerodynamic characterisation of a thrust-scaled IEA 15 MW wind turbine model: Experimental insights using PIV data" (score 1); GROBID DOI 10.4121/164890ab-39d7-4af8-8b3c-9e21f789b80a
- S-0019: entry "Chen, C., Wang, T., & Wang, L. (2021). Sensitivity study of the influence of blade 268 sectional stiffness parameters on the aeroelastic response of wind turbin" → Crossref 10.3389/fenrg.2021.707082 "Sensitivity Study of the Influence of Blade Sectional Stiffness Parameters on the Aeroelastic Response of Wind Turbines" (score 0.933); GROBID DOI 10.5194/wes-2025-230
- S-0019: entry "Technical report by IEA Wind TCP Task 55, Definition of the IEA Wind 22-Megawatt 281 Offshore Reference Wind Turbine" → Crossref 10.2172/1603478 "IEA Wind TCP Task 37: Definition of the IEA 15-Megawatt Offshore Reference Wind Turbine" (score 0.688); GROBID DOI 10.5194/wes-2025-230
- S-0024: entry "Robertson, A.; Jonkman, J.; Masciola, M.; Song, H.; Goupee, A.; Coulling, A.; Luan, C. Definition of the Semisubmersible Floating System for Phase II of OC4; Te" → Crossref 10.2172/1155123 "Definition of the Semisubmersible Floating System for Phase II of OC4" (score 1); GROBID DOI 10.3390/app16167948
- S-0028: entry "Allen, C.; Viselli, A.; Dagher, H.; Goupee, A.; Gaertner, E.; Abbas, N.; Hall, M.; Barter, G. Definition of the UMaine VolturnUS-S Reference Platform Developed " → Crossref 10.2172/1660012 "Definition of the UMaine VolturnUS-S Reference Platform Developed for the IEA Wind 15-Megawatt Offshore Reference Wind Turbine" (score 1); GROBID DOI 10.3390/jmse14181717
- S-0029: entry "Myhr, A.; Bjerkseter, C.; Ågotnes, A.; Nygaard, T.A. Levelised cost of energy for offshore floating wind turbines in a life cycle perspective. Renew. Energy 201" → Crossref 10.1016/j.renene.2014.01.017 "Levelised cost of energy for offshore floating wind turbines in a life cycle perspective" (score 1); GROBID DOI 10.3390/jmse14161516
- S-0030: entry "Johlas, H. M., Martínez-Tossas, L. A., Churchfield, M. J., Lackner, M. & Schmidt, D. P. Floating platform effects on power generation in spar and semisubmersibl" → Crossref 10.1002/we.2608/v2/response1 "Author response for "Floating platform effects on power generation in spar and semisubmersible wind turbines"" (score 0.75); GROBID DOI 10.1002/we.2608
- S-0030: entry "Dolan, D. & Lehn, P. W. Simulation model of wind turbine 3p torque oscillations due to wind shear and tower shadow. IEEE Trans. Energy Convers. 21, 717–724. htt" → Crossref 10.1109/tec.2006.874211 "Simulation Model of Wind Turbine 3p Torque Oscillations due to Wind Shear and Tower Shadow" (score 1); GROBID DOI 10.1109/psce.2006.296240
- S-0036: entry "Mata S A et al. 2024 Modeling the effect of wind speed and direction shear on utility-scale wind turbine power production Wind Energy URL https://doi.org/10.100" → Crossref 10.1002/we.2917/v2/review1 "Review for "Modeling the effect of wind speed and direction shear on utility‐scale wind turbine power production"" (score 0.882); GROBID DOI 10.1002/we.2917

### Rejected examples (Crossref returned something, the rule refused)

- S-0001: entry "von Terzi D and Bottasso C L Mini-symposium: wind turbine and plant optimization beyond LCoE 2021 Proceedings of WESC21 conference" → "Propagation of Uncertainties Through Wind Turbine Models for Robust Design Optimization" (window score 0.235, year ok: false)
- S-0002: entry "Υπουργείο Περιβάλλοντος και Ενέργειας, «ΑΠΕ - Αιολική,» Σεπτέμβριος 2024. [Ηλεκτρονικό]. Available: https://ypen.gov.gr/energeia/ape/technologies/aioliki/." → "Η χρήση της Περιβαλλοντικής λογιστικής στην προστασία του περιβάλλοντος, η σπουδαιότητα των ανανεώσιμων πηγών ενέργειας (ΑΠΕ) και οι λογιστικοοικονομικές επιπτώσεις στις επιχειρήσεις" (window score 0, year ok: true)
- S-0004: entry "Boorsma K et al. 2023 Wind Energy Science 8 211–230" → "Wind Tunnel Rotor Measurements" (window score 0.167, year ok: true)
- S-0005: entry "Volk D, Kallesøe B, Johnson S, Pirrung G, Riva R and Barnaud F 2020 J. Phys.: Conf. Ser vol 1618" → "Large wind turbine edge instability field validation" (window score 0, year ok: true)
- S-0007: entry "ASTM E1049-85: Standard practices for cycle counting in fatigue analysis, https://doi.org/10.1520/E1049-85R17, 2017." → "Figure 2b from: Sonké B, Couvreur T (2014) Tree diversity of the Dja Faunal Reserve, southeastern Cameroon. Biodiversity Data Journal 2: e1049. https://doi.org/10.3897/BDJ.2.e1049" (window score 0, year ok: false)
- S-0008: entry "Fylling I and Berthelsen P A 2011 Proceedings of the International Conference on Offshore Mechanics and Arctic Engineering - OMAE 5 767–776" → "WINDOPT: An Optimization Tool for Floating Support Structures for Deep Water Wind Turbines" (window score 0, year ok: true)
- S-0009: entry "da Silva Oliveira, Gustavo Miguel Cameira. “Vibration-based structural health monitoring of wind turbines.” Ph.D. Thesis, Universidade do Porto (Portugal). 2016" → "Sexual Thoughts Mediate the Association between Sexual Dysfunction and Pain Intensity in Men with Genital Pain" (window score 0, year ok: true)
- S-0010: entry "Noordzeeloket. Start/Stop in Kavelbesluit Windpark. Available online: https://noordzeeloket.nl/functies-gebruik/windenergie/ start-stop/start-stop-kavelbesluit-" → "Storage Batteries for Start-Stop Operations" (window score 0.286, year ok: true)
- S-0011: entry "Storey R, Norris S, Stol K and Cater J 2013 Wind Energy 16 845–864" → "Large eddy simulation of dynamically controlled wind turbines in an offshore environment" (window score 0.045, year ok: true)
- S-0012: entry "Adam, F., Großmann, J., Schuldt, B., 2016. Comparing measured results of scaled towing tests of a floating substructure for offshore wind turbines with calculat" → "Comparison of Three Different TLPs for Wind Turbines by Tank Tests and Calculated Results" (window score 0.35, year ok: true)
- S-0014: entry "Anderson, J. D.: Fundamentals of aerodynamics, McGraw-Hill series in aeronautical and aerospace engineering, McGraw-Hill Education, New York, NY, sixth edn., IS" → "Noe, R. (2017). <i>Employee training and development</i>. New York, NY: McGraw Hill Education. ISBN: 978‐0078112850" (window score 0.4, year ok: true)
- S-0018: entry "IEA 2020, World energy outlook 2020. (OECD Publishing)." → "Oil demand by product for non-OECD countries (Edition 2020)" (window score 0, year ok: true)
- S-0022: entry "Jonkman J M 2009 Wind Energy 12 459–92" → "Dynamics of offshore floating wind turbines—model development and verification" (window score 0.056, year ok: true)
- S-0023: entry "Global Wind Energy Council. Floating offshore wind: A global opportunity. Technical report, Global Wind Energy Council; 2022." → "Global Wind Energy Council launched" (window score 0.8, year ok: false)
- S-0024: entry "Stiesdal, H. Hywind: The world’s first floating MW-scale wind turbine. Wind Dir. 2009, 31 , 52–53." → "Analysis of measurements and simulations from the Hywind Demo floating wind turbine" (window score 0.294, year ok: false)
- S-0026: entry "4C Offshore: Wind Turbines Database, TGS [data set], https://www.4coffshore.com/windfarms/ (last access: 27 June 2024), 2024." → "Support Structures for Offshore Wind Turbines" (window score 0.375, year ok: true)
- S-0029: entry "BVG Associates. Guide to a Floating Wind Farm. 2025. Available online: www.bvgassociates.com (accessed on 8 May 2026)." → "Large Eddy Simulations of floating wind turbine flows for the development of floating wind farm engineering tools." (window score 0.111, year ok: true)
- S-0030: entry "Gaertner, E. et al. Definition of the IEA 15-Megawatt Offshore reference wind turbine (NREL/TP-75698). International Energy Agency. (2020). https://www.nrel.gov" → "Definition of the UMaine VolturnUS-S Reference Platform Developed for the IEA Wind 15-Megawatt Offshore Reference Wind Turbine" (window score 0.417, year ok: true)
- S-0035: entry "Matha, D.; Schlipf, M.; Pereira, R.; Jonkman, J. Challenges in simulation of aerodynamics, hydrodynamics, and mooring line dynamics of floating offshore wind tu" → "Dynamics of offshore floating wind turbines—analysis of three concepts" (window score 0.545, year ok: true)
- S-0036: entry "WindEurope 2023 Wind energy in Europe Tech. rep. ETIP WIND URL https://www.anev.org/wp-conte nt/uploads/2023/02/230224-WindEurope-European-Stats-v5-TO-SHARE.pdf" → "https://visnik.dduvs.in.ua/wp-content/uploads/2023/10/3/nv_3-2023-63-67.pdf" (window score 0.192, year ok: true)
- S-0037: entry "Bauchau, O. A. (2011). Flexible multibody dynamics. Springer." → "Flexible multibody systems: preliminaries" (window score 0.4, year ok: true)
- S-0040: entry "Global Wind Energy Council. Global Offshore Wind Report 2020; GWEC: Brussels, Belgium, 2020; Volume 19, pp. 10–12." → "Review for "Global patterns of offshore wind variability"" (window score 0.3, year ok: true)

## 3. 'A cites B' inside the library

Routes: **G** = every GROBID reference; **G25** = GROBID's first references up to the same cap as Crossref; **N** = Node entries resolved by Crossref (cap); **Nplus** = N plus DOIs printed in the entry; **Nlocal** = every Node entry matched against the library's own DOIs and titles, no network; **X** = publisher XML. Match = DOI, or normalised title equal / whole library title contained in the reference text.

| route | edges | cited sources | citing sources |
| --- | --- | --- | --- |
| G | 5 | 5 | 4 |
| G25 | 3 | 3 | 3 |
| N | 3 | 3 | 3 |
| Nplus | 3 | 3 | 3 |
| Nlocal | 5 | 5 | 4 |
| X | 1 | 1 | 1 |

Overlap: G∩N = 3; G25∩N = 3; G25∩Nplus = 3; G∩Nlocal = 5; G only (missed by N and Nlocal) = 0; Nlocal only = 0; G∪Nlocal = 5; G∪Nlocal∪X = 5; union of all routes = 5 edges / 5 cited sources.

### Edges per route

**G** (5): S-0023→S-0008 (title), S-0026→S-0020 (doi), S-0035→S-0003 (doi), S-0036→S-0015 (doi), S-0036→S-0004 (doi)

**G25** (3): S-0023→S-0008 (title), S-0026→S-0020 (doi), S-0036→S-0015 (doi)

**N** (3): S-0023→S-0008 (doi), S-0026→S-0020 (doi), S-0036→S-0015 (doi)

**Nplus** (3): S-0023→S-0008 (doi), S-0026→S-0020 (doi), S-0036→S-0015 (doi)

**Nlocal** (5): S-0023→S-0008 (title), S-0026→S-0020 (doi), S-0035→S-0003 (title), S-0036→S-0015 (doi), S-0036→S-0004 (doi)

**X** (1): S-0023→S-0008 (title)

### References pointing outside the library, per paper

| paper | GROBID refs | → library (G) | outside (G) | Node entries | → library (Nlocal) | outside (Nlocal) | XML refs | → library (X) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-0001 | 17 | 0 | 17 | 18 | 0 | 18 | – | – |
| S-0002 | – | – | – | 88 | 0 | 88 | – | – |
| S-0004 | 29 | 0 | 29 | 29 | 0 | 29 | – | – |
| S-0005 | 15 | 0 | 15 | 15 | 0 | 15 | – | – |
| S-0007 | 33 | 0 | 33 | 34 | 0 | 34 | – | – |
| S-0008 | 18 | 0 | 18 | 18 | 0 | 18 | – | – |
| S-0009 | 32 | 0 | 32 | 32 | 0 | 32 | – | – |
| S-0010 | 47 | 0 | 47 | 44 | 0 | 44 | – | – |
| S-0011 | 32 | 0 | 32 | 32 | 0 | 32 | – | – |
| S-0012 | 36 | 0 | 36 | 33 | 0 | 33 | 37 | 0 |
| S-0014 | 54 | 0 | 54 | 51 | 0 | 51 | – | – |
| S-0015 | – | – | – | – | – | – | 60 | 0 |
| S-0016 | – | – | – | – | – | – | 34 | 0 |
| S-0018 | 18 | 0 | 18 | 18 | 0 | 18 | – | – |
| S-0019 | 7 | 0 | 7 | 7 | 0 | 7 | – | – |
| S-0022 | 22 | 0 | 22 | 24 | 0 | 24 | – | – |
| S-0023 | 34 | 1 | 33 | 34 | 1 | 33 | 34 | 1 |
| S-0024 | 47 | 0 | 47 | 46 | 0 | 46 | – | – |
| S-0026 | 26 | 1 | 25 | 29 | 1 | 28 | – | – |
| S-0028 | 47 | 0 | 47 | 46 | 0 | 46 | – | – |
| S-0029 | 23 | 0 | 23 | 22 | 0 | 22 | – | – |
| S-0030 | 23 | 0 | 23 | 23 | 0 | 23 | – | – |
| S-0035 | 246 | 1 | 245 | 247 | 1 | 246 | – | – |
| S-0036 | 35 | 2 | 33 | 35 | 2 | 33 | – | – |
| S-0037 | 37 | 0 | 37 | 36 | 0 | 36 | – | – |
| S-0039 | – | – | – | – | – | – | 30 | 0 |
| S-0040 | 45 | 0 | 45 | 45 | 0 | 45 | – | – |

GROBID references outside the library: 918/923 = 99.5%.

## 4. Citation contexts

Gold contexts = one per (cited reference, sentence). `recovered` = Node produced a context whose entry was matched to the same GROBID reference and whose sentence is the same. `ref not matched` = the GROBID reference has no Node entry, so no context can be recovered. `missed (ref matched)` = entry found, but the marker/sentence was not.

| paper | style | GROBID contexts | recovered | ref not matched | missed (ref matched) | Node markers | Node contexts | correct | mislinked | not checkable | unlinked | ambiguous | XML contexts | recovered vs XML |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-0001 | numeric-bracket | 21 | 20 (95%) | 0 | 1 | 20 | 21 | 20 | 0 | 1 | 0 | 0 |  |  |
| S-0002 | no TEI (not classified by GROBID) | – | – | – | – | 316 | 316 | – | – | – | 0 | 0 |  |  |
| S-0004 | numeric-bracket | 51 | 47 (92%) | 3 | 1 | 44 | 51 | 47 | 0 | 4 | 0 | 0 |  |  |
| S-0005 | numeric-bracket | 17 | 15 (88%) | 2 | 0 | 14 | 19 | 15 | 0 | 4 | 0 | 0 |  |  |
| S-0007 | author-year | 42 | 37 (88%) | 1 | 4 | 81 | 75 | 37 | 1 | 37 | 12 | 0 |  |  |
| S-0008 | numeric-bracket | 32 | 32 (100%) | 0 | 0 | 27 | 33 | 33 | 0 | 0 | 0 | 0 |  |  |
| S-0009 | numeric-bracket | 44 | 42 (95%) | 0 | 2 | 34 | 44 | 42 | 0 | 2 | 0 | 0 |  |  |
| S-0010 | numeric-bracket | 81 | 78 (96%) | 3 | 0 | 57 | 81 | 78 | 0 | 3 | 3 | 0 |  |  |
| S-0011 | numeric-bracket | 40 | 37 (93%) | 3 | 0 | 28 | 40 | 37 | 0 | 3 | 0 | 0 |  |  |
| S-0012 | author-year | 60 | 35 (58%) | 1 | 24 | 57 | 48 | 35 | 5 | 8 | 19 | 0 | 76 | 45/76 |
| S-0014 | author-year | 55 | 34 (62%) | 4 | 17 | 48 | 49 | 34 | 1 | 14 | 9 | 1 |  |  |
| S-0018 | numeric-bracket | 26 | 16 (62%) | 6 | 4 | 26 | 28 | 16 | 5 | 7 | 0 | 0 |  |  |
| S-0019 | none | 0 | 0 (–) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |  |
| S-0022 | numeric-bracket | 36 | 33 (92%) | 2 | 1 | 45 | 46 | 33 | 0 | 13 | 0 | 0 |  |  |
| S-0023 | numeric-bracket | 57 | 52 (91%) | 4 | 1 | 52 | 56 | 53 | 0 | 3 | 0 | 0 | 57 | 51/57 |
| S-0024 | numeric-bracket | 76 | 74 (97%) | 0 | 2 | 55 | 83 | 74 | 3 | 6 | 0 | 0 |  |  |
| S-0026 | author-year | 39 | 31 (79%) | 0 | 8 | 44 | 42 | 31 | 2 | 9 | 8 | 0 |  |  |
| S-0028 | numeric-bracket | 64 | 60 (94%) | 1 | 3 | 40 | 65 | 60 | 2 | 3 | 1 | 0 |  |  |
| S-0029 | numeric-bracket | 24 | 24 (100%) | 0 | 0 | 20 | 24 | 24 | 0 | 0 | 0 | 0 |  |  |
| S-0030 | numeric-bare(superscript?) | 16 | 0 (0%) | 0 | 16 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |  |
| S-0035 | numeric-bracket | 320 | 296 (93%) | 1 | 23 | 296 | 390 | 263 | 32 | 95 | 0 | 0 |  |  |
| S-0036 | numeric-bracket | 56 | 56 (100%) | 0 | 0 | 58 | 67 | 58 | 0 | 9 | 0 | 0 |  |  |
| S-0037 | author-year | 33 | 26 (79%) | 0 | 7 | 13 | 31 | 26 | 2 | 3 | 0 | 0 |  |  |
| S-0040 | numeric-bracket | 48 | 46 (96%) | 0 | 2 | 41 | 50 | 46 | 0 | 4 | 0 | 0 |  |  |

### By citation style

| style | papers | GROBID contexts | recovered | share | ref not matched | missed (ref matched) | Node contexts checked: correct | mislinked | not checkable |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| numeric-bracket | 16 | 993 | 928 | 93% | 25 | 40 | 899 | 42 | 157 |
| no TEI (not classified by GROBID) | 1 | 0 | 0 | – | 0 | 0 | 0 | 0 | 0 |
| author-year | 5 | 229 | 163 | 71% | 6 | 60 | 163 | 11 | 71 |
| none | 1 | 0 | 0 | – | 0 | 0 | 0 | 0 | 0 |
| numeric-bare(superscript?) | 1 | 16 | 0 | 0% | 0 | 16 | 0 | 0 | 0 |

Papers per style: numeric-bracket: S-0001, S-0004, S-0005, S-0008, S-0009, S-0010, S-0011, S-0018, S-0022, S-0023, S-0024, S-0028, S-0029, S-0035, S-0036, S-0040; no TEI (not classified by GROBID): S-0002; author-year: S-0007, S-0012, S-0014, S-0026, S-0037; none: S-0019; numeric-bare(superscript?): S-0030.

Style is read from the text of GROBID's bibr `<ref>` elements (bracketed numerals, bare numerals = superscript or plain-number markers, author-year). S-0019 has a numbered list but GROBID found no in-text citation markers in it ("none"): the Node path also finds 0 markers.

liteparse, same comparison (pooled over the TEI papers): recovered 845/1238 = 68%; mislinked 20/805.

### Mislink examples

- S-0007: "quasi-static band estimation, and by Henkel et al. (2021) for estimating and validating sub-soil fatigue stresses by dual-band" — marker Henkel et al. (2021) linked to "Henkel, M., Weijtjens, W., and Devriendt, C.: Fatigue stress estimation for submerged and sub-soil w"; GROBID targets for that sentence: b24
- S-0012: "The platforms were then transported on a barge targeting 4.5 GW of floating offshore wind capacity in the Celtic Sea by towed by an ocean-going tug to Rotterdam" — marker (The Crown Estate, 2024; Smith et al., 2024) linked to "The Crown Estate, 2024. Floating offshore wind leasing round 5 [Online]. Available: https://www.thec"; GROBID targets for that sentence: b27, b18, b6, b2, b24
- S-0012: "While speeds for wind turbines on semi-submersible platforms are often cited as being in the region of 2–4 knots (Crowle and Thies, 2022; Yin et al., 2024), the" — marker Adam et al. (2016) linked to "Adam, F., Großmann, J., Schuldt, B., 2016. Comparing measured results of scaled towing tests of a fl"; GROBID targets for that sentence: b4, b35
- S-0012: "Adam et al. (2016) studied the towing behaviour of a tension leg platform for 6 MW turbines in calm waters and regular waves, presenting time histories of surge" — marker Le et al. (2021) linked to "Le, C., Ren, J., Wang, K., Zhang, P., Ding, H., 2021. Towing performance of the submerged floating o"; GROBID targets for that sentence: b0
- S-0014: "Berger et al. (2018) developed a model turbine based on the NREL 5 MW RWT, which has since been used to study dynamic inflow phenomena due to pitch steps (Berge" — marker Fontanella et al. (2021a) linked to "Fontanella, A., Bayati, I., Mikkelsen, R., Belloli, M., and Zasso, A.: UNAFLOW: a holistic wind tunn"; GROBID targets for that sentence: b6, b7, b32, b38
- S-0018: "This study employs the IEA 15-MW floating wind turbine (FWT) [9]." — marker [9] linked to "Allen C, Viscelli A, Dagher H, Goupee A, Gaertner E, Abbas N, Hall M, and Barter G 2020, Definition "; GROBID targets for that sentence: b8
- S-0018: "General parameters of IEA Wind 15-MW RWT [8,9]" — marker [8,9] linked to "Allen C, Viscelli A, Dagher H, Goupee A, Gaertner E, Abbas N, Hall M, and Barter G 2020, Definition "; GROBID targets for that sentence: b7, b8
- S-0018: "Semi-submersible Platform Properties [9]" — marker [9] linked to "Allen C, Viscelli A, Dagher H, Goupee A, Gaertner E, Abbas N, Hall M, and Barter G 2020, Definition "; GROBID targets for that sentence: b8, b8

### Missed examples (entry found, context not)

- S-0001: b0: "It is the objective of this study to evaluate (1) what operational conditions are required to locally reach supersonic flow, (2) whether and how often these ope"
- S-0004: b11: "2306 [12]."
- S-0007: b31: "The alternative probabilistic approach applies state-estimation from Kalman filters (Maes et al., 2016), augmented Kalman filters (Vettori et al., 2023), dual K"
- S-0009: b3: "Sørum et al. [4] investigated the influence spreading has on FLS design."
- S-0012: b18: "Total global offshore wind capacity reached 59.009 GW in 2022, of which 0.123 GW -or 0.2 %-was accounted for by Floating Offshore Wind (FLOW) (Musial et al., 20"
- S-0014: b11: "While Phases I-IV, conducted between 1989 and 1997, were field experiments (Butterfield et al., 1992;Simms et al., 1999), Phase VI was a wind tunnel experiment "
- S-0018: b6: "The mathematical formulation of the generic aggregation strategy is given in Equation (7)."
- S-0022: b8: "Although some cases have elevated I u,hub (e.g., 20.5 %) and H s (e.g., 5.20 m), they still remain below the extreme conditions (DLC 6.1 or 6.2), which involve "
- S-0023: b8: "Nonlinear design constraints definitions (Section 3.2) and associated limits considered in the optimization problem (9)."
- S-0024: b3: "However, this upscaling produces systems with lower structural natural frequencies, larger inertia, and heightened sensitivity to low-frequency environmental ex"
- S-0026: b15: "They have therefore been limited to areas with sea depth up to 50 m (Rodrigues et al., 2015) and high wind resource, such as northern European waters."
- S-0028: b13: "They cope well with scarce damage labels, but they return only a binary healthy-or-faulty verdict [14]."
- S-0030: b10: "In Literature 11 , a detailed comparison of various IPC strategies, including Model Predictive Control (MPC), H-∞, and PI control, was provided."
- S-0035: b33: "W vantages, FOWTs are expected to gain a competitive edge in future energy [34,35]."
- S-0037: b14: "Larsen, (2004) highlighted that during wind turbine operation, blade bending reduces the effective swept area of the rotor, leading to a decrease in rotor power"
- S-0040: b18: "To study the influence of stiffness variation along blade extension length on the dynamic characteristics of wind turbines, the blades were divided into 10 cros"

## 5. Cost and limits

| paper | pdfjs engine s (cached) | locate+split ms | match to GROBID ms (measurement only) | contexts ms | Crossref s | Crossref requests (new) | TEI parse ms (gold) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S-0001 | 2.19 | 5.3 | 15 | 54.5 | 19.2 | 0 | 17.7 |
| S-0002 | 5.94 | 45.2 | 0 | 36.4 | 61.7 | 0 | – |
| S-0004 | 1.04 | 0.9 | 10 | 4.3 | 46.8 | 0 | 5.6 |
| S-0005 | 0.90 | 0.4 | 3 | 2.6 | 25.8 | 0 | 2.5 |
| S-0007 | 2.04 | 18.8 | 50 | 53.9 | 70.4 | 0 | 8.8 |
| S-0008 | 0.56 | 0.5 | 5 | 3.0 | 41.3 | 0 | 2.9 |
| S-0009 | 0.79 | 8.4 | 27 | 3.1 | 41.7 | 0 | 3.6 |
| S-0010 | 1.27 | 2.2 | 64 | 7.7 | 43.0 | 0 | 7.5 |
| S-0011 | 0.72 | 0.8 | 16 | 5.4 | 28.5 | 0 | 3.7 |
| S-0012 | 0.84 | 9.3 | 29 | 15.3 | 76.2 | 0 | 6.2 |
| S-0014 | 0.48 | 2.7 | 64 | 11.4 | 41.8 | 0 | 5.1 |
| S-0018 | 0.54 | 4.2 | 6 | 2.1 | 36.9 | 0 | 1.9 |
| S-0019 | 0.63 | 0.7 | 2 | 2.2 | 7.6 | 0 | 1.2 |
| S-0022 | 0.50 | 2.2 | 4 | 3.7 | 32.0 | 0 | 4.5 |
| S-0023 | 1.16 | 1.7 | 33 | 8.4 | 36.4 | 0 | 4.4 |
| S-0024 | 0.53 | 1.7 | 59 | 5.5 | 64.7 | 0 | 5.7 |
| S-0026 | 0.32 | 1.7 | 15 | 6.3 | 58.6 | 0 | 3.6 |
| S-0028 | 0.91 | 1.5 | 59 | 6.1 | 79.3 | 0 | 5.5 |
| S-0029 | 0.65 | 0.8 | 11 | 3.7 | 73.6 | 0 | 2.6 |
| S-0030 | 1.00 | 1.1 | 15 | 2.2 | 23.9 | 0 | 1.9 |
| S-0035 | 2.81 | 6.6 | 1426 | 12.6 | 67.0 | 0 | 19.9 |
| S-0036 | 0.74 | 0.9 | 33 | 3.2 | 37.9 | 0 | 3.7 |
| S-0037 | 2.15 | 1.7 | 29 | 4.9 | 31.2 | 0 | 3.3 |
| S-0040 | 0.78 | 1.2 | 42 | 5.1 | 62.4 | 0 | 4.5 |

Locate+split and contexts are millisecond-scale next to the engine (mean 1.23 s per paper) and Crossref (mean 46.2 s per paper at one request per second plus back-off).

Crossref (live run, recorded in cache/live-stats.json; this report replays the cached answers): 622 requests; failures: 0. Per-paper Crossref seconds come from the timestamps of the cached answers (they include the back-off after 429). Two live runs, figures kept by hand: run 1 = 542 answers + 50 HTTP 429 retries = 592 requests (06:55-07:10, about 923 s wall); run 2 (after the author-year splitter was adjusted) = 30 new answers = 30 requests (about 88 s wall, 0 retries). 0 failures. The cache holds 572 answers, 30 of them orphaned by the adjustment. HTTP 429 appeared at 1 request/s (50 times in run 1).

Entries not looked up (failure or no result): 0 of 545.

## What this says for the bundled reader

Each line is a rule with a fixed threshold, the measured value and the verdict that follows from it. No judgement is added.

| rule | statement | value | threshold | verdict |
| --- | --- | --- | --- | --- |
| R1 | Node-only resolution (Crossref on the first 25 entries) agrees with GROBID's DOI on >= 80% of the GROBID references (first 25) that have one | 85.3% | >= 80% | **adequate for A-cites-B** |
| R2 | Same, when a DOI printed in the entry text is used before asking Crossref | 87.1% | >= 80% | **adequate for A-cites-B** |
| R1b | As R1, after removing the 9 references whose GROBID DOI is the citing paper's own DOI (a GROBID error, see 2.1) | 88.8% | >= 80% | **adequate for A-cites-B** |
| R2b | As R2, after the same removal | 89.2% | >= 80% | **adequate for A-cites-B** |
| R3 [pdfjs] | The Node reference list has the same length as GROBID's (within 10%, at least 1) on >= 80% of the 23 papers with a TEI | 95.7% | >= 80% | **reference-list splitting is adequate** |
| R3 [liteparse] | The Node reference list has the same length as GROBID's (within 10%, at least 1) on >= 80% of the 23 papers with a TEI | 65.2% | >= 80% | **reference-list splitting is NOT adequate** |
| R9 | Crossref resolves (primary acceptance rule) >= 80% of ALL looked-up entries, not only those that carry a DOI | 62.8% | >= 80% | **Crossref lookup alone is NOT adequate for the whole list (only entries that print a DOI or a title resolve)** |
| R4 | Matching Node entries against the library's own DOIs/titles (no network) recovers >= 80% of the library edges GROBID finds (n = 5 edges: one edge is 20 points) | 100.0% | >= 80% | **local matching is adequate for library edges** |
| R5 [numeric-bracket] | Node recovers >= 80% of GROBID's contexts with the same target and sentence (16 papers) | 93.5% | >= 80% | **contexts adequate for this style** |
| R5 [author-year] | Node recovers >= 80% of GROBID's contexts with the same target and sentence (5 papers) | 71.2% | >= 80% | **contexts NOT adequate for this style** |
| R5 [numeric-bare(superscript?)] | Node recovers >= 80% of GROBID's contexts with the same target and sentence (1 papers) | 0.0% | >= 80% | **contexts NOT adequate for this style** |
| R6 | Of the Node contexts that can be checked against GROBID, no more than 5% are linked to the wrong reference | 4.8% | <= 5% | **linking error is acceptable** |
| R7 | Structured publisher XML (5 sources) carries a DOI on >= 80% of its references | 49.7% | >= 80% | **XML references still need resolution** |
| R8 [numeric-bare(superscript?)] | Papers whose GROBID markers are bare numerals: Node markers found for any of them | 0.0% | >= 1% | **not recoverable from plain text** |

## Anything that looked wrong

- S-0012: 5 mislinked contexts.
- S-0018: 5 mislinked contexts.
- S-0026: pdfjs found 29 entries vs 26 from GROBID (split as author-year).
- S-0030: only 0/16 GROBID contexts recovered (numeric-bare(superscript?)).
- S-0035: 32 mislinked contexts.

## Files and commands

- `refs.mjs` (normal forms, library reader, GROBID/JATS/Elsevier readers, entry↔reference matching), `split.mjs` (section + entries), `contexts.mjs` (markers, linking, comparison), `crossref.mjs` (polite cached resolver and acceptance rule), `run.mjs` (the whole run → `report.json`), `report.mjs` (→ `report.md`), `*.test.mjs` (pure functions).
- `cd experiments/ref-eval && node --test` — unit tests. `node run.mjs` — full run (about 600 Crossref requests at 1/s; resume-safe via `cache/crossref/`; `--offline` replays the cache). `node report.mjs` — regenerate this file.
- Raw Crossref answers: `cache/crossref/<sha1 of the query>.json` (git-ignored).

