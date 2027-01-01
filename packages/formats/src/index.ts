export {
  type Association,
  type ChosenViewer,
  type CompiledGlob,
  chooseViewer,
  compileGlob,
  DEFAULT_VIEWERS,
  viewerFormat,
} from "./associations.js";
export { type PrintedWord, proposeAxes } from "./chart-axes.js";
export { type FoundBox, findBox } from "./chart-box.js";
export { inkIn, mainColours, pickedColour } from "./chart-colours.js";
export {
  type AxisProblem,
  type Chart,
  type ChartAxis,
  type ChartKind,
  type ChartPart,
  type ChartPoint,
  type ChartScale,
  type ChartSeries,
  type ChartValue,
  type ColourAt,
  type ColourScale,
  chartCsv,
  chartDate,
  chartNumber,
  chartValue,
  footOf,
  hasBars,
  type KnownValue,
  type Place,
  pointValue,
  type ReadAxis,
  type ReadChart,
  readAxes,
  readAxis,
  readChart,
  straightener,
  thirdOf,
  valuesOf,
  written,
} from "./chart-data.js";
export {
  type DrawnChart,
  type DrawnShape,
  type DrawnWord,
  drawnChart,
  drawnPanels,
} from "./chart-drawn.js";
export {
  CHART_SUFFIX,
  type ChartFigure,
  type ChartFile,
  type ChartFileSeries,
  type ChartSource,
  chartColumns,
  chartOrigin,
  chartTable,
  chartTablePath,
  figureOf,
  isChartFile,
  parseChart,
  serializeChart,
  validateChart,
} from "./chart-file.js";
export {
  type Area,
  type Colour,
  type Found,
  type FoundPoint,
  findBand,
  findBars,
  findErrorBar,
  findIntervals,
  findLine,
  findMarks,
  findPieces,
  type Pixels,
} from "./chart-find.js";
export { axisLine } from "./chart-frame.js";
export {
  cellsOf,
  colourAt,
  findMap,
  type MapGrid,
  mapColours,
  type ReadScale,
  readScale,
  scaleColours,
  scaleWay,
} from "./chart-map.js";
export { unrolled } from "./chart-polar.js";
export {
  CHART_KINDS,
  CHART_SCALES,
  type ChartReading,
  chartReading,
  type ReadingAxis,
} from "./chart-reading.js";
export {
  asRead,
  canLie,
  lies,
  pointBack,
  turnedArea,
  turnedBack,
  turnedPixels,
  turnedPlace,
  turnedPoint,
} from "./chart-side.js";
export {
  type ChartFit,
  type ChartTrace,
  curveOf,
  FIT_FORMS,
  type FitForm,
  fitLatex,
  fitPython,
  fitTrace,
  type Measured,
  measure,
  type Tightened,
  tighten,
  tightenedBy,
  tracePoints,
} from "./chart-trace.js";
export { CODE_FILES, isCodeFile } from "./code-files.js";
export {
  type CrateFile,
  type CratePart,
  type CrateReading,
  type CrateStep,
  isCrateFile,
  parseCrate,
} from "./crate-file.js";
export {
  type ColumnKind,
  type ColumnProfile,
  describeColumns,
  parseCsv,
} from "./csv.js";
export {
  applyCellEdits,
  type CellEdit,
  type CsvCell,
  type CsvDocument,
  type CsvLine,
  changeDelimiter,
  deleteColumn,
  deleteColumns,
  deleteRow,
  deleteRows,
  duplicateColumn,
  duplicateRow,
  encodeCsvCell,
  insertColumn,
  insertRow,
  insertRows,
  moveColumn,
  moveRow,
  parseCsvDocument,
  removeDuplicateRows,
  reorderRows,
  serializeCsvDocument,
  sniffDelimiter,
  trimWhitespace,
} from "./csv-document.js";
export {
  decodeText,
  encodeText,
  missingIn,
  TEXT_ENCODINGS,
  type TextEncoding,
} from "./encoding.js";
export { decodeEntities } from "./entities.js";
export {
  FIGURE_DPI,
  FIGURE_FOLDER,
  FIGURE_SIZES,
  FIGURE_SUFFIX,
  type FigureFile,
  type FigurePanel,
  type FigureRow,
  type FigureSizes,
  figureOutput,
  isFigureFile,
  isPanelPicture,
  LETTER_STYLES,
  type LetterStyle,
  letterOf,
  MAX_PANELS,
  newFigure,
  panelsOf,
  parseFigure,
  serializeFigure,
  sizesProblem,
  validateFigure,
} from "./figure-file.js";
export {
  type FigureLayout,
  layoutFigure,
  type MeasuredPanel,
  measureFigure,
  mmOfPoints,
  type PanelPicture,
  type PlacedPanel,
  pixelsOf,
} from "./figure-layout.js";
export {
  candidatesOf,
  delimiterOf,
  extensionOf,
  FORMAT_IDS,
  type FormatId,
  formatOf,
  isTextFormat,
  type JsonValidator,
  type JsonValidators,
  mediaTypeOf,
  SNIFF_BYTES,
  sniff,
  validateContent,
} from "./formats.js";
export { markdownOfHtml } from "./html-markdown.js";
export { bibliographyPlace, type MissingBibliography } from "./latex-bibliography.js";
export { LatexCounters, turnsOf } from "./latex-counters.js";
export { definitionsOf } from "./latex-definitions.js";
export {
  abstractOf,
  argumentsOf,
  bodyOf,
  bracedAt,
  countWords,
  type DocumentPlace,
  type EnvironmentSpan,
  environmentsOf,
  joinDocument,
  type LatexDocument,
  proseOf,
  type SectionSpan,
  type Span,
  sectionsOf,
} from "./latex-document.js";
export { FLOATS } from "./latex-floats.js";
export {
  GRAMMAR_COMMANDS,
  GRAMMAR_ENVIRONMENTS,
  type GrammarCommandAction,
} from "./latex-grammar.js";
export { graphicFolders } from "./latex-graphics.js";
export {
  INVARIANT_KINDS,
  type InvariantChange,
  type InvariantKind,
  invariantChanges,
  type Translated,
} from "./latex-invariants.js";
export {
  type Float,
  type LabelKind,
  type LabelUse,
  labelledText,
  type NameUse,
  sameEquation,
  scanFloats,
  scanLabels,
  statementsOf,
} from "./latex-labels.js";
export { declaredLanguage, languageCode } from "./latex-language.js";
export {
  type CiteUse,
  DEFINITIONS_INPUT,
  definitionsPlace,
  FIGURE_WIDTH,
  hasDocument,
  type InputUse,
  type Insertion,
  inputsDefinitions,
  KQ_MACROS,
  type KqMacroName,
  type KqUse,
  type LatexScan,
  lineForBlock,
  type MalformedKqUse,
  maskHidden,
  openCitation,
  openKqMacro,
  scanLatex,
  shownBeside,
  type ValueBeside,
  withoutComments,
  writeInsertion,
  writeMacro,
  writtenValueEnd,
} from "./latex-macros.js";
export { withNumbers, withPlainColumns } from "./latex-numbered.js";
export {
  headingsOf,
  type OutlineItem,
  type OwnHeadings,
  outlineOf,
  ownHeadings,
  titleOf,
} from "./latex-outline.js";
export {
  citedIn,
  type Look,
  type Names,
  NO_NAMES,
  type Part,
  type Piece,
  partsOf,
  piecesOf,
} from "./latex-reading.js";
export { latexLetters, readableLatex } from "./latex-text.js";
export { leanNameBefore } from "./lean-name.js";
export { sameLanguage } from "./number-conventions.js";
export { displayIdOf, placeOutput, settleText, stored } from "./outputs.js";
export { type EquationPlace, equationsOfPage } from "./pdf-equations.js";
export {
  isFormula,
  latexOfPrinted,
  type MathReading,
  type PrintedRule,
  type PrintedText,
  type PrintedUpright,
} from "./pdf-math.js";
export {
  areaOf,
  type Matrix,
  matrixOf,
  overlap,
  type PageArea,
  times,
  UNIT,
} from "./pdf-matrix.js";
export { textOfGlyph } from "./pdf-sign.js";
export {
  joinedTable,
  type PrintedTable,
  type TableSpan,
  tableOfPrinted,
} from "./pdf-table.js";
export {
  type DrawnPage,
  joinLines,
  lineBreak,
  type PageReadings,
  PdfSigns,
  type PdfTextItem,
  type TextOperations,
  wordsPrinted,
} from "./pdf-text.js";
export { NEAR, type PageEdges, printedPage, toRoman } from "./printed-page.js";
export { type Passage, type PassagePlace, passagesIn } from "./printed-passage.js";
export type { PrintedSource } from "./printed-source.js";
export {
  onlyIn,
  replaceInText,
  replacementFor,
  type SearchHit,
  searchLines,
  searchPattern,
  type TextSearch,
  withOpenTexts,
} from "./search.js";
export {
  type Beside,
  besideOf,
  besideWords,
  type Spread,
  texUnit,
  unitApart,
  unitOf,
} from "./table-beside.js";
export {
  type ComparedCell,
  type ComparedRow,
  type ComparedTable,
  compareTables,
  numberColumns,
} from "./table-compare.js";
export {
  parseTable,
  serializeTable,
  TABLE_SUFFIX,
  type TableFile,
  tableCells,
  tableCsv,
  tableProblem,
} from "./table-file.js";
export { decimalsOf, isTableNumber, shownNumber, withDecimals } from "./table-number.js";
export { texEscape } from "./tex-text.js";
export {
  anchorOf,
  findPlace,
  placesIn,
  type TextAnchor,
  type TextPlace,
} from "./text-anchor.js";
export {
  type ChangedRun,
  changedRuns,
  changesBetween,
  offsetWith,
  offsetWithout,
  placeOfReplacement,
  replacementOf,
  type TextEdit,
  type TextReplacement,
  withEdits,
} from "./text-changes.js";
export {
  parseVocabularyFile,
  type VocabularyFile,
  VocabularyFileError,
  type VocabularySubject,
} from "./vocabulary-file.js";
