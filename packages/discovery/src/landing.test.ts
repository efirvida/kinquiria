import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readLandingPage } from "./landing.js";

const BASE = "https://journal.example/articles/11/2053/2026/";

describe("reading a landing page by published conventions (ADR-0028)", () => {
  it("finds citation_pdf_url whatever the attribute order, and resolves relative addresses", () => {
    const page = readLandingPage(
      `<meta content="https://journal.example/a.pdf" name="citation_pdf_url"><meta name='citation_xml_url' content='/a.xml'>`,
      BASE,
    );
    assert.deepEqual(page.pdf, ["https://journal.example/a.pdf"]);
    assert.deepEqual(page.xml, ["https://journal.example/a.xml"]);
    assert.equal(page.redirect, undefined);
  });

  it("reads bepress, Dublin Core, link alternate and JSON-LD", () => {
    const page = readLandingPage(
      `<meta name="bepress_citation_pdf_url" content="b.pdf">
       <meta name="DC.identifier" content="https://repo.example/c.pdf">
       <link rel="alternate" type="application/pdf" href="/d.pdf">
       <script type="application/ld+json">{"@type":"ScholarlyArticle","encoding":{"encodingFormat":"application/pdf","contentUrl":"https://cdn.example/e.pdf"}}</script>`,
      BASE,
    );
    assert.deepEqual(page.pdf, [
      `${BASE}b.pdf`,
      "https://repo.example/c.pdf",
      "https://journal.example/d.pdf",
      "https://cdn.example/e.pdf",
    ]);
  });

  it("follows Elsevier's redirect page by its redirectURL, entities decoded", () => {
    const html = `<html><head><title>Redirecting</title>
      <meta HTTP-EQUIV="REFRESH" content="2; url='/retrieve/articleSelectSinglePerm?Redirect=https%3A%2F%2Fwww.sciencedirect.com%2Fscience%2Farticle%2Fpii%2FS0196890423002297&amp;key=abc'"/>
      <input type="hidden" name="redirectURL" value="https%3A%2F%2Fwww.sciencedirect.com%2Fscience%2Farticle%2Fpii%2FS0196890423002297" id="redirectURL"/></head></html>`;
    const page = readLandingPage(
      html,
      "https://linkinghub.elsevier.com/retrieve/pii/S0196890423002297",
    );
    assert.equal(
      page.redirect,
      "https://linkinghub.elsevier.com/retrieve/articleSelectSinglePerm?Redirect=https%3A%2F%2Fwww.sciencedirect.com%2Fscience%2Farticle%2Fpii%2FS0196890423002297&key=abc",
    );
  });

  it("follows a script that assigns the location", () => {
    const page = readLandingPage(
      `<script>window.location.replace("/article/full");</script>`,
      BASE,
    );
    assert.equal(page.redirect, "https://journal.example/article/full");
  });

  it("an anti-bot check or an access-denied page is blocked, never a redirect to chase", () => {
    assert.match(
      readLandingPage(
        `<title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/x.js"></script>`,
        BASE,
      ).blocked ?? "",
      /anti-bot/,
    );
    // What Springer Nature and BMC serve in place of a PDF, by Fastly.
    assert.match(
      readLandingPage(`<html><head><title>Client Challenge</title></head></html>`, BASE).blocked ??
        "",
      /anti-bot/,
    );
    assert.match(
      readLandingPage(`<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD></HTML>`, BASE).blocked ?? "",
      /access check/,
    );
    assert.match(readLandingPage(`<div class="g-recaptcha"></div>`, BASE).blocked ?? "", /captcha/);
  });

  it("Cloudflare's bot beacon on an ordinary page is no check; its challenge page is", () => {
    const beacon = `<html><head><title>Wake steering</title></head><body>${"article text ".repeat(4000)}<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html>`;
    assert.equal(readLandingPage(beacon, BASE).blocked, undefined);
    assert.match(
      readLandingPage(`<script>window._cf_chl_opt={cvId:'3'}</script>`, BASE).blocked ?? "",
      /Cloudflare/,
    );
    // A captcha widget on a large page is a form, not a check.
    assert.equal(
      readLandingPage(`<div class="g-recaptcha"></div>${"x".repeat(40_000)}`, BASE).blocked,
      undefined,
    );
  });

  it("a page with its own PDF is the article page, not a redirect or a block", () => {
    const page = readLandingPage(
      `<meta name="citation_pdf_url" content="a.pdf"><script>if (x) location.href = "/elsewhere";</script><div class="g-recaptcha"></div>`,
      BASE,
    );
    assert.deepEqual(page.pdf, [`${BASE}a.pdf`]);
    assert.equal(page.redirect, undefined);
    assert.equal(page.blocked, undefined);
  });

  it("reads an address whose signs are written by their name or their number", () => {
    const page = readLandingPage(
      `<meta name="citation_pdf_url" content="/r&#233;sum&#xE9;.pdf?a=1&#38;b=2">`,
      BASE,
    );
    assert.deepEqual(page.pdf, [new URL("/résumé.pdf?a=1&b=2", BASE).href]);
  });

  it("ignores non-http addresses and malformed JSON-LD", () => {
    const page = readLandingPage(
      `<meta name="citation_pdf_url" content="javascript:alert(1)"><script type="application/ld+json">{oops</script>`,
      BASE,
    );
    assert.deepEqual(page.pdf, []);
  });
});
