import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

/**
 * keyword-group.html is the canonical preview of the preferred term editor and loads term-editor.js and the
 * keyword-picker.js it picks with, the same files keywords.html and keyword-review.html load. This test runs
 * those files' own handlers against a small stand-in for the page (no browser, no generated output).
 */
const dir = new URL("../../../docs/design/mockups/", import.meta.url);
const scripts = ["shared-ui.js", "keyword-picker.js", "term-editor.js"].map((file) =>
  readFileSync(new URL(file, dir), "utf8"),
);
const preview = readFileSync(new URL("keyword-group.html", dir), "utf8");

const unescapeHtml = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

class Control {
  value = "";
  checked = false;
  disabled = false;
  hidden = false;
  textContent = "";
  dataset: Record<string, string> = {};
  oninput = () => {};
  onclick = () => {};
  onchange = () => {};
  onsubmit = (_event: { preventDefault(): void }) => {};
  children: Control[] = [];
  text = "";
  private html = "";
  readonly page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  get innerHTML() {
    return this.html;
  }
  set innerHTML(value: string) {
    this.html = value;
    this.text = unescapeHtml(
      value
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    );
    this.children = [
      ...[...value.matchAll(/<label([^>]*)><input type="checkbox" value="([^"]*)"([^>]*)>/g)].map(
        ([, label, form, flags]) => {
          const box = new Control(this.page);
          box.value = unescapeHtml(form!);
          box.checked = flags!.includes("checked");
          box.disabled = flags!.includes("disabled");
          box.dataset.taken = String(label!.includes("is-taken"));
          return box;
        },
      ),
      ...[...value.matchAll(/class="tag-x"[^>]*data-form="([^"]*)"/g)].map(([, form]) => {
        const button = new Control(this.page);
        button.dataset.form = unescapeHtml(form!);
        return button;
      }),
    ];
  }
  focus() {
    if (!this.disabled) this.page.focused = this;
  }
  querySelectorAll() {
    return this.children;
  }
}

class Page {
  focused: Control | undefined;
  keydown: (event: {
    key: string;
    shiftKey?: boolean;
    preventDefault(): void;
    stopPropagation(): void;
  }) => void = () => {};
  readonly name = new Control(this);
  readonly filter = new Control(this);
  readonly cancel = new Control(this);
  /** The corner Close button every modal has (identity.md, Modals). */
  readonly close = new Control(this);
  readonly submit = new Control(this);
  readonly picked = new Control(this);
  readonly pick = new Control(this);
  readonly count = new Control(this);
  readonly title = new Control(this);
  readonly alert = new Control(this);
  readonly form = new Control(this);
  /** The picker mounts into this host and finds its three parts by class and tag, as keyword-picker.js does. */
  readonly host = Object.assign(new Control(this), {
    querySelector: (selector: string): Control | undefined =>
      ({ ".kt-picked": this.picked, input: this.filter, ".kt-pick": this.pick })[selector],
  });
  readonly root = Object.assign(new Control(this), {
    contains: () => false,
    querySelector: (selector: string): Control | undefined =>
      ({
        "#term-name": this.name,
        ".dialog-close": this.close,
        "#term-cancel": this.cancel,
        form: this.form,
        "#term-picker": this.host,
        "#term-title": this.title,
        '[type="submit"]': this.submit,
        "#term-picked-count": this.count,
        '[role="alert"]': this.alert,
      })[selector],
    querySelectorAll: () =>
      [
        this.close,
        this.name,
        ...this.picked.children,
        this.filter,
        ...this.pick.children,
        this.cancel,
        this.submit,
      ].filter((item) => !item.disabled),
  });
  open!: (options: unknown) => void;
  constructor() {
    const page = this;
    const document = {
      body: {
        insertAdjacentHTML() {},
        get lastElementChild() {
          return page.root;
        },
      },
      addEventListener: (type: string, handler: Page["keydown"]) => {
        if (type === "keydown") page.keydown = handler;
      },
      querySelector: () => null,
      get activeElement() {
        return page.focused;
      },
    };
    // As in a browser, the page's globals are the window's: term-editor.js reaches KeywordPicker by its bare name.
    const window: { TermEditor?: { open(options: unknown): void }; [name: string]: unknown } = {
      document,
      setTimeout: (callback: () => void) => callback(),
    };
    window.window = window;
    createContext(window);
    for (const script of scripts) runInContext(script, window);
    this.open = (options) => window.TermEditor!.open(options);
  }
}

const keywords = [
  { form: "finite element method", count: 31 },
  { form: "fem", count: 17 },
  { form: "cohesive zone model", count: 23 },
  { form: "czm", count: 9 },
  { form: "s-n curve", count: 19 },
  { form: "wohler curve", count: 6 },
];
const owners: Record<string, string> = { "finite element method": "FEM", fem: "FEM" };
const options = (extra: Record<string, unknown> = {}) => ({
  title: "New preferred term",
  name: "",
  chosen: [],
  keywords,
  ownerOf: (form: string) => owners[form],
  ...extra,
});

