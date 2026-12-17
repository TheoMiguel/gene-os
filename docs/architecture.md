# GENE_OS architecture

GENE_OS is a static web app. All analysis runs in the user's browser, so the site needs no server.
The functional requirements are in [SPEC.md](SPEC.md). The V1.2.0 page that set the visual style is in
[reference/v1.2.0-index.html](reference/v1.2.0-index.html).

## Stack

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript, strict | Many algorithms and file formats; types catch coordinate and shape errors. |
| Build | Vite | Static output that a Tauri wrapper can load later without change. |
| UI | Preact + `@preact/signals` | React API at a small size; signals update large sequence views without re-rendering the tree. |
| Tests | Vitest, Testing Library | One runner for engine and UI tests. |
| Lint/format | Biome | One fast tool. |
| Reference results | Biopython 1.88, primer3-py 2.4 | Established tools. A script writes their results to JSON goldens that the tests read. CI needs no Python. |

## Data shape

The core types are in [`src/engine/types.ts`](../src/engine/types.ts). Two shapes were considered:

| | A: plain records + pure functions (chosen) | B: sequence classes with methods and caches |
|---|---|---|
| State owner | One store in the UI layer | Each object owns its caches |
| Worker boundary | Records clone as-is | Needs serialise/rehydrate code |
| Project file | The records are the file | Needs a mapping layer |
| Testing | Input record → output value, compared to goldens | Needs object setup |
| Undo/redo | Snapshot of immutable records | Needs change tracking inside objects |

Rules that the types encode:

- Coordinates are 0-based and half-open. Only the UI shows 1-based positions.
- A segment always has `start < end`. A feature across the origin of a circular sequence has two segments.
- Auto-detected features carry `origin: 'detected'` and are recomputed on load; they are not user data.
- Enzymes store cut offsets relative to the recognition site. One function turns a site match into a `CutSite`
  for either strand, so no caller computes overhangs.

## Modules

```
src/
  engine/      Pure analysis. No DOM, no network. Safe to run in a Web Worker.
    types.ts       Shared domain types
    alphabet.ts    IUPAC tables, cleaning, reverse complement, alphabet detection
    location.ts    Span/Location helpers that handle circular wrap
    translate.ts   Genetic codes, frame translation
    composition.ts Base/residue counts, GC, skew, molecular weight, sliding-window series for charts
    protein.ts     pI, net charge, extinction coefficient, instability index, GRAVY, hydropathy profile
    orf.ts         ORF scan on both strands and all frames
    search.ts      Substring, IUPAC motif and regex search on both strands
    features.ts    Detection of known elements from the feature catalog
    restriction.ts Site scan, single/double digest, fragments
    gel.ts         Ladders, migration model, ladder suggestion
    primers.ts     Tm (nearest-neighbor, basic), GC, hairpin/dimer, 3' stability, primer design
    pcr.ts         Primer binding and amplicon simulation, linear and circular
    cloning/       Cloning strategy design and construct simulation (restriction, Gibson, In-Fusion, Golden Gate,
                   Gateway, TOPO, LIC): one piece-and-junction model, see cloning/model.ts
  data/        Catalogs: enzymes.json (generated from REBASE via Biopython), features.json, ladders.json, presets
  formats/     Readers and writers: FASTA, GenBank, EMBL, SnapGene, AB1, raw, format detection, project file
  genome/      Large-file mode: streaming FASTA index, region reads, gzip, whole-genome search, its worker
  state/       Signals store, undo/redo, session persistence (IndexedDB)
  ui/          Preact components, themes, i18n, audio, backgrounds
scripts/oracle/  Python scripts that build catalogs and golden test values
tests/oracle/    Golden JSON written by the scripts
```

`engine/` and `formats/` never import from `ui/` or `state/`.

## Large-file mode

A file above `LARGE_FILE_BYTES` (100 MB, in [`src/genome/types.ts`](../src/genome/types.ts)) never takes the
whole-file path. The size gate in [`src/state/openSequence.ts`](../src/state/openSequence.ts) reads only the first
64 KB first: FASTQ is refused at any size, a small file (also a small gzip file, after inflating) opens as before,
a large FASTA opens as a genome tab, and any other large file gets a message to convert it to FASTA.

- The workspace holds a union of documents: `SeqDocument` (`kind: 'sequence'`) and `GenomeDocument`
  (`kind: 'genome'`). The analysis views take `SeqDocument` and read `workspace.sequences`; only the header, the
  shell and the session handle both kinds.
- A genome job runs in its own Web Worker ([`genome.worker.ts`](../src/genome/genome.worker.ts)); cancelling it
  terminates the worker. The worker reads the `File` in 2 MB slices and holds a few slices at a time.
- The index pass ([`indexer.ts`](../src/genome/indexer.ts)) records per sequence what a samtools `.fai` line holds
  (offset of the first residue, residues and bytes per line, a flag for irregular lines), the GC, N and lower-case
  counts, and 128 GC bins. The parser ([`scan.ts`](../src/genome/scan.ts)) takes byte chunks cut anywhere.
