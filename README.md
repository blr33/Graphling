<div align="center">
  <img src="assets/logo-badge.svg" alt="Graphling" height="72" />
  <p><strong>Free, open-source graphing and statistics for bench scientists.</strong><br/>
  Typed data tables, live-linked analyses and publication-ready graphs, with an interface built around direct manipulation.</p>

  <p>
    <a href="https://github.com/blr33/Graphling/releases/latest"><img src="assets/btn-download.svg" alt="Download Graphling" height="42" /></a>
  </p>
  <p><sub>The button opens the latest release. Once GitHub Pages is on, <a href="https://blr33.github.io/Graphling/">the download page</a> detects your computer (including Apple Silicon or Intel Macs) and offers the right installer.<br/>
  Direct links: <a href="https://github.com/blr33/Graphling/releases/latest/download/Graphling-macOS-AppleSilicon.dmg">Mac, Apple Silicon</a> · <a href="https://github.com/blr33/Graphling/releases/latest/download/Graphling-macOS-Intel.dmg">Mac, Intel</a> · <a href="https://github.com/blr33/Graphling/releases/latest/download/Graphling-Windows-Setup.exe">Windows (.exe)</a> · <a href="https://github.com/blr33/Graphling/releases/latest/download/Graphling-Linux.AppImage">Linux (AppImage)</a> · <a href="https://github.com/blr33/Graphling/releases/latest/download/Graphling-Linux.deb">Linux (.deb)</a> · <a href="https://github.com/blr33/Graphling/releases">All releases</a></sub></p>
  <p>
    <a href="https://github.com/blr33/Graphling/raw/main/assets/demo.mp4"><img src="assets/demo.gif" alt="A one-minute tour of Graphling: choosing a graph, dragging bar widths, rescaling an axis, axis options, a title, recoloring, text and a figure layout" width="840" /></a><br/>
    <sub>A one-minute tour. Click for the full-quality video.</sub>
  </p>
</div>

## Install

