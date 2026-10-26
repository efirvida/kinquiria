import { Icon } from "../../ui/Icon";
import type { NbOutput } from "./types";

const ESCAPE = String.fromCharCode(27);
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*[A-Za-z]`, "g");
/** A traceback arrives with terminal colour codes; the text is what the person reads. */
const plain = (text: string) => text.replace(ANSI, "");

const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** What a result or a display holds, in the order this build can show it: an image, text, HTML as source text. */
function Bundle({ data }: { data: Readonly<Record<string, unknown>> }) {
  const png = joined(data["image/png"])?.replace(/\s+/g, "");
  const text = joined(data["text/plain"]);
  const html = joined(data["text/html"]);
  if (png !== undefined && BASE64.test(png))
    return (
      <img className="nb-image" src={`data:image/png;base64,${png}`} alt={text ?? "Output image"} />
    );
  if (text !== undefined)
    return (
      <>
        <pre className="out-text">{text}</pre>
        {html !== undefined && (
          <p className="meta nb-note">An HTML form of this output is not rendered in this build.</p>
        )}
      </>
    );
  if (html !== undefined)
    return (
      <>
        <pre className="out-text">{html}</pre>
        <p className="meta nb-note">HTML output is shown as source text, not rendered.</p>
      </>
    );
  const kinds = Object.keys(data);
  return (
    <p className="meta nb-note">
      This output is{" "}
      {kinds.length === 0 ? "empty" : `of a kind this build does not show (${kinds.join(", ")})`}.
    </p>
  );
}

function One({ output }: { output: NbOutput }) {
  switch (output.output_type) {
    case "stream":
      return output.name === "stderr" ? (
        <>
          <p className="meta nb-note">stderr</p>
          <pre className="out-text nb-stderr">{joined(output.text) ?? ""}</pre>
        </>
      ) : (
        <pre className="out-text">{joined(output.text) ?? ""}</pre>
      );
    case "error":
      return (
        <div className="nb-error">
          <p className="nb-error-head">
            <Icon name="alert" />
            <strong>{output.ename}</strong>: {output.evalue}
          </p>
          <pre className="nb-traceback">{plain(output.traceback.join("\n"))}</pre>
        </div>
      );
    default:
      return <Bundle data={output.data} />;
  }
}

/** A cell's outputs. Nothing here is ever inserted as markup: text is text and an image is an `<img>`. */
export function Outputs({ outputs, cell }: { outputs: readonly NbOutput[]; cell: number }) {
  if (outputs.length === 0) return null;
  return (
    <fieldset className="out" aria-label={`Output of cell ${cell}`}>
      {outputs.map((output, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: outputs have no identity of their own; they only ever append or clear
        <One key={index} output={output} />
      ))}
    </fieldset>
  );
}