- A region of an uncompressed file is read by the `.fai` arithmetic: only its bytes. A gzip file has no random
  access, so it is inflated from the start up to the region. An irregular sequence is read by counting residues.
  A region opens as a normal linear sequence tab named like `chr1:1,000,001-2,000,000`, up to
  `MAX_REGION_BASES` (10 Mb).
- gzip goes through the browser's `DecompressionStream`, which stops at the end of the first member. BGZF blocks
  are cut by the size their header states; other concatenated members are found after the decompressor stops, by
  the trailer's ISIZE followed by the gzip magic ([`gzip.ts`](../src/genome/gzip.ts)).
- The whole-genome search ([`search.ts`](../src/genome/search.ts)) scans 4 Mb at a time with context on each side,
  so a match across a chunk edge is found once. A motif uses the engine's `searchSequence`; a primer pair uses the
  PCR engine's binding scanner at positions where the 3' end matches, then pairs forward- and reverse-facing sites
  on one sequence into products. Lists keep 1,000 hits; totals count every match.
- The session keeps the index of a genome document, never its sequence. Chrome and Edge also keep the
  `FileSystemFileHandle` and reconnect with one click; other browsers ask for the file again and accept it only
  when name and size match. Regions opened from a genome are normal sequence documents.

## Workspace frame

The UI is laid out like an image editor. The left column is the picture every tool talks about: the tools are
a row of icons across the top of the map, each naming its page when the pointer or the keyboard reaches it,
and the map of the molecule stays below them whatever tool is in use — a click on it selects, and every tool
reads that selection. The bar beside the map gives it more or less of the canvas, and the column folds to the
icons alone, behind a double-strand glyph that brings it back. The top bar is the logo, which opens the side
menu (the mark itself, filled with the accent), and then the open sequence itself: its name, its accession,
its size and what is selected — the summary
no longer repeats any of them. Every gap in the frame is 8 px, dividers included, and the map's own controls
live on the map: two glyph buttons for its shape, and SVG and PNG in its bottom corner. The chrome uses the flat, opaque `--stage` and `--chrome-*` tokens, so the
document is the only thing on screen with contrast.

- [`ui/SideMenu.tsx`](../src/ui/SideMenu.tsx) is the drawer behind the logo: the open sequences and the button
  that adds one, and the settings, folded away until asked for. It blurs the workspace behind it, so the menu
  is the only thing being read while it is open, and its logo is also the way out, since it sits where the
  button that opened it was. The menu stays in the page while it slides out, inert and no longer a dialog.
  Nothing that restores or saves state lives inside it: [`SessionPersistence`](../src/project/SessionPersistence.tsx)
  is mounted once at the root, because a restore that ran on every open re-opened closed documents.
- [`ui/studio/MapReader.tsx`](../src/ui/studio/MapReader.tsx) is a few lines of the sequence under the map,
  sharing the document's view, for the tools whose own page is not the sequence. It is always plain text and
  sizes its lines to its own width (`lineLength` and `translations` on the renderer), because the reading
  modes belong to the Sequence tool and a longer line would only be cut off in that column.
- [`ui/views/sequence/LayerChips.tsx`](../src/ui/views/sequence/LayerChips.tsx) switches what the views paint
  over the sequence. It sits on the map, which is the picture those layers are drawn on; a protein record,
  which has no map, keeps the chips in its sequence pane.
- [`ui/studio/ToolStrip.tsx`](../src/ui/studio/ToolStrip.tsx) draws one glyph per tool on a 24×24 grid. Each
  is scaled to the same 16-unit optical size and centred by a measured transform, with a non-scaling stroke,
  and every button is a 32×32 box with no padding of its own, so the icons line up in a row and in a column.
- [`ui/studio/SidePanel.tsx`](../src/ui/studio/SidePanel.tsx) is that left column — tools, map and the map's
  own actions — and owns the fold.
- [`ui/studio/MapActions.tsx`](../src/ui/studio/MapActions.tsx) puts the two proposals a selection most often
  wants, a PCR and a cloning strategy, in the corner of the map itself: they pulse while a selection is live
  and say on hover what they would do.

