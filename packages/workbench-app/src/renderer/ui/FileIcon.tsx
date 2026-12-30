import { Icon, type IconName } from "./Icon";

/** The drawings of Material Icon Theme (MIT), from the files the pages of the design show. */
const DRAWN = import.meta.glob<string>("../../../../../docs/design/mockups/file-icons/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
});
const urlOf = (name: string): string | undefined =>
  DRAWN[`../../../../../docs/design/mockups/file-icons/${name}.svg`];

type Table = readonly (readonly [RegExp, string])[];
const KINDS: Table = [
  [/\.(csv|tsv|xlsx?|ods)$/i, "table"],
  [/\.svg$/i, "svg"],
  [/\.(png|jpe?g|gif|webp|tiff?|bmp)$/i, "image"],
  [/\.pdf$/i, "pdf"],
  [/\.(mp4|webm|ogv|mov)$/i, "video"],
  [/\.(mp3|wav|ogg|oga|m4a|flac)$/i, "audio"],
  [/\.ipynb$/i, "jupyter"],
  [/\.bib$/i, "bibliography"],
  [/\.(tex|sty|cls|bst)$/i, "tex"],
  [/\.py$/i, "python"],
  [/\.(r|rmd)$/i, "r"],
  [/\.jl$/i, "julia"],
  [/\.lean$/i, "lean"],
  [/\.m$/i, "matlab"],
  [/\.(f|f90|f95|for)$/i, "fortran"],
  [/\.(c|h)$/i, "c"],
  [/\.(cpp|cc|cxx|hpp)$/i, "cpp"],
  [/\.(js|mjs|cjs|jsx)$/i, "javascript"],
  [/\.tsx?$/i, "typescript"],
  [/\.html?$/i, "html"],
  [/\.css$/i, "css"],
  [/\.xml$/i, "xml"],
  [/\.jsonl?$/i, "json"],
  [/\.ya?ml$/i, "yaml"],
  [/\.(toml|ini|cfg|conf)$/i, "settings"],
  [/\.(sh|bash|zsh|slurm|sbatch|pbs)$/i, "console"],
  [/\.md$/i, "markdown"],
  [/\.(txt|rst)$/i, "document"],
  [/\.log$/i, "log"],
  [/\.(docx?|odt)$/i, "word"],
  [/\.(fits?|fts|fz|fits\.gz)$/i, "image"],
  [/\.(stl|obj|ply|vtk|vt[upsri]|pdb|ent|pdbqt|pqr|m?cif|mmcif|sdf|mol2?|xyz|gro)$/i, "3d"],
  [/\.(zip|gz|tar|tgz|xz|7z)$/i, "zip"],
  [/\.(h5|hdf5|nc|parquet|db|sqlite)$/i, "database"],
];
const FOLDERS: Table = [
  [/^data$/i, "folder-database"],
  [/^(figures|images|img)$/i, "folder-images"],
  [/^(docs|notes)$/i, "folder-docs"],
  [/^(scripts|src|analysis)$/i, "folder-scripts"],
  [/^libs?$/i, "folder-lib"],
];
/** The kinds of file that only this application has. */
const OWN: readonly (readonly [RegExp, IconName])[] = [
  [/\.chart\.json$/i, "scatter"],
  [/\.canvas$/i, "network"],
  [/\.kqfigure$/i, "columns"],
];
const find = (table: Table, name: string): string | undefined =>
  table.find(([names]) => names.test(name))?.[1];

/** The icon of a file or a folder, by its name. Decorative: the name is beside it. */
export function FileIcon({
  name,
  folder = false,
  open = false,
}: {
  name: string;
  folder?: boolean;
  open?: boolean;
}) {
  const own = folder ? undefined : OWN.find(([names]) => names.test(name))?.[1];
  if (own !== undefined) return <Icon name={own} />;
  const drawn = folder
    ? `${find(FOLDERS, name) ?? "folder"}${open ? "-open" : ""}`
    : (find(KINDS, name) ?? "file");
  return <img className="i file-ico" src={urlOf(drawn)} alt="" />;
}