Open the **[download page](https://blr33.github.io/Graphling/)**. It picks the right file for your computer: on a Mac it checks whether you have Apple Silicon or an Intel processor (in Chrome, Edge and Firefox; Safari hides this, so Safari visitors get the universal Mac build, which runs on both).

- **Mac:** open the `.dmg` and drag **Graphling** into **Applications**. The app has an ad-hoc signature but is not yet notarized by Apple, so on first launch macOS blocks it once: open **System Settings → Privacy & Security** and click **Open Anyway**. If macOS still says the app is damaged, run `xattr -dr com.apple.quarantine /Applications/Graphling.app` in Terminal.
- **Windows:** run `Graphling-Windows-Setup.exe`. If SmartScreen warns about an unknown publisher, choose **More info → Run anyway**.
- **Linux:** make `Graphling-Linux.AppImage` executable and run it, or install `Graphling-Linux.deb`.

## What it does

- **Project tabs.** Each open project has its own tab, with its own undo history. A dot marks unsaved changes.
- **Welcome window.** Open an existing file at the top. Table types down the left; on the right, a description of the chosen table, a picture of its layout and of the first graph, and its options (replicates, graph, journal style). Start with sample values or an empty table.
- **Data tables.** Type or paste from Excel. Paste a block with a title row to name the columns. Tick **Control** above a column to mark the control group.
- **Analyses, live-linked.** Descriptive statistics; unpaired, Welch's and paired t tests; Mann-Whitney; one-way ANOVA with Tukey's or Dunnett's comparisons; linear regression; nonlinear curve fitting. Results update the moment the data change, and each result states its assumptions in plain English.
- **Curve fitting.** 19 models: dose-response (log agonist or inhibitor, three, four or five parameters, normalized, or X as concentration), Michaelis-Menten and substrate inhibition, one-site binding, one- and two-phase decay, association, exponential and logistic growth, Gaussian and quadratic. Confidence intervals by profile likelihood (asymmetric, and they say when the data do not bound a parameter) or asymptotic; weighting by 1/Y or 1/Y²; hold any parameter constant; global fits that share parameters between data sets; and comparisons by extra-sum-of-squares F test and AICc ("does the EC50 differ between compounds?", "four or five parameters?").
- **Exclude values without deleting them.** Right-click a value (or Ctrl/⌘+E): it stays in the table, struck through, and is left out of graphs and analyses. A log under the table records each exclusion with its time and reason.
- **Open Prism files.** Drop a `.pzfx` (Prism 5–9) or `.prism` (Prism 10 and 11) file to open its data tables, including Prism's excluded values. From `.prism` files, each graph is recreated with its title and data in Graphling's style (Prism keeps graph formatting in an undocumented binary format, so colours, axis ranges and text boxes are not imported), and t tests and Mann-Whitney tests are re-created and re-run. Anything that cannot be imported is listed.
- **Plate-reader files.** Exports from BioTek Gen5, SoftMax Pro, Tecan, BMG LABTECH and similar instruments are recognised: every plate read is found, overflow wells are blanked and named, and Graphling suggests plate columns as groups, plate rows as groups, or a heat map laid out like the plate.
- **Import CSV files by dropping them in.** Drop files on the **Drop CSV files** box (top left) or anywhere in the window. Each file first opens as a table to inspect: Graphling finds the rectangular block of data (skipping instrument header lines, notes, empty columns and Mean/SD rows, and transposing sideways files such as one row of well values), labels each column as numbers or text with its range, and suggests graphs to start from. It finds the numeric columns, tidies sample names (drops `.fcs`, FlowJo "Specimen_001_" prefixes and underscores, pools replicates), spots a likely control (vehicle, DMSO, WT, beads, unstained), and proposes one to three readings side by side as live graphs. Change anything in the preview (graph type, measurement, names, order, control, colour) with undo, or set it up yourself. The original file is kept unchanged under **Files**; each graph made from it is a saved, editable version. FCS files must be exported from FlowJo (or similar) as CSV first.
- **Optional AI assistant.** A chat button at the bottom right opens a small panel and minimises back out of the way. Ask in plain English ("make Beads the control in grey, drop the underscores"). It is off by default, uses your own Anthropic API key (kept on your computer), shows exactly what will be sent, and sends only column and sample names unless you allow the first rows of values.
- **Grouped data with a legend.** Choose **Grouped** in the welcome window for data with two variables, such as genotype by treatment: categories go along the X axis, and each group has its own colour and a line in the legend. Paste a whole table with its titles into the first category cell, as a grid or as a list of category, group and value. From an existing column table, pick a grouped graph type and Graphling reads the groups from repeated row titles or from column titles such as "WT vehicle" and "KO drug". Drag the legend anywhere, or double-click it to change every group's colour and symbol. Any graph except a heat map can show a legend.
- **Graph types with pictures.** Dot plot, bar, grouped dot plot, grouped bar, box and whiskers, violin, heat map and XY, each with a thumbnail in the Format panel and in **Format → Graph type…**. Heat map cells can show the value and, beneath it, a percent of the row, column or total, or a fold change against the control column or the first row.
- **Any graph type from any table.** No graph type is greyed out. Picking one that needs the other kind of table (for example a box plot of an XY table) explains what it needs and offers ways to rearrange the data, with a live preview. Graphling then makes a new, linked table and leaves the original untouched; the new table can be rearranged, rebuilt after the original changes, or undone in one step.
- **Menus like a desktop app.** File, Edit, View, Insert, Format, Analyze, Window and Help hold everything; on a Mac they sit in the system menu bar at the top of the screen. The toolbar keeps only undo, redo and Copy graph.
- **Families.** Every result and graph stays linked to its data table. The sidebar groups each table with its analyses and graphs (**By family**), or lists tables, analyses and graphs separately as Prism does (**By type**).
- **Graphs you can grab.**
  - Drag any bar's edge and **every bar** changes width together. Double-click the edge to type the width as a percent or in millimetres.
  - Drag the Y (or X) axis to rescale it; drag the corner to resize the graph.
  - Click a group to select it, Shift-click for more, double-click or Ctrl/⌘+A for all, then recolor them in one step. Clicking a palette recolors the whole graph.
  - Significance brackets come straight from the linked analysis, with exact P values (or asterisks, or both). They stack themselves so that no bracket or label overlaps another or the data. An optional dashed line separates the control group.
- **Copy style, paste style.** Edit → Copy style (Ctrl/⌘+Alt+C) and Paste style (Ctrl/⌘+Alt+V) give other graphs the same size, journal style, colours, error bars and tick sizes, so the panels of a figure match. Data, titles and axis ranges stay as they are.
- **Colour-blind preview.** View → Preview colours as seen with deuteranopia, protanopia, tritanopia or in grayscale. Only the screen changes. Palettes that stay distinguishable for colour-blind readers are marked, by simulation.
- **Journal presets.** Nature (default), Science and Cell styles follow each journal's figure rules: Arial or Helvetica at 6–7 pt, 0.5 pt lines, print-size panels, and the journal's panel letters (Nature bold lowercase "a"; Science and Cell bold capitals "A"). A "Classic" style (large, bold text) is also available. Viridis is the default palette.
- **Starts nearly empty; examples kept separate.** A new table holds a few starter values only. **File → Open example data** opens seven complete, synthetic datasets shaped like common chemical biology figures (target engagement with Dunnett's test, degrader DC50, viability IC50, knockdown bar graph, distributions, standard curve, a heat map) in any journal style.
- **Log axes.** Y axes, and X axes on XY graphs, can be linear, log 2, log 10 or natural log (Format menu, format panel, or double-click the axis). Label ticks as values (1, 2, 4, 8), powers (2¹, 2²) or exponents only (1, 2, 3). Zero and negative values have no logarithm, so Graphling says how many it could not draw instead of dropping them silently.
- **Double-click anything for its options.** Double-click an axis for a linear, log 2, log 10 or natural log scale, range, tick interval, tick length and tick label size, a gap that splits the Y axis into two segments (plain, / or \ marks), and reference lines (solid, dashed or dotted) that you can then drag into place. Double-click a group, the title or a text box to edit it. Options open in a small card that never blocks the window.
- **Text, arrows and lines** on any graph or layout, dragged into place. Arrowheads are real filled shapes, so they stay editable in Illustrator.
- **Layout pages** (the Layout tab) arrange several graphs, text and arrows into a figure. Graphs snap to each other's edges and centres, to a 3 mm gap and to the page, with guide lines (hold Alt to place freely); millimetre rulers frame the page; **Letter panels** labels the graphs a, b, c in reading order. Set the page size by journal preset, by typing millimetres, or by dragging its corner. Resizing a graph on a page changes its axes, never its text size. Drag a rectangle to select items, then Ctrl/⌘+C copies just those as vectors.
- **Group labels at any angle:** automatic, flat, 45° or 90°.
- **Search everything.** Press Ctrl/⌘+K and type, for example, "error bars", "log" or "export".
- **Copy into Illustrator.** Press Ctrl/⌘+C (or **Copy graph**) and paste into Illustrator, PowerPoint or Keynote. The desktop app puts the graph on the clipboard as vector PDF and SVG (plus a PNG fallback), so it arrives as editable shapes and text.
- **Printed size you can trust.** A line under every graph and page gives its printed size in millimetres, its text and line sizes in points, and anything outside the limits of Nature, Science or Cell (figure width, smallest and largest text, thinnest line, items cut off by the page). Set the whole graph to an exact width such as 89 mm; PDF, SVG and PNG files come out at that size. Zoom is shown relative to actual size and never affects the output.
- **Export.** PDF and SVG (vector), PNG at 300 or 600 dpi. Projects are plain JSON (`.graphling`).

## Correct statistics

Every statistic is checked against SciPy reference results in the test suite (`npm test`): t, F and normal distributions, descriptive statistics, all t tests, Mann-Whitney (exact and approximate), ANOVA, Tukey and Dunnett adjusted P values, linear regression, and every curve-fit model (best-fit values, standard errors, profile-likelihood limits, weighted fits, global fits and the F test). Regenerate the references with `npm run reference` (needs Python with NumPy and SciPy).

## Development

```bash
npm install
npm run dev          # the app in a browser at http://localhost:5173
npm test             # statistics and renderer tests
npm run build && npm run e2e -- "$(which google-chrome)" /tmp/shots   # end-to-end test with screenshots
node e2e/sizes.mjs "$(which google-chrome)" /tmp/shots                 # printed sizes of exports and layouts
node e2e/features.mjs "$(which google-chrome)" /tmp/shots              # curve fits, Prism and plate files, layout, style, brackets
npm run tauri -w @graphling/desktop -- dev   # the desktop app (needs Rust)
```

| Folder | What it holds |
|---|---|
| `packages/stats` | Statistics and curve fitting, no interface code |
| `packages/plot` | Project data model and the SVG graph renderer; all visual constants are in `style.ts` |
| `apps/app` | The React interface |
| `apps/desktop` | The Tauri desktop shell |
| `tools/reference` | Script that generates the SciPy reference results |

Every push to `main` builds installers for Mac (Apple Silicon, Intel and universal), Windows and Linux and publishes them as the latest release under fixed file names. The download page in `site/` is published with GitHub Pages.

## Acknowledgements

PDF files embed [Liberation Sans](https://github.com/liberationfonts) (SIL Open Font License) and [DejaVu Sans](https://dejavu-fonts.github.io/) for Greek letters and symbols; their licences are in `apps/app/src/fonts`.

Several features were suggested by [SigCurve](https://github.com/jameshyojaelee/SigCurve) (MIT licence, © James Lee): the curve-model list, profile-likelihood intervals, global fits and model comparison; non-destructive exclusions; the `.prism` archive layout; the plate-reader formats (and three synthetic test files, see `packages/plot/test/fixtures/README.md`); layout snapping; style copy; colour-blind preview; and exact-P bracket labels. Graphling's code for these is its own, checked against SciPy where it computes statistics.

## License

MIT