- [`ui/studio/suggest.ts`](../src/ui/studio/suggest.ts) is pure: a record, its selection and its restriction
  scan go in, and a ranked list of proposals comes out, each one naming the tool it belongs to and the numbers
  that justify it ("Cut it out with BspQI + HindIII — each cuts once, neither cuts inside: a 242 bp
  fragment"). An excision pair is two unique cutters, so the digest leaves two fragments and the one holding
  the selection is unambiguous; on a circular molecule the upstream cut may be across the origin.
- [`ui/studio/ProposalBar.tsx`](../src/ui/studio/ProposalBar.tsx) shows a tool only the proposals it can act
  on, so no panel has to follow the user around. The cards float over that tool's page rather than pushing it
  down: they sit in the page's top right corner, leave after five seconds — their top border filling as the
  time runs out, held while the pointer is on them — and carry a close button inside the card's own border.
  They fade and lift away rather than blinking out. The set of proposals is the
  component's key, so a new set always starts its own five seconds and no stale timer can strand a card.
- [`ui/studio/apply.ts`](../src/ui/studio/apply.ts) is the only place that turns a proposal into state: it
  fills the tool's own inputs (the design region, the chosen enzymes, the search box), switches to the tool
  and scrolls to the section that answers it. The primer design a proposal runs is the design the Design
  button runs, because both call [`runDesign`](../src/ui/views/primers/runDesign.ts).
- [`ui/SpecSheet.tsx`](../src/ui/SpecSheet.tsx) is the one way a view states its figures: a single panel of
  label-left, value-right lines, the unit set smaller than the number and the note under it, in as many
  columns as the panel's measured width allows (the summary takes two, the ORF card three). A separate tile
  per figure wasted the height; one datasheet reads top to bottom. A row whose value has not arrived keeps
  its line and shows a placeholder, so nothing moves when the scan answers.
- The Proteins view states a chain the way the user reads it: the head that copies the peptide sits above the
  peptide, the figures sit beside the composition chart while the card is wide enough for both and above it
  when it is not (measured, not a viewport query, because the card is narrower than the window), the links
  out are a tile of their own, and the scan's controls — the frames and the reporting options among them,
  each a box that lights up when it is on, every control the same height — wrap in one row.
- Every picture exports through [`ImageExportButtons`](../src/ui/export/ImageExportButtons.tsx), whose two
  buttons read `SVG` and `PNG` in the workspace's own chip, with "Save SVG" and "Save PNG" as their
  accessible names.
- [`ui/table/Table.tsx`](../src/ui/table/Table.tsx) folds Copy TSV and the three exports into one `Export`
  menu, so a table costs one toolbar row whatever the panel's width, and takes `fitRows` where a view wants the table to be as
  tall as its own rows: the scroller shrinks to its content and stops at that many rows. The toolbar and the
  header are measured by the browser, never estimated, because an estimate cut the last rows off.
- [`ui/studio/tiles`](../src/ui/studio/tiles/Tiles.tsx) is the stack of panes a view hands the user: drag a
  title bar to reorder, drag the line between two tiles to share their height, fold one to its title bar. The
  stack runs down the page or across it: dragging a tile to the left or right edge turns it into columns, and
  dragging one to the top or bottom stacks it again, so the arrangement has no switch of its own. The arrangement is a pure value
  ([`tiles/model.ts`](../src/ui/studio/tiles/model.ts)) kept per document, so a view that gains or loses a
  pane keeps the order the user chose. A stack can be fixed (`fixedOrder`), which drops the grip and leaves
  folding and resizing: the Sequence view's two panes are fixed, since there is nothing to gain by swapping
  them. Every tile may be folded, including the last one, so a tab can be put away to its title bars alone,
  and every stack behaves the same: the whole title bar is the handle, and a button in it stands the windows
  side by side or stacks them again, so the arrangement never depends on finding a gesture. Windows slide to
  where they have moved rather than jumping: the component notes each one's position every render and
  animates the difference.
  A window opens at the height of its contents, capped (`tiles.css`) so a long sequence or table opens at a
  workable size and scrolls inside itself. Dragging the line under a title bar gives that window a height of
  its own, which it keeps in both directions — up to what the screen can show, never measured from the
  contents, since a pane that fills its window reports only the room it was given and measuring that left a
  shortened window unable to open again. A double click on the line hands the window back to its contents.
  Side by side the windows divide the width by shares, so they always fill it. Dragging a title bar swaps a
  window with a neighbour only once the pointer is clearly past that neighbour's middle, with the dragged
  window left out of the comparison; both rules exist because a swap on every crossing made a drag flutter.
  The body of a window carries the only inset its contents get: a card put straight into one drops its own
  frame, so the workspace lines up wherever the user is.
- [`ui/studio/tiles/ViewTiles.tsx`](../src/ui/studio/tiles/ViewTiles.tsx) is how a tool gets that stack: it
  looks the layout up by document and tool (`toolTilesOf`), names the stack after the tab and renders the
  panes as windows. Every tab goes through it, so a window behaves the same wherever the user is, the
  Sequence view included. A view that wraps it keeps no grid of its own, or the two layouts fight and the
  windows end up in one column of it.
  The Summary's sections render through a
  `BareSections` context ([`views/summary/Section.tsx`](../src/ui/views/summary/Section.tsx)): inside a window
  a section drops its own bracket and heading, since the title bar carries them.

- [`ui/studio/MapCorner.tsx`](../src/ui/studio/MapCorner.tsx) holds Libraries and Export in the map's bottom
  corner: they are about the file rather than the sequence, so they sit apart from the row of analyses. The
  corner was the map's own SVG and PNG buttons; the map now carries `data-export-name` instead, which puts it
  in the Export page's list of pictures with everything else the workspace writes out.

## Phases

1. Scaffold, engine core, file formats, app shell, Summary tab, Sequence tab (map + viewer + restriction).
2. Primers, PCR, digest and gel UI; ORF and protein tabs; search; manual annotation; undo/redo.
3. Alignment (pairwise and MSA), cloning methods, charts.
4. Project file UI, session restore, PDF comparison report, all exports, database search.
5. Optional Tauri wrapper for a Windows installer.
