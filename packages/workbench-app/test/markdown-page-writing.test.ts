/** What a person does on the page of a Markdown file, and what the file says after it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { undo } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import {
  type Command,
  EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { addressesIn } from "../src/renderer/viewers/markdown/page/as-markdown.ts";
import {
  addBlock,
  addTable,
  afterPiece,
  firstWords,
  pagePlugins,
  setStyle,
} from "../src/renderer/viewers/markdown/page/commands.ts";
import {
  changedPage,
  docOfPage,
  readPage,
  textOfPage,
  withEnds,
} from "../src/renderer/viewers/markdown/page/page-text.ts";
import { pageSchema } from "../src/renderer/viewers/markdown/page/schema.ts";

const { nodes } = pageSchema;

/** The page without its window: what `PageEditor` does with each change. */
class Page {
  file: string;
  page: ReturnType<typeof readPage>;
  state: EditorState;
  readonly #known;
  constructor(file: string) {
    this.file = file;
    this.page = readPage(file);
    this.#known = this.page.blocks;
    const doc = docOfPage(this.page);
    this.state = EditorState.create({
      doc,
      selection: firstWords(doc),
      plugins: pagePlugins(
        () => true,
        () => "",
        () => this.page.names,
      ),
    });
  }
  readonly dispatch = (tr: Transaction) => {
    const before = this.state.doc;
    this.state = this.state.apply(tr);
    if (this.state.doc === before) return;
    this.page = changedPage(this.page, this.state.doc, this.#known);
    this.file = withEnds(this.file, textOfPage(this.page));
  };
  run(command: Command): this {
    assert.equal(command(this.state, this.dispatch), true);
    return this;
  }
  /** The caret after some words. */
  after(words: string): this {
    let found = -1;
    this.state.doc.descendants((node, pos) => {
      const at = node.isText ? (node.text ?? "").indexOf(words) : -1;
      if (found < 0 && at >= 0) found = pos + at + words.length;
    });
    assert.ok(found >= 0, `no "${words}"`);
    this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, found)));
    return this;
  }
  /** Letters one by one, as they come from the keys. */
  type(words: string): this {
    for (const letter of words) {
      const { from, to } = this.state.selection;
      const view = { state: this.state, dispatch: this.dispatch, composing: false };
      if (afterPiece(letter)(this.state, this.dispatch)) continue;
      const taken = this.state.plugins.some((plugin) =>
        plugin.props.handleTextInput?.call(
          plugin,
          view as unknown as EditorView,
          from,
          to,
          letter,
          () => this.state.tr,
        ),
      );
      if (!taken) this.dispatch(this.state.tr.insertText(letter));
    }
    return this;
  }
  key(name: string): this {
    const own = this;
    const [key = "", shift] = name.split("-").reverse();
    const event = { key, keyCode: 0, ctrlKey: false, altKey: false, metaKey: false };
    const view = {
      get state() {
        return own.state;
      },
      dispatch: this.dispatch,
      composing: false,
      endOfTextblock: () => false,
    };
    const taken = this.state.plugins.some((plugin) =>
      plugin.props.handleKeyDown?.call(
        plugin,
        view as unknown as EditorView,
        { ...event, shiftKey: shift === "Shift" } as KeyboardEvent,
      ),
    );
    assert.ok(taken, `nothing is done with ${name}`);
    return this;
  }
}
/** What the file says is what the page has. */
const isRead = ({ file, state }: Page) =>
  assert.deepEqual(docOfPage(readPage(file)).toJSON(), state.doc.toJSON());

test("a letter never takes out what is before the words or was just put in", () => {
  const front = new Page("---\ntitle: x\n---\n\ntext\n");
  assert.equal(front.type("a").file, "---\ntitle: x\n---\n\natext\n");
  const formula = new Page("one\n");
  formula.after("one").run(addBlock(nodes.piece.create({ source: "$$\nE=mc^2\n$$" })));
  assert.equal(formula.type("two").file, "one\n\n$$\nE=mc^2\n$$\n\ntwo\n");
  const only = new Page("---\ntitle: x\n---\n");
  assert.ok(only.state.selection instanceof NodeSelection);
  assert.equal(only.type("ab").file, "---\ntitle: x\n---\n\nab\n");
  const table = new Page("---\ntitle: x\n---\n").run(addTable);
  assert.match(table.file, /^---\ntitle: x\n---\n\n\| \| \| \|\n/);
  const last = new Page("a\n\n***\n");
  last.dispatch(last.state.tr.setSelection(NodeSelection.create(last.state.doc, 3)));
  assert.equal(last.key("ArrowDown").type("b").file, "a\n\n***\n\nb\n");
});

test("an address that is written is a link in the file, and stays one while it changes", () => {
  const page = new Page("one\n").after("one");
  page.type(" see https://example.org/a_b and www.x.org, mail a@b.org.");
  assert.equal(page.file, "one see https://example.org/a_b and www.x.org, mail a@b.org.\n");
  isRead(page);
  page.after("example").type("X");
  assert.equal(page.file, "one see https://exampleX.org/a_b and www.x.org, mail a@b.org.\n");
  isRead(page);
  const list = new Page("- one\n- two\n").after("one").type(" http://x.org/1");
  assert.equal(list.file, "- one http://x.org/1\n- two\n");
  isRead(list);
  assert.deepEqual(addressesIn("no address: a.b, 3@"), []);
  // One that has its own words keeps them.
  const words = new Page("[https://a.org](https://b.org) x\n").after("x").type("y");
  assert.equal(words.file, "[https://a.org](https://b.org) xy\n");
});

