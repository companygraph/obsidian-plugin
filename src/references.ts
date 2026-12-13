// Which spans of a file are names a schema declares as references, and what each names: a
// frontmatter value, a table cell of a declared column, a `###` heading of a grouped section. Pure:
// lines and the file's type's vocabulary in, spans out; where they are on the screen is the
// Obsidian-facing modules' business. A qualifier counts as much as a reference, since both name
// an entity; what differs is only whether the model draws an edge, which is links.ts's concern.
import { tableOf } from "@companygraph/meta-model/checks";
import type { TypeEntry } from "@companygraph/meta-model/checks";
import { resolveRow } from "@companygraph/meta-model/instance";
import { frontmatterEnd } from "./context.ts";
import { bare } from "./vocabulary.ts";
import type { TypeVocabulary } from "./vocabulary.ts";
import { visibleIn } from "./scope.ts";
import type { Named } from "./scope.ts";

export interface Reference {
  line: number;   // zero-based
  from: number;   // the name's first character on that line
  to: number;     // one past its last
  name: string;
  // The type the declaration names; for a cell of a `ref → by` column, the type its row's `by`
  // cell names, "" where that cell is blank; for the owner cell of such a row, the type that owns it.
  target: string;
  optional: boolean; // declared `ref?`: a value that names nothing is a fact, not a broken name
  // What declares it, in the schema's words: a field's name, `## Section · Column` for a cell,
  // `## Section` for the heading of a grouped section. A references list says it beside the name.
  declared: string;
  // Set on a cell of a `ref → by <Column> in <Owner>` column only (R4, R9): the owner its row's
  // `in` cell names, "" where it is blank or the form has no `in`, and the schemas the row is
  // read against. Such a name resolves by the package's `resolveRow`, within that owner and never
  // within the page's own place, as the parser resolves it.
  row?: { owner: string; schemas: Map<string, string> };
}

type Offer = TypeVocabulary["fields"][number]["offer"];
const targetOf = (offer: Offer) => (offer.kind === "names" ? offer.target : null);
const optionalOf = (offer: Offer) => offer.kind === "names" && offer.optional === true;

