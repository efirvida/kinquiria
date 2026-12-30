# ADR-0082 — The data behind a chart are read from its drawing

**Date:** 2026-12-24
**Status:** Accepted as a starting point. The maintainer asked for the tool on 2026-12-24; the decisions below are a draft and are open to change once it is used.
**Implementation:** partly built (2026-12-24, note at the end). Mockup: `docs/design/mockups/chart-data.html`.
**Extends:** [ADR-0004](0004-local-first-scientific-extraction.md) (native tables versus charts), [ADR-0056](0056-pdf-reader-and-annotations.md) (the figure and its bar)
**Related:** [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md), [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md), [ADR-0073](0073-analysis-scripts-beside-notebooks.md)

## Context

The authors of a paper often publish a chart and not its data. To compare a result with theirs, a person needs the numbers. ADR-0004 fixed what such numbers are (estimates, with their calibration kept) and it was done once with a script (October 2026, one line chart of a published paper read from its picture): 0.40 pixels of calibration error at most, and points within 0.0052 m on an axis of 2 m. Where two marks lay one on the other a point was lost, so the comparison with the paper's own table at the end of the curve was inconclusive. Nothing said how a person does it.

Two facts shape the design:

- Many charts of papers are **drawings** inside the PDF, not pictures. Their lines and marks have coordinates, more exact than any pixel.
- Published tests of vision models on scientific charts find them well below people, and worse on charts with many points ([ChartMuseum](https://arxiv.org/html/2505.13444v3), [long chart extraction](https://arxiv.org/pdf/2611.35166)). They are good at words: which axis is logarithmic, what the legend says.

## Decision

1. **The numbers come from the geometry of the chart, never from a model.** A point is a place on the picture turned into values by the axes. A model may say what kind of chart it is, what the axes read and what each series is called; it never gives a value of a point. What it says waits, marked as its suggestion, until a person accepts it.
2. **It starts from a figure**: *Extract data…* in the bar of a figure in the reader, or in the menu of an image in Files. It opens as a tab, because it is work and not a question: the picture with its marks at the left, and three steps in the dock: **Axes, Series, Data**.
3. **Axes.** Two known values on each axis are the least; more are taken, and then the error that is left is shown. An axis is **linear, logarithmic (base 10, 2 or e), of dates, or of categories**; a second y axis is another axis, chosen by each series. Four points instead of a rectangle straighten a turned or skewed scan. When the numbers beside the axes can be read as text, they are proposed.
4. **Kinds of chart.** Lines, points, bars (upright, lying, grouped, stacked), histograms, error bars and bands, box plots, polar, ternary, and maps of colour with their scale. They are built in this order; the first unit has lines, points, bars and error bars. One picture with several panels is several charts.
5. **Series, by hand or found.** By hand, each click is a point, with a magnifier beside the pointer and the arrow keys to move it by a pixel. *Find the points* follows a line or finds the marks of one colour, inside the plot area, and all of what it finds can be moved, added to or deleted. When the chart is a drawing in the PDF, its own lines are offered first ("drawn in the PDF: exact to its line").
6. **What is not seen is not made up.** Where a line is hidden or two marks lie on each other there is a gap, and it is said. Nothing is filled in or extended beyond the axes.
7. **Every value has its uncertainty**, from the pixel, how well the known values of the axes are placed and agree, and the thickness of the line; on a logarithmic axis it is relative, and the table says so. It is told apart from the error bars the authors drew, which are data.
8. **A check anybody can read:** the points are drawn again over the picture. If they do not lie on it, the axes or the points are wrong.
9. **What is saved.** One CSV for each chart, in `data/charts/`, one row for each point: `series, x, y, x_uncertainty, y_uncertainty`, the columns of its kind (`y_low, y_high` for error bars), and `estimated_from`, which names the figure and its source. It is a column and not a line of comment, so that any program reads the file without being told. Beside it, `<name>.chart.json` keeps the source and its hash, the page and the box, the picture, the axes, how each point was made (by hand, found, moved) and what a model proposed. Opening it goes on where it was left. The same picture and the same marks give the same CSV.
10. **It is an estimate wherever it goes.** Each row of the CSV says what figure it is from. In a manuscript it is put in as a table or a value with "read from Figure 5 of [the source]", and the source is cited with it. A claim that uses it is marked as resting on estimated data, and can never say it is the authors' data.
11. **The picture goes to a model only when a person asks**, once for each picture, and says which provider gets it (ADR-0004, step 5). Everything else is done on the computer.

## Alternatives

- **Ask a model for the table.** Quick and convincing, and wrong in a way that is hard to see. Refused by decision 1.
- **Embed WebPlotDigitizer.** It does much of this and is the reference for the way of working. It is under the AGPL, and this application is MIT; no code is taken from it.
- **A script in Python with OpenCV.** Needs an environment before the first point. The geometry is small, and runs in the application.
- **A dialog over the reader**, as first drawn. There is no room for the picture and the table, and closing it by mistake loses the work.

## Consequences

- The dialog `#extract-chart` of `reader.html` gives way to the tab.
- The first unit is measured against charts whose data are known, linear and logarithmic, and the results are written down as they come, as in that case.
- Extracting a **table** or an **equation** is another task (ADR-0004): their contents are printed, not estimated.

## Implementation note, 2026-12-24

The first unit is built: points, lines and bars, on linear, logarithmic, date and category axes, from a figure of the reader or from an image of the project.

- **A printed number says the value and not the place.** The middle of "10³" is not over its mark: on a sample chart, reading it so moved every value by 2.9 % while the table said 0.7 %. Each number is therefore put on the mark of the axis beside it, and a number whose mark is not seen carries a larger uncertainty. The placing of the known values counts in the uncertainty of every point.
- **Of three known values that do not agree, any can be the wrong one.** The last that was added is the one that is said; from four on, it is the one that the others contradict.
- The agent's reading is built: with a permission that shows the picture and who gets it, it says the kind, the axes and the names, and a person takes it or not. The ends of an axis that it reads still have to be placed on the picture.
- A figure drawn with lines, or stored in strips, is framed by the reader as one figure, so that *Extract data…* is there.
- **A chart that is a drawing of the PDF gives its own places** (decision 5). Marks are taken by their middles, curves by their corners, bars by their free end, error bars with the mark they pass through; a series is told by its colour, its strokes and the size of its mark, and named by the sample of it in the legend. They are there when the chart opens, on the picture, and the person looks at the axes first. On five charts drawn by matplotlib from known data, every place was right to a thousandth of a pixel. In a thesis and a paper something was taken from 96 drawings. About 60 of them were looked at with the points over the picture: the points lie on the lines and marks, and most series have the name of their legend. Some still lack a series or have a wrong name, so it is a start that a person looks at.
- What is not told apart is left out: surfaces in three dimensions, more than twelve series, and lines that turn back. A curve with more than 400 corners keeps one of every few.
- **"Put in the manuscript…"** (decision 10) keeps the table as a paper prints it (the names of the axes over the columns, ± beside each value) with the kept outputs of the project, makes a `table` reference whose anchor names the chart file, and opens the main manuscript with the window "Insert a table" on it. The caption says "read from Figure 5 of" and cites the source, or names it when no library of the project has it. The same table again is the same reference; a chart that changed makes another one. A caret in the preamble or after the document is moved to the end of the text, before its references. More than 40 points are refused in words, as any table that a page does not take.
- A claim marked as resting on estimated data (the end of decision 10) is not built with this record: a claim took only passages of references as evidence when it was written, so no result of the person, estimated or not, could be under it. [ADR-0084](0084-a-result-of-the-person-is-evidence-of-a-claim.md) decides that. A single value of a chart goes into the text since that record.
- **A figure with several charts** (decision 4) opens with "Which chart of the figure?": the frames of the drawing are found, a click or a row takes one, and a drag over the picture takes any other part. The part is read again from its page, larger, with the numbers of its own axes and its own series; without the page (an image, a file that changed) it is cut out of the picture. "Another chart of this figure" goes back to the whole figure and says which ones were read. They are numbered, because a drawing does not say what its charts are called.
- Not built yet either: the kinds of chart beyond points, lines, bars, stacked bars, histograms, box plots and maps of colour (2026-12-27). They are not drawn.
- **A box plot** (2026-12-26): a person drags over each box, roughly, and it is read on its lines: the median is the value, with the quartiles (`y_q1`, `y_q3`) and the ends of the whiskers (`y_low`, `y_high`). A median that is not seen, or two lines inside one box, is not guessed: the table leaves it empty until the person moves its mark to it. Points beyond the whiskers are added one by one.
- **A map of colour** (2026-12-27) has a third axis, its scale, whose values are placed on the bar of colours itself. Each cell has the value that its colour has there (`z`, `z_uncertainty`); the colours are kept in the chart file, so the values are read again without the picture. The place of the map and how many cells it has are found, and a person can say both; a map that changes little by little is read at as many places as the person says. A colour that is not on the scale (the paper, a cell without data) has no value and is said; one that two parts of the scale share has both in its uncertainty; on a scale of bands the value is the middle of the band. Tried on twelve maps made with matplotlib, with numbers on the cells, lines between them, compressed as JPEG, from blue to red, in greys, with the scale below, and without cells: the cells were counted well in the nine that have them, and the median error was 0.1 % of the scale (0.5 % in the compressed one that has numbers, 1.5 % with ten bands), inside the uncertainty in all the places but one of 1,128. Scans and pictures of real papers have not been tried.
- **A polar chart** (2026-12-27) has a centre, which a person places. Its horizontal axis is the angle and its vertical one the distance from the centre. Two known angles that are not opposite say where the angles begin, which way they turn, and whether they are degrees or radians; when they do not say it, that is said. Names in place of angles make a radar chart. An angle is less sure near the centre, and its uncertainty says so. A closed line is followed on the chart unrolled, angle by angle. Lines and functions are not drawn over a polar chart, because there a line is not a function of what is across. Tried on three charts made with matplotlib (a line, the same as a compass, and marks): the median error was 0.01 of 10 for the lines and 0.04 for the marks, all inside twice the uncertainty.
- **A ternary chart** (2026-12-27) has three components (`x`, `y` and `c` in the chart file), each placed at the corner where it is all there is, with the amount that this is: 100, or 1. Every point then has the three (`x`, `y`, `z`), which add up to that amount. A chart that shows only a part of the triangle is not read: its corners are not whole components.
- **Scanned pages** (2026-12-27). The paper is the light colour that the picture has most, and not white; the grain of a scan does not hide the colour of a series, which is offered first; and every black is one ink. Tried on 18 pictures made with matplotlib (marks, a line and bars, in blue and in black) as they were and as two scans of each (turned 0.4° and 1.2°, blurred, with grain, yellowed and compressed), with the picture straightened: all the marks and bars were found, and no value was farther than twice its uncertainty. These are scans that were made up; pages of real papers have not been tried, and a page turned more than this was not either.
- **What the agent says of a picture** is asked with what is drawn first and the name of its kind after. With the name first, models said "points" of a triangle with marks and "bars" of stacked ones. Seven pictures made with matplotlib (polar, radar, ternary, a band, stacked bars and two maps of colour) were shown to three models: the kind was right in the 21 answers.
- **A band** (2026-12-27) is found by its colour, and is not a kind of chart: its two edges are kept as the ends of the error bars (`y_low`, `y_high`), and the point is on the line inside it, or in the middle when there is none. Where another colour begins at its edge, the band can go on under it, and the place is said. Tried on three made with matplotlib, one over a grid: the median error of the edges was 0.02 of 10, and the largest 0.06.
- **Stacked bars** (2026-12-27): the value of a piece is what it measures from one of its ends to the other, so both ends are read, both are in its uncertainty, and the table has them (`y_from`, `y_to`). A piece that hangs below zero is negative. Where an outline or the axis is drawn over an end, the end is in the middle of it, so that nothing is lost between two pieces. By hand a person drags over each piece; a point with a single end has no value and is said. When the chart is drawn in the PDF its pieces are taken from the drawing. Tried on bars made by a program, with and without an outline and with a number printed on each piece: every end within 1.1 pixels.
- **A histogram** (2026-12-26) is bars that count between two values, so its table has them, `x_low` and `x_high`. They are the sides of each bar: exact when the chart is drawn in the PDF, which also tells it from separate bars; from the pixels otherwise, where a bar as wide as several is several of one height and is cut, and its place is marked to be looked at; or the sides of the box that a person draws. A bar whose end was only clicked has none, and the table leaves them empty.

## Amendment 2026-12-25: by hand, found, and by hand with help

The maintainer: *"tal vez no tenga que ser completamente automatico, puedes agregar funciones manuales [...] trazar ejes, lineas, puntos, barras [...] que luego se puedan convertir en funciones o medir [...] automatico, manual, asistido"*. By hand there were only single points and the known values of the axes. Drawn in `chart-data.html` and built the same day. The decisions are a proposal.

1. **Three ways, one result.** By hand, found by the application, and by hand and then tightened. They can be mixed inside one series, and each point keeps how it was made: `hand`, `found`, `drawn` (in the PDF), and now `tightened`.
2. **Tools over the picture:** move, point, line, curve, bar, measure, delete. An error bar is dragged from the end of its bar or point.
3. **An axis can be drawn** from one known value to another; the two values are typed after. It gives the same known values as placing them one by one (decision 3).
4. **"Tighten to the drawing"** takes what the person drew as the place to look, and moves it to the ink of one colour beside it. It says how far it moved, keeps the hand's drawing where the ink is hidden or not told apart, and says where. The hand's drawing is kept, and one click goes back to it. With bars, "Find the ones like these" starts from the ones drawn.
5. **What is drawn becomes** points along it, its corners, or a function: straight line, power law, exponential, logarithmic or polynomial. The function is fitted to the drawn curve, in the values of the axes; it says between which values it holds and the farthest it is from the curve. It describes the picture and is never called the fit of the authors. It is copied as LaTeX or Python.
6. **Measuring** two places gives the values, the difference with its uncertainty, the ratio and the slope, by decade on a logarithmic axis. It can be made a note of the figure. It adds nothing to the data.
7. The model still gives no value of a point (decision 1).

Built with it: a line belongs to a series, one for each, and drawing another takes its place (undo brings it back). Moving a place of a tightened line tightens it again. A polynomial is of the second degree, or of the third when that one is seen to be another line. The note of a measure is on the figure of its page when the chart is of a PDF, and else a note by itself.

### Tried on lines whose values are known

Four curves (a power, a wave, a bell, a straight line) drawn by a program on 660 by 440 pixels, 2 pixels thick, in five ways. The hand is simulated: nine places, each with a normal error of 4 pixels up and 2 across, six times for each curve. How far the result is from the true line, in pixels, median / 95th percentile, mean of the runs:

| Drawing | By hand | By hand, tightened | Found |
| --- | --- | --- | --- |
| Alone | 2.3 / 6.7 | 0.1 / 0.3 | 0.2 / 0.4 |
| Dashed | 2.5 / 7.2 | 0.1 / 0.4 | 0.2 / 0.4 |
| Another line of the same colour crosses | 2.2 / 6.2 | 0.1 / 0.3 | 13.7 / 155.2 |
| Marks of its colour over and beside it | 2.4 / 6.6 | 0.1 / 0.4 | 0.2 / 2.7 |
| Dark grey, over a grid | 2.2 / 6.0 | 0.1 / 0.3 | 0.2 / 0.4 |

So the application alone is enough for a line that is alone, and by hand with help is the one that holds when two lines are of one colour. These are clean pictures made by a program and a simulated hand: neither scans nor people have been tried.