test("what the file gives a name to is cited by writing it, and a text that is pasted knows those names", () => {
  const file = "Text\n\n[^1]: A note.\n\n[smith]: https://x.org\n";
  const page = new Page(file).after("Text").type(" as [^1] and [the paper][smith] or [w](a.md).");
  assert.equal(
    page.file,
    file.replace("Text", "Text as [^1] and [the paper][smith] or [w](a.md)."),
  );
  isRead(page);
  assert.equal(
    new Page(file).after("Text").type(" [^2] a[1][2]").file,
    file.replace("Text", "Text \\[^2] a\\[1]\\[2]"),
  );
  const pasted = readPage("see [^1] and [the paper][smith]", { outer: page.page.names });
  assert.equal(pasted.blocks.length, 1);
  assert.equal(textOfPage(pasted), "see [^1] and [the paper][smith]");
  assert.equal(pasted.blocks[0]?.node.lastChild?.marks[0]?.attrs.href, "https://x.org");
});

test("what a cell or a heading holds is one line, and a bar in a formula does not end its cell", () => {
  const table = new Page("| a | b |\n|---|---|\n| x | y |\n").after("x").type(" $P(A|B)$ [[n|m]]");
  assert.equal(table.file, "| a | b |\n|---|---|\n| x $P(A\\vert B)$ [[n\\|m]] | y |\n");
  isRead(table);
  const cell = new Page("| a | b |\n|---|---|\n| x | y |\n").after("x");
  cell.dispatch(cell.state.tr.replaceSelectionWith(nodes.hard_break.create()));
  assert.equal(cell.type("z").file, "| a | b |\n|---|---|\n| x<br>z | y |\n");
  isRead(cell);
  const heading = new Page("### Title\n").after("Title").key("Shift-Enter").type("here");
  assert.equal(heading.file, "### Title<br>here\n");
  isRead(heading);
  const wrapped = new Page("one two\nthree four\n").run(setStyle("h3"));
  assert.equal(wrapped.file, "### one two three four\n");
});

test("the blocks around a change are apart as they were, and undoing gives the file back", () => {
  const tight = "# H\ntext more\n- l\n";
  const page = new Page(tight).after("more").key("Enter").type("new");
  assert.equal(page.file, "# H\ntext more\n\nnew\n- l\n");
  while (undo(page.state, page.dispatch));
  assert.equal(page.file, tight);
  const wide = "a\n\n\n\nb\n\n\nc\n";
  const gone = new Page(wide).after("b");
  const { $from } = gone.state.selection;
  gone.dispatch(gone.state.tr.delete($from.before(), $from.after()));
  assert.equal(gone.file, "a\n\n\nc\n");
  gone.run(undo);
  assert.equal(gone.file, wide);
  const empty = new Page("one\n\ntwo\n").after("one");
  empty.dispatch(empty.state.tr.delete(1, 4));
  assert.equal(empty.file, "two\n");
  // A paragraph right under another is the same paragraph.
  const list = new Page("text\n- l\n");
  const second = list.state.doc.child(1);
  const at = list.state.doc.child(0).nodeSize;
  list.dispatch(
    list.state.tr.replaceWith(
      at,
      at + second.nodeSize,
      nodes.paragraph.create(null, pageSchema.text("p")),
    ),
  );
  assert.equal(list.file, "text\n\np\n");
});

test("two lines across the page do not make its words the data of the file", () => {
  const page = new Page("one\n\ntext\n\nthree\n");
  const line = (tr: Transaction, doc: Node, index: number) => {
    const from = doc.children.slice(0, index).reduce((sum, one) => sum + one.nodeSize, 0);
    return tr.replaceWith(from, from + doc.child(index).nodeSize, nodes.rule.create());
  };
  page.dispatch(line(page.state.tr, page.state.doc, 0));
  page.dispatch(line(page.state.tr, page.state.doc, 2));
  assert.equal(page.file, "***\n\ntext\n\n---\n");
  isRead(page);
});

test("the ends of line are those of the file, also when its last line changes", () => {
  const more = new Page("one\r\n\r\ntwo").after("two").key("Enter").type("three");
  assert.equal(more.file, "one\r\n\r\ntwo\r\n\r\nthree");
  const less = new Page("one\r\n\r\ntwo").after("two");
  less.dispatch(less.state.tr.delete(5, 10));
  assert.equal(less.file, "one");
});

test("a break of line at the end of a paragraph is not written until something follows it", () => {
  const page = new Page("text\n\nmore\n").after("text").key("Shift-Enter");
  assert.equal(page.file, "text\n\nmore\n");
  assert.equal(new Page("a\n").after("a").type(" ").file, "a\n");
  assert.equal(page.type("b").file, "text\\\nb\n\nmore\n");
});

test("a letter in a long table changes its row and nothing else", () => {
  const rows = Array.from({ length: 3000 }, (_, at) => `| ${at} |   ${at * 2} | x  |`);
  const page = new Page(["| a | b | c |", "|:--|--:|---|", ...rows, ""].join("\n"));
  page.after("2999").type("!");
  const start = performance.now();
  page.type("!");
  const took = performance.now() - start;
  assert.ok(
    page.file ===
      ["| a | b | c |", "|:--|--:|---|", ...rows, ""]
        .join("\n")
        .replace("| 2999 |   5998 | x  |", "| 2999!! | 5998 | x |"),
  );
  assert.ok(took < 500, `${took} ms`);
});
