// Where a failure is. The page it is about and the pages the check read beside it are the
// finding's own; a finding names no line, so the line is still sought here, from the value or the
// field its message quotes.
import type { Files, Finding, Model } from "./model.ts";

export interface Place {
  path: string;
  line: number; // zero-based; 0 when nothing in the message could be found in the file
}

export interface Located {
  path: string | null; // null: the failure is about the instance, not one file
  line: number;        // as a Place's
  message: string;
  // The other pages the check read to say so. They are where to look next and not where the fault
  // is, so they are linked and never marked.
  related: Place[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const unquoted = (s: string) => s.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");

// The whole tokens a line offers: the scalar after a frontmatter key, the item of a list line,
// every cell of a table row, the text of a `### ` heading. A value is a fragment of a longer
// name until it is one of these.
function tokens(line: string): string[] {
  const t = line.trim();
  const out: string[] = [];
  const scalar = t.match(/^[\w-]+:\s*(.+)$/);
  if (scalar) out.push(unquoted(scalar[1].trim()));
  const item = t.match(/^-\s+(.+)$/);
  if (item) out.push(unquoted(item[1].trim()));
  if (t.startsWith("|")) {
    const cells = t.split("|");
    if (cells[cells.length - 1].trim() === "") cells.pop();
    out.push(...cells.slice(1).map((c) => c.trim()));
  }
  if (t.startsWith("### ")) out.push(t.slice(4).trim());
  return out;
}

// The first line of `scope` where a value sits as a whole token; failing that, the first where
// one reads anywhere, which is how a half-typed value that is nobody's whole token still lands
// somewhere. -1 when no value reads at all.
//
// Before either, a line that holds two of the values as whole tokens: a failure about a row
// quotes more than one of its cells, a skill and the experience beside it, and the first of
// them alone reads on every row under the same claim. The line that carries the most is the
// row meant, and only a line carrying at least two counts, so a failure quoting one value is
// found exactly as before.
function seek(lines: string[], scope: number[], values: string[]): number {
  const distinct = [...new Set(values)];
  let best = -1, most = 1;
  for (const i of scope) {
    const held = tokens(lines[i]);
    const count = distinct.filter((v) => held.includes(v)).length;
    if (count > most) { most = count; best = i; }
  }
  if (best >= 0) return best;
  for (const value of values) for (const i of scope) if (tokens(lines[i]).includes(value)) return i;
  for (const value of values) for (const i of scope) if (lines[i].includes(value)) return i;
  return -1;
}

const upto = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

export function locate(finding: Finding, files: Files): Located {
  const { path, message } = finding;
  const related = (finding.related ?? []).filter((p) => files.has(p)).map((p) => ({ path: p, line: lineIn(files.get(p)!, message) }));
  const held = files.get(path);
  // A folder, or a page that is missing, is nothing to open, so the failure is the instance's and
  // its message has to name the path itself, as a bare one does already.
  if (held === undefined) return { path: null, line: 0, message: finding.bare ? message : `${path}: ${message}`, related };
  return { path, line: lineIn(held, message), message, related };
}

// Every failure of a model: the checks' findings, or else what the parser alone threw on, which
// is about no page.
export function locatedOf(model: Pick<Model, "findings" | "thrown">, files: Files): Located[] {
  const located = model.findings.map((finding) => locate(finding, files));
  return model.thrown === null ? located : [...located, { path: null, line: 0, message: model.thrown, related: [] }];
}

// The line of a file a message is about, best effort.
function lineIn(held: string | Uint8Array, message: string): number {
  // A failure of an image is about the picture itself — its size, its format — and a picture has
  // no line to land on: the click opens the file, which Obsidian shows.
  if (typeof held !== "string") return 0;
  const lines = held.split("\n");
  const fmEnd = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  const values = [...message.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  // A backticked token is a frontmatter field only inside the frontmatter block; a file with no
  // frontmatter has none for the message to be naming.
  const fields = fmEnd > 0 ? [...message.matchAll(/`([^`]+)`/g)].map((m) => m[1]) : [];

  // A field the message names: its own line, or the line under it that carries the value, which
  // is where an entry of a block sequence sits.
  for (const field of fields) {
    const at = lines.slice(0, fmEnd).findIndex((l) => new RegExp(`^${escape(field)}:`).test(l));
    if (at < 0) continue;
    const scope = [at];
    for (let i = at + 1; i < fmEnd && /^\s+-\s/.test(lines[i]); i++) scope.push(i);
    const hit = seek(lines, scope, values);
    return hit < 0 ? at : hit;
  }

  // A quoted value that opens with "## " is a section anchor, not a location: a body table's
  // and a grouped heading's failures both quote their section before the value that actually
  // failed, and that value can also read earlier in the file — in prose, or in an earlier
  // section — so the search for it starts at the anchor and never before it. Nothing found
  // under the anchor: the anchor's own line is the best answer on offer.
  const heading = values.find((v) => v.startsWith("## "));
  if (heading !== undefined) {
    const at = lines.findIndex((l) => l.trim() === heading);
    if (at >= 0) {
      const hit = seek(lines, upto(at + 1, lines.length), values.filter((v) => v !== heading));
      return hit < 0 ? at : hit;
    }
  }
  const hit = seek(lines, upto(0, lines.length), values);
  return hit < 0 ? 0 : hit;
}