test("the canonical preview loads the shared editor and not the old textarea", () => {
  assert.match(preview, /<script src="shared-ui\.js"><\/script>/);
  assert.match(preview, /<script src="keyword-picker\.js"><\/script>/);
  assert.match(preview, /<script src="term-editor\.js"><\/script>/);
  assert.doesNotMatch(preview, /<textarea/);
  assert.doesNotMatch(preview, /group-words/);
});

test("an empty editor cannot save and says nothing until the person touches the name", () => {
  const page = new Page();
  page.open(options());
  assert.equal(page.root.hidden, false);
  assert.equal(page.title.textContent, "New preferred term");
  assert.equal(page.submit.disabled, true);
  assert.equal(page.alert.hidden, true);
  assert.equal(page.focused, page.name);
  page.name.value = "S–N curve";
  page.name.oninput();
  assert.equal(page.alert.hidden, false);
  assert.equal(page.alert.textContent, "A preferred term needs at least two variants.");
});

test("variants are picked from the keywords, never typed; Save needs a name and two", () => {
  const page = new Page();
  page.open(options());
  const [, , , , sn, wohler] = page.pick.children;
  assert.equal(page.pick.children.length, keywords.length);
  sn!.checked = true;
  sn!.onchange();
  assert.equal(page.count.textContent, 1);
  assert.equal(page.submit.disabled, true);
  wohler!.checked = true;
  wohler!.onchange();
  assert.equal(page.count.textContent, 2);
  assert.equal(page.submit.disabled, true, "still no preferred term");
  page.name.value = "S–N curve";
  page.name.oninput();
  assert.equal(page.submit.disabled, false);
  assert.equal(page.alert.hidden, true);
});

test("keywords another preferred term holds are disabled with their holder; the edited term's own stay pickable", () => {
  const page = new Page();
  page.open(options());
  assert.match(page.pick.innerHTML, /title="Already in FEM"/);
  assert.match(page.pick.text, /finite element method in FEM 31/);
  assert.deepEqual(
    page.pick.children.map((box) => box.disabled),
    [true, true, false, false, false, false],
  );
  page.open(
    options({
      title: "Edit preferred term",
      name: "FEM",
      chosen: ["finite element method", "fem"],
      editing: "FEM",
    }),
  );
  assert.equal(page.title.textContent, "Edit preferred term");
  assert.equal(
    page.pick.children.some((box) => box.disabled),
    false,
  );
  assert.equal(page.submit.disabled, false);
});

test("the filter narrows the list and a chip's remove button takes the variant out", () => {
  const page = new Page();
  page.open(options({ name: "Wöhler", chosen: ["s-n curve", "wohler curve", "czm"] }));
  page.filter.value = "WÖHLER";
  page.filter.oninput();
  assert.deepEqual(
    page.pick.children.map((box) => box.value),
    ["wohler curve"],
  );
  page.filter.value = "nothing";
  page.filter.oninput();
  assert.match(page.pick.text, /No keyword matches\./);
  const remove = page.picked.children.find((button) => button.dataset.form === "czm")!;
  remove.onclick();
  assert.equal(page.count.textContent, 2);
  assert.equal(page.focused, page.filter);
});

test("Save hands the name and the variants to the launcher and closes; the corner Close closes without saving and Escape does not close", () => {
  const page = new Page();
  const saved: unknown[] = [];
  page.open(
    options({
      submit: "Accept",
      name: " variable amplitude loading ",
      chosen: ["s-n curve", "wohler curve"],
      onSave: (result: unknown) => saved.push(result),
    }),
  );
  assert.equal(page.submit.textContent, "Accept");
  page.form.onsubmit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { name: "variable amplitude loading", variants: ["s-n curve", "wohler curve"] },
  ]);
  assert.equal(page.root.hidden, true);
  page.open(options({ onSave: (result: unknown) => saved.push(result) }));
  page.keydown({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(page.root.hidden, false, "Escape does not close a modal");
  page.close.onclick();
  assert.equal(page.root.hidden, true);
  assert.equal(saved.length, 1);
});

test("Tab stays inside the dialog, skipping what is disabled", () => {
  const page = new Page();
  page.open(options());
  const items = page.root.querySelectorAll();
  assert.equal(items.includes(page.submit), false, "Save is disabled while the form is incomplete");
  const first = items[0]!;
  const last = items.at(-1)!;
  last.focus();
  let prevented = 0;
  page.keydown({
    key: "Tab",
    preventDefault: () => {
      prevented++;
    },
    stopPropagation() {},
  });
  assert.equal(prevented, 1);
  assert.equal(page.focused, first);
  page.keydown({ key: "Tab", shiftKey: true, preventDefault() {}, stopPropagation() {} });
  assert.equal(page.focused, last);
});
