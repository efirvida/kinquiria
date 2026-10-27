/**
 * Mapping of further provider payloads to ingested entries — ADR-0008, ADR-0010.
 *
 * arXiv (Atom), Semantic Scholar, PubMed (esummary), IEEE Xplore, Scopus and Web of Science
 * (Starter). Each reads only what the payload declares and reports a payload of an unexpected
 * shape as a problem; an unreadable answer is never an empty result. The shapes follow the
 * providers' documentation and fixtures, including live captures for arXiv, Semantic Scholar,
 * PubMed and Scopus. IEEE and Web of Science remain unverified documented shapes.
 */

import { compactFields, hashText, type IngestedEntry } from "./ingest.js";

type Obj = Record<string, unknown>;

const obj = (value: unknown): Obj =>
  typeof value === "object" && value !== null ? (value as Obj) : {};
const str = (value: unknown): string | undefined => {
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(str).filter((s): s is string => s !== undefined) : [];
const yearIn = (value: unknown): string | undefined =>
  /\b(1[5-9]|20)\d{2}\b/.exec(str(value) ?? "")?.[0];

const boolean = (value: unknown): boolean | undefined =>
  typeof value === "boolean" ? value : undefined;
const count = (value: unknown): number | undefined => {
  const text = str(value);
  if (text === undefined || !/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : undefined;
};
function pageCount(start: unknown, end: unknown): number | undefined {
  const first = count(start);
  const last = count(end);
  return first !== undefined && last !== undefined && last >= first ? last - first + 1 : undefined;
}
function pageRange(value: unknown): number | undefined {
  const match = /^(\d+)-(\d+)$/.exec(str(value) ?? "");
  return match === null ? undefined : pageCount(match[1], match[2]);
}
function sourceType(value: unknown, types: Readonly<Record<string, string>>): string | undefined {
  for (const type of Array.isArray(value) ? strings(value) : [str(value)]) {
    if (type !== undefined && Object.hasOwn(types, type)) return types[type];
  }
  return undefined;
}

function entry(position: number, item: unknown, fields: Record<string, unknown>): IngestedEntry {
  const raw = typeof item === "string" ? item : JSON.stringify(item);
  const compact = compactFields(fields);
  return {
    position,
    raw,
    rawHash: hashText(raw),
    fields: compact,
    problems: compact.title === undefined ? ["entry has no title"] : [],
  };
}

type Mapper = (item: unknown, position: number) => IngestedEntry;

const semanticScholar: Mapper = (item, position) => {
  const r = obj(item);
  const ids = obj(r.externalIds);
  const authors = Array.isArray(r.authors)
    ? r.authors.map((a) => str(obj(a).name)).filter((n): n is string => n !== undefined)
    : [];
  return entry(position, item, {
    title: str(r.title),
    authors: authors.length > 0 ? authors : undefined,
    year: str(r.year),
    container: str(r.venue),
    doi: str(ids.DOI),
    arxiv: str(ids.ArXiv),
    // r.url is Semantic Scholar's own page, not the article's: the DOI leads there (ADR-0028).
    abstract: str(r.abstract),
    providerId: str(r.paperId),
    openAccess: boolean(r.isOpenAccess),
    pdfUrl: str(obj(r.openAccessPdf).url),
    citations: count(r.citationCount),
    fieldsOfStudy: strings(r.fieldsOfStudy),
    sourceType: sourceType(r.publicationTypes, {
      JournalArticle: "journal",
      Conference: "conference",
      Book: "book",
      BookSection: "book",
    }),
    pageCount: pageRange(obj(r.journal).pages),
  });
};

const pubmed: Mapper = (item, position) => {
  const r = obj(item);
  const ids = Array.isArray(r.articleids) ? r.articleids.map(obj) : [];
  const idOf = (type: string) => str(ids.find((id) => id.idtype === type)?.value);
  const authors = Array.isArray(r.authors)
    ? r.authors.map((a) => str(obj(a).name)).filter((n): n is string => n !== undefined)
    : [];
  return entry(position, item, {
    title: str(r.title),
    authors: authors.length > 0 ? authors : undefined,
    year: yearIn(r.pubdate),
    container: str(r.fulljournalname) ?? str(r.source),
    doi: idOf("doi"),
    providerId: str(r.uid) ?? idOf("pubmed"),
  });
};

const ieee: Mapper = (item, position) => {
  const r = obj(item);
  const list = obj(r.authors).authors;
  const authors = Array.isArray(list)
    ? list.map((a) => str(obj(a).full_name)).filter((n): n is string => n !== undefined)
    : [];
  return entry(position, item, {
    title: str(r.title),
    authors: authors.length > 0 ? authors : undefined,
    year: str(r.publication_year),
    container: str(r.publication_title),
    doi: str(r.doi),
    url: str(r.html_url),
    abstract: str(r.abstract),
    providerId: str(r.article_number),
    pdfUrl: str(r.pdf_url),
    openAccess: r.access_type === "OPEN_ACCESS" ? true : undefined,
    citations: count(r.citing_paper_count),
    issn: str(r.issn),
    sourceType: sourceType(r.content_type, {
      Journals: "journal",
      Conferences: "conference",
      Books: "book",
    }),
    pageCount: pageCount(r.start_page, r.end_page),
  });
};

const scopus: Mapper = (item, position) => {
  const r = obj(item);
  const creator = str(r["dc:creator"]);
  return entry(position, item, {
    title: str(r["dc:title"]),
    authors: creator === undefined ? undefined : [creator],
    year: yearIn(r["prism:coverDate"]),
    container: str(r["prism:publicationName"]),
    doi: str(r["prism:doi"]),
    providerId: str(r["dc:identifier"]),
    citations: count(r["citedby-count"]),
    openAccess: boolean(r.openaccessFlag),
    issn: str(r["prism:issn"]) ?? str(r["prism:eIssn"]),
    sourceType: sourceType(r["prism:aggregationType"], {
      Journal: "journal",
      "Conference Proceeding": "conference",
      Book: "book",
      "Book Series": "book",
    }),
    pageCount: pageRange(r["prism:pageRange"]),
  });
};

const wos: Mapper = (item, position) => {
  const r = obj(item);
  const source = obj(r.source);
  const list = obj(r.names).authors;
  const authors = Array.isArray(list)
    ? list.map((a) => str(obj(a).displayName)).filter((n): n is string => n !== undefined)
    : [];
  const keywords = strings(obj(r.keywords).authorKeywords);
  return entry(position, item, {
    title: str(r.title),
    authors: authors.length > 0 ? authors : undefined,
    year: str(source.publishYear),
    container: str(source.sourceTitle),
    doi: str(obj(r.identifiers).doi),
    keywords: keywords.length > 0 ? keywords : undefined,
    providerId: str(r.uid),
    citations: count(
      Array.isArray(r.citations)
        ? r.citations.map(obj).find((citation) => citation.db === "WOS")?.count
        : undefined,
    ),
    issn: str(obj(r.identifiers).issn),
    sourceType: sourceType([...strings(r.types), ...strings(r.sourceTypes)], {
      Article: "journal",
      "Proceedings Paper": "conference",
      Book: "book",
    }),
    pageCount: count(obj(source.pages).count),
  });
};

interface Reader {
  readonly items: (value: unknown) => unknown[] | undefined;
  readonly missing: string;
  readonly map: Mapper;
}

const READERS: Readonly<Record<string, Reader>> = {
  semanticscholar: {
    items: (v) => (Array.isArray(obj(v).data) ? (obj(v).data as unknown[]) : undefined),
    missing: "payload has no data array",
    map: semanticScholar,
  },
  pubmed: {
    items: (v) => {
      const result = obj(obj(v).result);
      return Array.isArray(result.uids) ? result.uids.map((uid) => result[String(uid)]) : undefined;
    },
    missing: "payload has no result.uids list",
    map: pubmed,
  },
  ieee: {
    items: (v) => (Array.isArray(obj(v).articles) ? (obj(v).articles as unknown[]) : undefined),
    missing: "payload has no articles array",
    map: ieee,
  },
  scopus: {
    items: (v) => {
      const entries = obj(obj(v)["search-results"]).entry;
      return Array.isArray(entries) ? entries : undefined;
    },
    missing: "payload has no search-results.entry array",
    map: scopus,
  },
  wos: {
    items: (v) => (Array.isArray(obj(v).hits) ? (obj(v).hits as unknown[]) : undefined),
    missing: "payload has no hits array",
    map: wos,
  },
};

/** Entries of a JSON payload from one of the further providers, or why none could be read. */
export function jsonProviderEntries(
  provider: string,
  value: unknown,
): { entries: IngestedEntry[] } | { problem: string } {
  const reader = READERS[provider];
  if (reader === undefined) return { problem: `no reader for provider ${provider}` };
  const items = reader.items(value);
  if (items === undefined) return { problem: reader.missing };
  // An error body such as {"error": ...} or a Scopus entry that only says "Result set was empty" is a problem, not a record.
  const real = items.filter((item) => !("error" in obj(item)));
  return { entries: real.map((item, index) => reader.map(item, index)) };
}

function decode(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function tag(block: string, name: string): string | undefined {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  const value = match?.[1] === undefined ? undefined : decode(match[1]).replace(/\s+/g, " ").trim();
  return value === "" ? undefined : value;
}

function attribute(block: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`).exec(block);
  return match?.[2] === undefined ? undefined : str(decode(match[2]));
}

function tags(block: string, name: string): string[] {
  return [...block.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "g"))]
    .map((match) => str(decode((match[1] as string).replace(/<[^>]+>/g, ""))))
    .filter((value): value is string => value !== undefined);
}

/** Entries of an arXiv Atom feed, or why it is not one. */
export function atomEntries(text: string): { entries: IngestedEntry[] } | { problem: string } {
  if (!/<feed[\s>]/.test(text)) return { problem: "payload is not an Atom feed" };
  const blocks = [...text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1] as string);
  const entries = blocks.map((block, position) => {
    const id = tag(block, "id")?.replace(/^https?:\/\/arxiv\.org\/abs\//, "");
    const authors = [...block.matchAll(/<author>([\s\S]*?)<\/author>/g)]
      .map((m) => tag(m[1] as string, "name"))
      .filter((n): n is string => n !== undefined);
    return entry(position, block.trim(), {
      title: tag(block, "title"),
      authors: authors.length > 0 ? authors : undefined,
      year: yearIn(tag(block, "published")),
      arxiv: id,
      doi: tag(block, "arxiv:doi"),
      abstract: tag(block, "summary"),
      url: tag(block, "id"),
      providerId: id,
      pdfUrl: [...block.matchAll(/<link\s[^>]*>/g)]
        .map((match) => match[0])
        .filter((link) => attribute(link, "title") === "pdf")
        .map((link) => attribute(link, "href"))
        .find((href) => href !== undefined),
      openAccess: true,
      subjects: [
        ...new Set(
          [...block.matchAll(/<category\s[^>]*>/g)]
            .map((match) => attribute(match[0], "term"))
            .filter((term): term is string => term !== undefined),
        ),
      ],
      comments: tag(block, "arxiv:comment"),
      sourceType: "repository",
    });
  });
  return { entries };
}

/** Entries of a PubMed efetch article set (the abstract and keywords esummary lacks), or why none. */
export function pubmedXmlEntries(text: string): { entries: IngestedEntry[] } | { problem: string } {
  if (!/<PubmedArticleSet[\s>]/.test(text)) {
    const error = tag(text, "ERROR");
    return { problem: error ? `NCBI error: ${error}` : "payload is not a PubMed article set" };
  }
  const blocks = [...text.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)].map(
    (m) => m[1] as string,
  );
  const entries = blocks.map((block, position) => {
    const authors = [...block.matchAll(/<Author(?:\s[^>]*)?>([\s\S]*?)<\/Author>/g)]
      .map((m) => {
        const family = tag(m[1] as string, "LastName");
        const given = tag(m[1] as string, "ForeName");
        return family && given
          ? `${family}, ${given}`
          : (family ?? tag(m[1] as string, "CollectiveName"));
      })
      .filter((name): name is string => name !== undefined);
    const abstracts = [
      ...block.matchAll(/<AbstractText(?:\s+Label="([^"]*)")?[^>]*>([\s\S]*?)<\/AbstractText>/g),
    ]
      .map((m) => {
        const body = decode((m[2] as string).replace(/<[^>]+>/g, ""))
          .replace(/\s+/g, " ")
          .trim();
        return m[1] ? `${m[1]}: ${body}` : body;
      })
      .filter((part) => part !== "");
    const keywords = [...block.matchAll(/<Keyword(?:\s[^>]*)?>([\s\S]*?)<\/Keyword>/g)]
      .map((m) => decode((m[1] as string).replace(/<[^>]+>/g, "")).trim())
      .filter((word) => word !== "");
    const doi =
      /<ELocationID[^>]*EIdType="doi"[^>]*>([^<]+)<\/ELocationID>/.exec(block)?.[1] ??
      /<ArticleId[^>]*IdType="doi"[^>]*>([^<]+)<\/ArticleId>/.exec(block)?.[1];
    const pmid = /<PMID[^>]*>(\d+)<\/PMID>/.exec(block)?.[1];
    const title = tag(block, "ArticleTitle");
    return entry(position, block.trim(), {
      title:
        title === undefined
          ? undefined
          : decode(title.replace(/<[^>]+>/g, ""))
              .replace(/\s+/g, " ")
              .trim(),
      authors: authors.length > 0 ? authors : undefined,
      year: yearIn(tag(block, "Year") ?? tag(block, "MedlineDate")),
      container: tag(block, "Title"),
      doi: doi?.trim(),
      abstract: abstracts.length > 0 ? abstracts.join(" ") : undefined,
      keywords: keywords.length > 0 ? keywords : undefined,
      providerId: pmid,
      language: tag(block, "Language"),
      subjects: [...new Set(tags(tag(block, "MeshHeadingList") ?? "", "DescriptorName"))],
      funders: [
        ...new Set(
          [...block.matchAll(/<Grant(?:\s[^>]*)?>([\s\S]*?)<\/Grant>/g)].flatMap((match) =>
            tags(match[1] as string, "Agency"),
          ),
        ),
      ],
      issn: tag(block, "ISSN"),
      retracted: tags(block, "PublicationType").includes("Retracted Publication")
        ? true
        : undefined,
      sourceType: "journal",
      pageCount: pageRange(tag(block, "MedlinePgn")),
      referenceDois: [
        ...(tag(block, "ReferenceList") ?? "").matchAll(/<ArticleId\s[^>]*>[\s\S]*?<\/ArticleId>/g),
      ]
        .filter((match) => attribute(match[0], "IdType") === "doi")
        .map((match) => tag(match[0], "ArticleId"))
        .filter((value): value is string => value !== undefined),
    });
  });
  return { entries };
}
