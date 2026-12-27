import test from "node:test";
import assert from "node:assert/strict";
import { buildModel } from "../src/model.ts";
import type { Finding, Layout } from "../src/model.ts";
import { locate, locatedOf } from "../src/locate.ts";
import { example, EXAMPLE, edited, whole } from "./helpers.ts";

const SEAT = "example/model/seats/backend-engineer.md";
const lineOf = (files: Map<string, string>, file: string, text: string) =>
  files.get(file)!.split("\n").findIndex((l) => l.includes(text));
// The findings of an edited instance, the one place a test takes one from the checks.
const findingsOf = (files: Map<string, string>, layout: Layout = EXAMPLE) => buildModel(files, layout).findings;
// A finding made by hand, for a message whose page is not in the example.
const finding = (path: string, message: string, more: Partial<Finding> = {}): Finding =>
  ({ path, check: "a check", rule: "R16", scope: "page", held: false, message, ...more });
// Where a line reads exactly this, for the cases where an earlier line has it as a prefix.
const lineIs = (files: Map<string, string>, file: string, text: string) =>
  files.get(file)!.split("\n").findIndex((l) => l === text);

test("a scalar reference that does not resolve lands on its field's line", () => {
  const files = edited(example(), SEAT, (t) => t.replace("source: Local", "source: Nowhere"));
  const [failure] = findingsOf(files);
  const at = locate(failure, files);
  assert.equal(at.path, SEAT);
  assert.equal(at.line, lineOf(files, SEAT, "source: Nowhere"));
  assert.ok(!at.message.startsWith(SEAT));
});

test("an entry of a block sequence lands on the entry, not on the key above it", () => {
  const files = edited(example(), SEAT, (t) => t.replace("  - Java Programming", "  - Java Programming\n  - Cobol"));
  const failure = findingsOf(files).find((f) => f.message.includes("Cobol"))!;
  assert.equal(locate(failure, files).line, lineOf(files, SEAT, "- Cobol"));
});

test("an undeclared field lands on the field", () => {
  const files = edited(example(), SEAT, (t) => t.replace("source: Local", "source: Local\nbogus: 1"));
  const failure = findingsOf(files).find((f) => f.message.includes("bogus"))!;
  assert.equal(locate(failure, files).line, lineOf(files, SEAT, "bogus: 1"));
});

const JAVA = "example/model/skills/java-programming.md";
const AGAIN = "example/model/skills/java-programming-again.md";

test("two pages that share a name land on the finding's page, with the other as related", () => {
  const files = example();
  files.set(AGAIN, files.get(JAVA)!);
  const failure = findingsOf(files).find((f) => f.message.includes("share the canonical name"))!;
  const at = locate(failure, files);
  assert.deepEqual([at.path, ...at.related.map((r) => r.path)].sort(), [AGAIN, JAVA].sort());
  // The message is the whole line, since it names both pages itself.
  assert.equal(at.message, failure.message);
  // Each page is opened where the name the message quotes stands.
  assert.equal(at.line, lineIs(files, at.path!, "# Java Programming"));
  assert.equal(at.related[0].line, lineIs(files, at.related[0].path, "# Java Programming"));
});

test("a related page that is no file of the map is left out, since nothing could open it", () => {
  const at = locate(finding(SEAT, "names a page (R4)", { related: ["example/model/gone.md", JAVA] }), example());
  assert.deepEqual(at.related.map((r) => r.path), [JAVA]);
});

test("a page is read from the finding and not from the words of the message", () => {
  const at = locate(finding(SEAT, `${JAVA} is what this message opens with`), example());
  assert.equal(at.path, SEAT);
});

test("a failure about a folder belongs to the instance", () => {
  const files = example();
  files.set("example/model/stray/note.md", "# Stray\n");
  const failure = findingsOf(files).find((f) => f.message.includes("is not a folder of any type"))!;
  assert.equal(failure.path, "example/model/stray");
  const at = locate(failure, files);
  assert.equal(at.path, null);
  assert.ok(at.message.includes("example/model/stray"), at.message);
});

