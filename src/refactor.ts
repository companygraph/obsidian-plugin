// Rename entity and Delete entity (spec §8): what either would change, worked out before anything
// is written. A reference to an entity is a span a schema declares as one that resolves to it,
// resolved as the checks resolve, by the declared type and, for an owned type, within the owner
// it is written in, in a field, a table cell or a `###` heading of a section its schema declares
// grouped. A cell that is no reference but that a check holds to the entity's name, a phase's
// deliverable, is renamed with it, where the package's `nameCellsOf` says one is. A name in prose
// is a fact and is left as written. Pure: the vault's files, the vocabulary, the parsed names and
// those cells in, a plan out.
import { TYPES, slug, typeOfPath } from "@companygraph/meta-model/checks";
import type { TypeEntry } from "@companygraph/meta-model/checks";
import type { TypeVocabulary } from "./vocabulary.ts";
import { cells as rowCells, referencesIn, resolveIn } from "./references.ts";
import { sectionAbove, tableAt } from "./tables.ts";
import { refusedHere, refusedName } from "./names.ts";
import type { Named } from "./scope.ts";

export interface Mention { path: string; line: number; from: number; to: number }
export interface Move { from: string; to: string }

// Every span in the model that names `target`.
export function referencesTo(
  files: Map<string, string>,
  vocabulary: Map<string, TypeVocabulary>,
  named: Named[],
  model: string,
  target: Named,
  types: TypeEntry[] = TYPES,
): Mention[] {
  const out: Mention[] = [];
  for (const [path, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!path.startsWith(`${model}/`) || !path.endsWith(".md")) continue;
    const type = typeOfPath(path, model, types);
    const v = type ? vocabulary.get(type) : undefined;
    if (!v) continue;
    const lines = text.split("\n");
    for (const ref of referencesIn(lines, v))
      if (ref.target === target.type && ref.name === target.name && resolveIn(named, path, model, ref.target, ref.name, ref.row, types) === target.path)
        out.push({ path, line: ref.line, from: ref.from, to: ref.to });
  }
  return out;
}

// A cell a check holds to an entity's name, as the package's `nameCellsOf` gives it: the file,
// the `## ` section, the column, and the body row of the section's first table, from zero.
export interface NameCell { path: string; section: string; column: string; row: number }

// The span of each cell that still carries `name`, backticks left outside the span. The cells
// were read from the last parse and the files are read now, so a cell is taken only where it is
// still there and still holds the name; anything else is the author's since, and left as it is.
export function cellMentions(files: Map<string, string>, cells: NameCell[], name: string): Mention[] {
  const out: Mention[] = [];
  for (const cell of cells) {
    const lines = files.get(cell.path)?.split("\n");
    if (!lines) continue;
    // The section's first table: the first line that opens a table and stands under the section.
    const first = lines.findIndex((l, i) => tableAt(lines, i)?.first === i && sectionAbove((n) => lines[n], i) === cell.section);
    if (first === -1) continue;
    const table = tableAt(lines, first);
    const col = table?.columns.indexOf(cell.column) ?? -1;
    if (!table || col === -1) continue;
    // Below the header and its separator; a line past the table's end is no row of it.
    const line = first + 2 + cell.row;
    if (tableAt(lines, line)?.first !== first) continue;
    const span = rowCells(lines[line])[col];
    if (!span) continue;
    const text = lines[line];
    let { from, to } = span;
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    if (to - from >= 2 && text[from] === "`" && text[to - 1] === "`") { from++; to--; }
    if (text.slice(from, to) === name) out.push({ path: cell.path, line, from, to });
  }
  return out;
}

// A file's text with spans replaced, the last first so that earlier offsets stay true.
function replaced(text: string, spans: Mention[], by: string): string {
  const lines = text.split("\n");
  for (const m of [...spans].sort((a, b) => b.line - a.line || b.from - a.from))
    lines[m.line] = lines[m.line].slice(0, m.from) + by + lines[m.line].slice(m.to);
  return lines.join("\n");
}

// The H1 line of a text, below the frontmatter, as the parser reads it; -1 where there is none.
function h1Line(lines: string[]): number {
  let start = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end !== -1) start = end + 1;
  }
  return lines.findIndex((l, i) => i >= start && l.startsWith("# "));
}

type Kind = "singular" | "owner" | "chosen" | "derived";

function kindOf(type: string, types: TypeEntry[] = TYPES): Kind | null {
  const t = types.find((x) => x.type === type);
  if (!t) return null;
  if (t.file) return "singular";
  if (t.filename) return "chosen";
  if (t.folder?.split("/").pop()?.startsWith("<")) return "owner";
  return "derived";
}

