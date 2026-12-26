import { fixturePdf } from "../../../packages/workbench-server/dist/fixture.js";
import { type InboxDraft, recordInboxDocuments } from "../../../packages/library/dist/index.js";

/** The fourteen documents imports-inbox.html draws, in its order, recorded the way the server records an import. */
export async function seedInboxParity(app: { fixture: { projectDir: string } }): Promise<void> {
  const pdf = (source: string, fields: InboxDraft["entry"]["fields"], resolved = false): InboxDraft => ({
    format: "pdf", source, libraryId: "thesis", adapterVersion: "parity", payloadHash: `pdf-${source}`, bytes: fixturePdf(source),
    entry: { position: 0, raw: JSON.stringify(fields), rawHash: `h-${source}`, fields, problems: [] },
    ...(resolved ? { resolved: true } : {}),
  });
  const bib = (source: string, key: string, fields: InboxDraft["entry"]["fields"]): InboxDraft => ({
    format: "bibtex", source, libraryId: "thesis", adapterVersion: "parity", payloadHash: `bib-${source}`,
    entry: { position: 0, key, raw: JSON.stringify(fields), rawHash: `h-${key}`, fields, problems: [] },
  });
  const rows: [InboxDraft, string][] = [
    [pdf("papers/fatigue/ruiz2020-cohesive.pdf", { title: "Cohesive-zone calibration under spectrum loading in joints", authors: ["Ruiz, J.", "Perez, A.", "Lee, K."], year: "2020", container: "Int. J. Fatigue", doi: "10.5555/ijf.2020.014", entryType: "article" }, true), "2026-10-25T10:12:00.000Z"],
    [pdf("papers/fatigue/lindqvist2021-mixed.pdf", { title: "Mode-mixity effects on fatigue delamination in bonded laminates", authors: ["Lindqvist, A."], year: "2021", container: "Eng. Fract. Mech.", doi: "10.5555/efm.2021.088", entryType: "article" }, true), "2026-10-25T10:13:00.000Z"],
    [pdf("papers/fatigue/adler2017-scarf.pdf", { title: "Scarf repair under constant and variable amplitude fatigue", authors: ["Adler, K.", "Brandt, M."], year: "2017", container: "Compos. Part B", doi: "10.5555/cpb.2017.231", entryType: "article" }, true), "2026-10-25T10:14:00.000Z"],
    [bib("referencias.bib", "brandt2016bond", { title: "Bond-line thickness and static strength of scarf joints", authors: ["Brandt, M.", "Ito, S.", "Mora, R."], year: "2016", container: "J. Adhes.", doi: "10.5555/jad.2016.007", entryType: "article" }), "2026-10-26T09:02:00.000Z"],
    [bib("referencias.bib", "sato2015chapter", { title: "Fatigue life prediction of bonded joints from coupon data", authors: ["Sato, T."], year: "2015", container: "Fatigue of adhesive joints", isbn: "978-0-5555-0456-7", entryType: "incollection" }), "2026-10-26T09:02:00.000Z"],
    [bib("referencias.bib", "nkeng2019book", { title: "Environmental ageing of structural adhesives", authors: ["Nkeng, E."], year: "2019", container: "Adhesion series", isbn: "978-1-5555-0789-0", entryType: "book" }), "2026-10-26T09:03:00.000Z"],
    [bib("referencias.bib", "wu2022preprint", { title: "Learned cohesive laws from digital image correlation", authors: ["Wu, L.", "Park, H.", "Ortiz, M."], year: "2022", container: "Preprint", url: "https://repository.example.org/preprints/wu-2022", entryType: "preprint" }), "2026-10-26T09:03:00.000Z"],
    [pdf("papers/review/hassan2023-review.pdf", { title: "A review of cohesive-zone models for fatigue of bonded joints", authors: ["Hassan, R."], year: "2023", container: "Int. J. Adhes. Adhes.", doi: "10.5555/ijaa.2023.112", entryType: "article" }, true), "2026-10-25T10:20:00.000Z"],
    [pdf("papers/fatigue/tanaka2014.pdf", { title: "Fatigue crack growth rates in epoxy adhesives at low temperature", authors: ["Tanaka, H."], year: "2014", container: "Polym. Test.", doi: "10.5555/pt.2014.019", entryType: "article" }, true), "2026-10-25T10:21:00.000Z"],
    [pdf("papers/misc/smith2019.pdf", { title: "Fatigue behaviour of adhesively bonded scarf repairs", authors: ["Smith, J."], year: "2019", doi: "10.5555/misc.2019.501" }), "2026-10-25T10:22:00.000Z"],
    [pdf("papers/misc/draft-2019.pdf", { title: "Fatigue model draft, version 3" }), "2026-10-25T10:23:00.000Z"],
    [pdf("scans/scan-0042.pdf", {}), "2026-10-25T10:24:00.000Z"],
    [pdf("scans/scan-0043.pdf", {}), "2026-10-25T10:24:00.000Z"],
    [bib("referencias.bib", "rep2009", { title: "Report on bonded joint testing", authors: ["Ferreira, L."], year: "2009", container: "Technical report" }), "2026-10-26T09:04:00.000Z"],
  ];
  rows.forEach(([draft, ts], position) => {
    recordInboxDocuments(app.fixture.projectDir, [{ ...draft, entry: { ...draft.entry, position } }], "parity", ts);
  });
}