test("a missing page belongs to the instance, and the message still names it", () => {
  const at = locate(finding("example/model/gone.md", "is not there"), example());
  assert.deepEqual(at, { path: null, line: 0, message: "example/model/gone.md: is not there", related: [] });
});

test("what the parser threw on, with nothing found, is one failure of the instance", () => {
  const thrown = "R6: the instance has no identity entity to be its root";
  assert.deepEqual(locatedOf({ findings: [], thrown }, example()), [{ path: null, line: 0, message: thrown, related: [] }]);
});

test("every finding is located once, in the order the checks found them", () => {
  const files = edited(example(), SEAT, (t) => t.replace("source: Local", "source: Nowhere\nbogus: 1"));
  const model = buildModel(files, EXAMPLE);
  const located = locatedOf(model, files);
  assert.equal(located.length, model.failures.length);
  assert.deepEqual(located.map((l) => l.message), model.findings.map((f) => f.message));
});

test("a path with nothing findable in the file falls back to its first line", () => {
  const at = locate(finding(SEAT, "no H1, so nothing derives a filename (R2)"), example());
  assert.deepEqual([at.path, at.line], [SEAT, 0]);
});

const MIRA = "example/model/profiles/mira-halvorsen/mira-halvorsen.md";
const EXPERIENCE = "example/model/profiles/mira-halvorsen/experiences/2018-northwind-atelier.md";

test("a body table row that fails lands on the row, not on the section heading it is quoted beside", () => {
  const files = edited(example(), MIRA, (t) =>
    t.replace(
      "| Domain-Driven Design | Competent |",
      "| Domain-Driven Design | Competent |\n| Cobol Wizardry | Competent |",
    ),
  );
  const failure = findingsOf(files).find((f) => f.message.includes("Cobol Wizardry"))!;
  const at = locate(failure, files);
  assert.equal(at.path, MIRA);
  assert.equal(at.line, lineOf(files, MIRA, "| Cobol Wizardry"));
  assert.notEqual(at.line, lineOf(files, MIRA, "## Skills"));
});

test("the same value read earlier in the file does not fool the section anchor", () => {
  const files = edited(example(), MIRA, (t) => {
    const withMention = t.replace(
      "> Backend engineer who ended up owning the parts nobody else wanted to.",
      "> Backend engineer who ended up owning the parts nobody else wanted to. Once tried Cobol Wizardry.",
    );
    return withMention.replace(
      "| Domain-Driven Design | Competent |",
      "| Domain-Driven Design | Competent |\n| Cobol Wizardry | Competent |",
    );
  });
  const failure = findingsOf(files).find((f) => f.message.includes("Cobol Wizardry"))!;
  const at = locate(failure, files);
  assert.equal(at.line, lineOf(files, MIRA, "| Cobol Wizardry"));
});

test("a grouped heading that fails lands on the heading, not on the section it groups", () => {
  const files = edited(example(), EXPERIENCE, (t) => t.replace("### Delivery", "### Nonsense"));
  const failure = findingsOf(files).find((f) => f.message.includes("Nonsense"))!;
  const at = locate(failure, files);
  assert.equal(at.path, EXPERIENCE);
  assert.equal(at.line, lineOf(files, EXPERIENCE, "### Nonsense"));
});

test("a list entry that reads as the prefix of an earlier entry lands on itself", () => {
  const files = edited(example(), SEAT, (t) => t.replace("  - Java Programming", "  - Java Programming\n  - Java"));
  const failure = findingsOf(files).find((f) => f.message.includes('"Java"'))!;
  const at = locate(failure, files);
  assert.equal(at.path, SEAT);
  assert.equal(at.line, lineIs(files, SEAT, "  - Java"));
});