// The span of a value as written, with surrounding quotes and spaces left out of it. In
// frontmatter a YAML comment after it is left out as well: a `#` after a space, outside quotes.
// A table cell has no comments, so a name there may hold one. `ticks`: a pair of backticks around
// the value is not part of the name either, as the parser reads a `by` row's cells.
function span(line: number, text: string, start: number, target: string, optional: boolean, declared: string, yaml = false, ticks = false): Reference | null {
  let from = start, to = text.length;
  const value = text.slice(start).trimStart();
  if (yaml && !/^["']/.test(value)) {
    const comment = text.slice(start).search(/\s#/);
    if (comment >= 0) to = start + comment;
  }
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  if (to - from >= 2 && /^["']$/.test(text[from]) && text[to - 1] === text[from]) { from++; to--; }
  if (ticks && to - from >= 2 && text[from] === "`" && text[to - 1] === "`") { from++; to--; }
  return to > from ? { line, from, to, name: text.slice(from, to), target, optional, declared } : null;
}

// The cells of a table row as spans, split on every pipe. That is how the package's table reader
// splits a row, `\|` included, and a column here has to be the column the checks read; where to
// put a mark is the plugin's question, what the cell is called is the package's.
function cells(text: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let start = text.indexOf("|");
  for (let i = start + 1; start >= 0 && i < text.length; i++)
    if (text[i] === "|") { out.push({ from: start + 1, to: i }); start = i; }
  return out;
}

// One cell of a section's table where the parser reads it, which the package says by section,
// column and row (`nameCellsOf`) and not by line. The parser's reading is followed exactly: the
// section is the first `## ` line of that heading below the frontmatter, up to the next; its table
// the first run of lines that open with a pipe, with a separator row or without one; its columns
// the cells of the run's first line, and body row `row` the line two below that, plus `row`, while
// the run lasts. The parser takes one pipe off each end of a row before it splits, so a row with no
// closing pipe has a last cell that runs to the end of the line. The span is the cell as written,
// spaces included; null where the section, the table, the column, the row or the cell is not there.
export function sectionCellAt(lines: string[], section: string, column: string, row: number): { line: number; from: number; to: number } | null {
  const body = frontmatterEnd(lines) + 1;
  const heading = lines.findIndex((l, i) => i >= body && l.startsWith("## ") && l.slice(3).trim() === section);
  if (heading === -1 || row < 0) return null;
  const piped = (i: number) => (lines[i] ?? "").trim().startsWith("|");
  let first = heading + 1;
  while (first < lines.length && !lines[first].startsWith("## ") && !piped(first)) first++;
  const line = first + 2 + row;
  for (let i = first; i <= line; i++) if (!piped(i)) return null;
  const split = (text: string) => {
    const out = cells(text);
    const last = text.lastIndexOf("|");
    if (text.slice(last + 1).trim() !== "") out.push({ from: last + 1, to: text.length });
    return out;
  };
  const col = split(lines[first]).findIndex((c) => lines[first].slice(c.from, c.to).trim() === column);
  const cell = col === -1 ? undefined : split(lines[line])[col];
  return cell ? { line, ...cell } : null;
}

// Which cell of its row the character at `ch` stands in, the first being 0, or null where it
// stands in none. For whoever has a reference and needs the cell on the screen it belongs to.
export function cellAt(text: string, ch: number): number | null {
  const at = cells(text).findIndex((cell) => ch >= cell.from && ch < cell.to);
  return at < 0 ? null : at;
}

// Where on its row a cursor `ch` characters into the words of cell `col` stands: past the pipe
// and the space after it, and no further than the words reach, whatever padding follows them.
// Null where the row has no such cell. For whoever rewrites a row under a cell being edited and
// has to put the note's own cursor back inside it.
export function chOfCell(text: string, col: number, ch: number): number | null {
  const cell = cells(text)[col];
  if (!cell) return null;
  const inner = text.slice(cell.from, cell.to);
  const words = inner.trim();
  const lead = words ? inner.length - inner.trimStart().length : Math.min(1, inner.length);
  return cell.from + lead + Math.min(Math.max(ch, 0), words.length);
}

export function referencesIn(lines: string[], vocabulary: TypeVocabulary): Reference[] {
  const out: Reference[] = [];
  const end = frontmatterEnd(lines);
  const field = (name: string) => vocabulary.fields.find((f) => f.name === name);

  for (let line = 1; line < end; line++) {
    const text = lines[line];
    const item = text.match(/^(\s*-\s+)/);
    if (item) {
      let up = line - 1;
      while (up > 0 && /^\s*-\s/.test(lines[up])) up--;
      const key = lines[up].match(/^([\w-]+):\s*$/)?.[1];
      const f = key ? field(key) : undefined;
      const target = f?.list ? targetOf(f.offer) : null;
      const ref = target ? span(line, text, item[1].length, target, optionalOf(f!.offer), key!, true) : null;
      if (ref) out.push(ref);
      continue;
    }
    const value = text.match(/^([\w-]+):/);
    const f = value ? field(value[1]) : undefined;
    const target = f && !f.list ? targetOf(f.offer) : null;
    const ref = target ? span(line, text, value![0].length, target, optionalOf(f!.offer), value![1], true) : null;
    if (ref) out.push(ref);
  }

  let section: string | null = null;
  for (let line = Math.max(end + 1, 0); line < lines.length; line++) {
    const text = lines[line];
    // The parser heads its sections and reads a grouped section's `###` headings line by line,
    // fenced code or not, so these two are read here the same way: a rename that skipped a
    // heading the parser reads would leave a reference behind.
    if (text.startsWith("## ")) { section = text.slice(3).trim(); continue; }
    // A `###` heading of a section its schema declares grouped names an entity, as the parser
    // reads it: the line after `### `, trimmed.
    if (text.startsWith("### ")) {
      const grouped = vocabulary.sections.find((s) => s.heading === section)?.grouped;
      const target = grouped ? targetOf(grouped) : null;
      const ref = target ? span(line, text, 4, target, optionalOf(grouped!), `## ${section}`) : null;
      if (ref) out.push(ref);
      continue;
    }
    // A fence is nothing here. The package's `sectionsOf` splits on `## ` line by line and its
    // `blocksOf` reads every run of lines that opens with a pipe, neither of them knowing what a
    // fence is, so the checks hold a table inside one exactly as they hold any other. This read
    // it as code and skipped it, which left a row no rename could reach and no mark could show;
    // the toggle also never reset at a section, so one unclosed fence hid the rest of the note.
    if (!text.trimStart().startsWith("|")) continue;
    let last = line;
    while (last + 1 < lines.length && lines[last + 1].trimStart().startsWith("|")) last++;
    const columns = vocabulary.sections.find((s) => s.heading === section)?.columns;
    // The header is read by the package's table reader, as the checks read it; a block it does
    // not read as a table holds no references.
    const header = columns ? tableOf(lines.slice(line, last + 1).join("\n"))?.columns : undefined;
    if (columns && header)
      for (let row = line + 2; row <= last; row++) {
        const split = cells(lines[row]);
        // Another cell of this row by its column's name, as the parser reads a `by` row's type
        // and owner: backticks off, trimmed; "" where the row has no such cell.
        const cellOf = (name: string | null) => {
          const cell = name === null ? undefined : split[header.indexOf(name)];
          return cell ? bare(lines[row].slice(cell.from, cell.to)) : "";
        };
        split.forEach((cell, i) => {
          const column = columns.find((c) => c.name === header[i]);
          if (!column) return;
          const offer = column.offer;
          const declared = `## ${section} · ${column.name}`;
          const text = lines[row].slice(0, cell.to);
          if (offer.kind === "by") {
            const ref = span(row, text, cell.from, cellOf(offer.by), false, declared, false, true);
            if (ref) out.push({ ...ref, row: { owner: cellOf(offer.in), schemas: offer.schemas } });
            return;
          }
          // The owner cell of a `by … in` row names an entity of the type that owns the row's
          // type, as a qualifier names one: listed, marked and renamed, drawing no edge.
          const target = offer.kind === "owner" ? offer.owners.get(cellOf(offer.by)) ?? null : targetOf(offer);
          const ref = target ? span(row, text, cell.from, target, optionalOf(offer), declared, false, offer.kind === "owner") : null;
          if (ref) out.push(ref);
        });
      }
    line = last;
  }
  return out;
}

// The file of the entity a name names, from the file at `path`, as the checks resolve it: by
// the declared type, and for an owned type within the owner the file is in; or, given a `by`
// reference's `row`, by the package's `resolveRow`, within the owner its row names and never
// the file's own place (R4, R9). null: it names none.
export function resolveIn(named: Named[], path: string, model: string, target: string, name: string, row?: Reference["row"], types?: TypeEntry[]): string | null {
  if (row) return resolveRow(named, row.schemas, { type: target, name, owner: row.owner }).entity?.path ?? null;
  return visibleIn(named, path, model, types).find((n) => n.type === target && n.name === name)?.path ?? null;
}