export type RenamePlan =
  | { refused: string }
  | { name: string; texts: Map<string, string>; moves: Move[]; mentions: Mention[] };

// `paths` is every path the vault holds, text and pictures alike, for the two checks below that
// ask whether a folder exists: `files` is text only (R9), so a folder that holds only a picture
// has no key there, and a plan that read `files` alone would walk straight through it.
export function renamePlan(
  files: Map<string, string>,
  paths: Set<string>,
  vocabulary: Map<string, TypeVocabulary>,
  named: Named[],
  model: string,
  target: Named,
  newName: string,
  types: TypeEntry[] = TYPES,
  cells: NameCell[] = [],
): RenamePlan {
  const name = newName.trim();
  const kind = kindOf(target.type, types);
  if (!kind) return { refused: `${target.type} is not a type this plugin knows.` };
  if (name === target.name) return { refused: "The new name is the name it has." };
  // The same guard New entity asks, so that a name one refuses the other never writes.
  const wrong = refusedName(name) ?? refusedHere(named, model, target.type, target.path, name, target.path, types);
  if (wrong) return { refused: wrong };
  const own = files.get(target.path);
  if (own === undefined) return { refused: `${target.path} is not in the vault.` };
  const at = h1Line(own.split("\n"));
  if (at === -1) return { refused: `${target.path} has no H1 to rename.` };

  // The references and the cells together, one mention for one place, so that a span both name
  // is rewritten once and counted once.
  const mentions = referencesTo(files, vocabulary, named, model, target, types);
  const seen = new Set(mentions.map((m) => `${m.path}:${m.line}:${m.from}:${m.to}`));
  for (const m of cellMentions(files, cells, target.name)) {
    const key = `${m.path}:${m.line}:${m.from}:${m.to}`;
    if (!seen.has(key)) { seen.add(key); mentions.push(m); }
  }
  const texts = new Map<string, string>();
  const byPath = new Map<string, Mention[]>();
  for (const m of mentions) byPath.set(m.path, [...(byPath.get(m.path) ?? []), m]);
  for (const [path, spans] of byPath) texts.set(path, replaced(files.get(path)!, spans, name));
  const lines = (texts.get(target.path) ?? own).split("\n");
  lines[at] = `# ${name}`;
  texts.set(target.path, lines.join("\n"));

  const moves: Move[] = [];
  const dir = target.path.slice(0, target.path.lastIndexOf("/"));
  const base = slug(name);
  if (kind === "owner") {
    const parent = dir.slice(0, dir.lastIndexOf("/"));
    const oldBase = dir.slice(dir.lastIndexOf("/") + 1);
    if (oldBase !== base) {
      const folder = `${parent}/${base}`;
      if ([...paths].some((p) => p.startsWith(`${folder}/`))) return { refused: `${folder}/ exists already.` };
      moves.push({ from: dir, to: folder }, { from: `${folder}/${oldBase}.md`, to: `${folder}/${base}.md` });
    }
  } else if (kind === "derived") {
    const to = `${dir}/${base}.md`;
    if (to !== target.path) {
      if (paths.has(to)) return { refused: `${to} exists already.` };
      moves.push({ from: target.path, to });
    }
  }
  // A singular type's file is fixed, and a chosen filename is the author's, so neither moves.
  return { name, texts, moves, mentions };
}

// What deleting an entity removes and what it leaves naming nothing. An owner goes with its folder
// and every entity it owns; the references that stop resolving are those outside what is removed.
// A singular type's file is one the container must hold, so it is refused.
export type DeletePlan = { refused: string } | { remove: string; removed: string[]; mentions: Mention[] };

export function deletePlan(
  files: Map<string, string>,
  paths: Set<string>,
  vocabulary: Map<string, TypeVocabulary>,
  named: Named[],
  model: string,
  target: Named,
  types: TypeEntry[] = TYPES,
): DeletePlan {
  const kind = kindOf(target.type, types);
  if (kind === "singular") return { refused: `The model holds exactly one ${target.type}; its file cannot be deleted.` };
  const owner = kind === "owner";
  const remove = owner ? target.path.slice(0, target.path.lastIndexOf("/")) : target.path;
  const removed = owner ? [...paths].filter((p) => p.startsWith(`${remove}/`)).sort() : [target.path];
  const gone = named.filter((n) => removed.includes(n.path));
  const mentions = gone
    .flatMap((n) => referencesTo(files, vocabulary, named, model, n, types))
    .filter((m) => !removed.includes(m.path));
  return { remove, removed, mentions };
}