test("a table cell whose text also reads inside an earlier row lands on its own row", () => {
  const files = edited(example(), MIRA, (t) =>
    t.replace(
      "| Domain-Driven Design | Competent |",
      "| Domain-Driven Design | Competent |\n| Ja | Expert |",
    ),
  );
  const failure = findingsOf(files).find((f) => f.message.includes('"Ja"'))!;
  const at = locate(failure, files);
  assert.equal(at.path, MIRA);
  assert.equal(at.line, lineIs(files, MIRA, "| Ja | Expert |"));
});

test("a one-letter entry lands on itself, not on an earlier frontmatter value holding the letter", () => {
  const files = edited(example(), MIRA, (t) => t.replace("  - Backend Engineer", "  - Backend Engineer\n  - G"));
  // Before core 0.56.0 the failure names no field, and the search has nothing to scope it; since,
  // it names `seats`, and the letter must still be found under it, not in an earlier value.
  const failure = findingsOf(files).find((f) => /resolves to nothing|names no entity/.test(f.message))!;
  const at = locate(failure, files);
  assert.equal(at.path, MIRA);
  assert.equal(at.line, lineIs(files, MIRA, "  - G"));
});

test("a path with a space in it maps to its file", () => {
  // What Obsidian's own "new note" naming produces: a copy of a real skill beside it.
  const files = example();
  const copy = "example/model/skills/Java Programming 2.md";
  files.set(copy, files.get("example/model/skills/java-programming.md")!);
  const failure = findingsOf(files).find((f) => f.path === copy)!;
  const at = locate(failure, files);
  assert.equal(at.path, copy);
  assert.ok(!at.message.startsWith(copy));
});

// Core 0.30.0 moved a profile's facts into an Evidence table whose last column is a qualifier
// naming one of the profile's own experiences. A qualifier that names nothing is reported by two
// checks, R16 that it resolves nowhere and R5 that it is not the profile's own; both land on the
// row that holds it and neither on the section, which is what the pane and the tint rely on.
test("a qualifier cell that fails lands on its row in the Evidence table, for every check that reports it", () => {
  const files = edited(example(), MIRA, (t) => t.replace("| Splitting the billing domain |", "| A period that never was |"));
  const failures = findingsOf(files).filter((f) => f.message.includes("A period that never was"));
  assert.ok(failures.length >= 1);
  for (const failure of failures) {
    const at = locate(failure, files);
    assert.equal(at.path, MIRA);
    assert.equal(at.line, lineOf(files, MIRA, "| A period that never was |"));
  }
});

// A join failure quotes two cells of the row at fault, the skill and the experience, and the
// skill alone reads on every row under that claim. The row that carries both is the row meant.
test("a failure that quotes two cells of one row lands on that row, not on the first to carry one", () => {
  const page = ["---", "source: Local", "---", "", "# Ada", "", "## Evidence", "",
    "| Skill | What it shows | Experience |", "| --- | --- | --- |",
    "| Java | Built the first. | Alpha |", "| Java | Built the second. | Beta |", "| Talks | Spoke. | Beta |", ""].join("\n");
  const files = new Map([["model/profiles/ada/ada.md", page]]);
  const failure = finding("model/profiles/ada/ada.md", 'a row of "## Evidence" under "Java" names `Experience` "Beta", and model/profiles/ada/experiences/beta.md does not list "Java" in `skills`; the schema declares that it does (R16)');
  assert.equal(locate(failure, files).line, 11);
});

// Core 0.40.0: a failure about a question's row quotes the cell it is about, and lands on its row.
test("a failure about a question row lands on that row", () => {
  const WHO = "example/model/questions/who-split-billing-out-of-the-monolith.md";
  const files = edited(example(), WHO, (t) => t.replace("| Mira Halvorsen |", "| Mira Nobody |"));
  const failures = buildModel(whole(files), EXAMPLE).findings;
  assert.equal(failures.length, 1);
  const at = locate(failures[0], files);
  assert.equal(at.path, WHO);
  assert.equal(files.get(WHO)!.split("\n")[at.line], "| experience | Splitting the billing domain | Mira Nobody | the period |");
});
