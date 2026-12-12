import test from "node:test";
import assert from "node:assert/strict";
import { buildModel, namesByType, schemasOf, typeOf, typesOf } from "../src/model.ts";
import { vocabularyOf } from "../src/vocabulary.ts";
import { absentFields, candidatesFor, cursorAfter, entersThrough, propertyCandidates } from "../src/candidates.ts";
import { namedOf, namesIn } from "../src/scope.ts";
import { example, EXAMPLE, packed, PACKED, CONTEXT, whole, wholePacked } from "./helpers.ts";

const files = example();
const vocabulary = vocabularyOf(schemasOf(files, EXAMPLE));
const names = namesByType(buildModel(files, EXAMPLE).graph!);
const profile = vocabulary.get("profile")!;
const labels = (c: { label: string }[]) => c.map((x) => x.label);

test("a reference value offers the names of its type, those starting with what is typed first", () => {
  const c = candidatesFor({ kind: "value", field: "source", typed: "lo", start: 8, item: false, glued: false }, profile, names, []);
  assert.deepEqual(c, [{ label: "Local", insert: "Local" }]);
});

test("a name of another type is never offered", () => {
  const c = candidatesFor({ kind: "value", field: "seats", typed: "e", start: 4, item: true, glued: false }, profile, names, []);
  assert.deepEqual(labels(c), ["Backend Engineer", "Reviewer"]);
});

test("an enum value offers what the schema permits", () => {
  const c = candidatesFor({ kind: "value", field: "nature", typed: "", start: 8, item: false, glued: false }, profile, names, []);
  assert.deepEqual(labels(c), ["human", "agent"]);
});

test("a key offers what the file lacks, required first, and a list opens its first entry", () => {
  const lines = ["---", "source: Local", "", "---"];
  // `e` is in source, seats and others; source is in the file, so it is not offered.
  const o = candidatesFor({ kind: "key", typed: "e", start: 0 }, profile, names, lines);
  assert.ok(!labels(o).some((l) => l.startsWith("source ")));
  assert.equal(o.find((x) => x.label === "seats")!.insert, "seats:\n  - ");
  // `a` is in nature and in optional fields; the required one leads.
  const a = candidatesFor({ kind: "key", typed: "a", start: 0 }, profile, names, lines);
  assert.equal(a[0].label, "nature (required)");
});

test("a cell offers by the column's declaration", () => {
  const c = candidatesFor({ kind: "cell", section: "Skills", column: "Level", typed: "pro", start: 0 }, profile, names, []);
  assert.deepEqual(labels(c), ["Proficient"]);
  assert.deepEqual(candidatesFor({ kind: "cell", section: "Skills", column: "Evidence", typed: "", start: 0 }, profile, names, []), []);
});

// Meta-model 0.95.0: a requirement and a use case name how far they are realized, each among its own type's levels,
// and an Evidence row says whether it satisfies or verifies.
test("a realization offers the levels of its own type, and an Evidence row's Shows what the schema permits", () => {
  const requirement = vocabulary.get("requirement")!;
  const useCase = vocabulary.get("use-case")!;
  const value = { kind: "value" as const, field: "realization", typed: "", start: 13, item: false, glued: false };
  assert.deepEqual(labels(candidatesFor(value, requirement, names, [])).sort(), ["Built", "Not started", "Verified"]);
  assert.deepEqual(labels(candidatesFor(value, useCase, names, [])).sort(), ["Main scenario runs", "Not started", "Runs end to end"]);
  const shows = { kind: "cell" as const, section: "Evidence", column: "Shows", typed: "", start: 0 };
  assert.deepEqual(labels(candidatesFor(shows, requirement, names, [])), ["satisfies", "verifies"]);
  assert.deepEqual(labels(candidatesFor(shows, useCase, names, [])), ["satisfies", "verifies"]);
});

test("a heading offers the sections the file lacks", () => {
  const c = candidatesFor({ kind: "heading", typed: "", start: 3 }, profile, names, ["## Skills", "## "]);
  assert.ok(!labels(c).some((l) => l.startsWith("Skills")));
  assert.ok(c.length > 0);
});

test("with no parsed graph there are no names, and enum values still come", () => {
  const none = new Map<string, string[]>();
  assert.deepEqual(candidatesFor({ kind: "value", field: "source", typed: "", start: 0, item: false, glued: false }, profile, none, []), []);
  assert.equal(candidatesFor({ kind: "value", field: "nature", typed: "", start: 0, item: false, glued: false }, profile, none, []).length, 2);
});

test("a heading already present with two spaces after the ## is not offered again", () => {
  const c = candidatesFor({ kind: "heading", typed: "", start: 3 }, profile, names, ["##  Summary", "## "]);
  assert.ok(!labels(c).some((l) => l.startsWith("Summary")));
});

test("a list field offers its names on an entry of the list and not on the key's own line", () => {
  const key = { kind: "value", field: "seats", typed: "", start: 7, item: false, glued: false } as const;
  assert.deepEqual(candidatesFor(key, profile, names, []), []);
  assert.deepEqual(labels(candidatesFor({ ...key, typed: "e", item: true }, profile, names, [])), ["Backend Engineer", "Reviewer"]);
});

const seat = vocabulary.get("seat")!;
const prefixed = new Map([["skill", ["Java", "JavaScript"]]]);

test("a name typed in full leaves nothing to complete, though a longer name still matches it", () => {
  const c = candidatesFor({ kind: "value", field: "requires", typed: "Java", start: 4, item: true, glued: false }, seat, prefixed, []);
  assert.deepEqual(c, []);
});

test("a name typed in part still offers every name it could become", () => {
  const c = candidatesFor({ kind: "value", field: "requires", typed: "Jav", start: 4, item: true, glued: false }, seat, prefixed, []);
  assert.deepEqual(labels(c), ["Java", "JavaScript"]);
});

test("a heading typed in full leaves nothing to complete", () => {
  assert.deepEqual(candidatesFor({ kind: "heading", typed: "Skills", start: 3 }, profile, names, ["## Skills"]), []);
});

test("a heading typed in part is still offered, though the line it is on already reads as a section", () => {
  const c = candidatesFor({ kind: "heading", typed: "Sum", start: 3 }, profile, names, ["## Sum"]);
  assert.deepEqual(labels(c), ["Summary"]);
});

test("the cursor after an insert sits at its end, on the last line it wrote", () => {
  assert.deepEqual(cursorAfter({ line: 3, ch: 8 }, "Local"), { line: 3, ch: 13 });
  assert.deepEqual(cursorAfter({ line: 3, ch: 0 }, "seats:\n  - "), { line: 4, ch: 4 });
  assert.deepEqual(cursorAfter({ line: 0, ch: 2 }, ""), { line: 0, ch: 2 });
});

// Found in the first run inside Obsidian: with the cursor directly after the colon, accepting
// wrote `source:Local`, which YAML reads as one bare word and no field at all.
test("a value written directly after the colon brings its own space", () => {
  const c = candidatesFor({ kind: "value", field: "source", typed: "lo", start: 7, item: false, glued: true }, profile, names, []);
  assert.deepEqual(c, [{ label: "Local", insert: " Local" }]);
});

test("a glued value typed in full still leaves nothing to complete", () => {
  const c = candidatesFor({ kind: "value", field: "source", typed: "Local", start: 7, item: false, glued: true }, profile, names, []);
  assert.deepEqual(c, []);
});

// Also from that run: on an empty entry of a list the popup opened, and the Enter meant to end
// the list inserted the first name instead. Where Enter belongs to the editor, nothing is
// offered until something is typed; after `key: ` and after `## ` the position itself asks.
// The second thing the owner said about an empty entry: with nothing shown until a letter is
// typed, he could not see what the list may hold. So an empty entry and an empty cell offer
// everything they could hold, like any other position, and whether Enter belongs to the editor
// there is a separate question with its own answer below.
test("an empty list entry and an empty cell offer everything they could hold", () => {
  const entry = { kind: "value", field: "seats", typed: "", start: 4, item: true, glued: false } as const;
  assert.deepEqual(labels(candidatesFor(entry, profile, names, [])), ["Backend Engineer", "Reviewer"]);
  const cell = { kind: "cell", section: "Skills", column: "Level", typed: " ", start: 0 } as const;
  assert.equal(candidatesFor(cell, profile, names, []).length, 4);
});

// The first thing he said: on an empty entry, Enter ends the list, and a popup that takes it
// writes a name nobody chose. Where nothing is typed on an entry or in a cell, Enter is the
// editor's, popup or not; everywhere else it accepts.
test("Enter belongs to the editor on an empty list entry and in an empty cell, and nowhere else", () => {
  assert.equal(entersThrough({ kind: "value", field: "seats", typed: "", start: 4, item: true, glued: false }), true);
  assert.equal(entersThrough({ kind: "cell", section: "Skills", column: "Level", typed: "  ", start: 0 }), true);
  assert.equal(entersThrough({ kind: "value", field: "seats", typed: "Re", start: 4, item: true, glued: false }), false);
  assert.equal(entersThrough({ kind: "value", field: "source", typed: "", start: 8, item: false, glued: false }), false);
  assert.equal(entersThrough({ kind: "key", typed: "", start: 0 }), false);
  assert.equal(entersThrough({ kind: "heading", typed: "", start: 3 }), false);
});

// Once the list is a table's, Tab matters as much as Enter: it moves to the next cell, and a
// popup that accepted on it would fill every empty cell one tabs through. So the rule is one for
// both keys: while nothing is typed they are the editor's, until an arrow key has moved in the
// list, which is choosing, and from then on they accept.
test("moving in the list with an arrow key is choosing, and then the key accepts even with nothing typed", () => {
  const entry = { kind: "value", field: "seats", typed: "", start: 4, item: true, glued: false } as const;
  const cell = { kind: "cell", section: "Skills", column: "Level", typed: "", start: 0 } as const;
  assert.equal(entersThrough(entry, false), true);
  assert.equal(entersThrough(entry, true), false);
  assert.equal(entersThrough(cell, false), true);
  assert.equal(entersThrough(cell, true), false);
});

// The owner, in the trial: "without typing s for source-id, I may not know the keys". An empty
// key line is how the fields a file may still take are found at all, so it offers by itself.
test("an empty key line offers every field the file lacks, required first", () => {
  // Every page carries its id since core 0.49.0 (R18), so the page here does too.
  const lines = ["---", "id: 01a02f53-2408-7291-ac16-087fcdee4d71", "source: Local", "", "---"];
  const c = candidatesFor({ kind: "key", typed: "", start: 0 }, profile, names, lines);
  assert.equal(c[0].label, "nature (required)");
  assert.ok(!labels(c).some((l) => l.startsWith("source ")));
  assert.ok(labels(c).includes("seats"));
});

// One decision, two callers: the key popup in Source mode and the Add a field picker, which is
// how a field is added from the Properties widget, where Obsidian's own list knows no schema.
test("the fields a file may still take are those its schema declares and it lacks, required first", () => {
  const lines = ["---", "id: 01a02f53-2408-7291-ac16-087fcdee4d71", "source: Local", "seats:", "  - Reviewer", "---", "", "# Mira", "nature: not a field down here"];
  const absent = absentFields(profile, lines);
  assert.equal(absent[0].name, "nature");
  assert.ok(absent[0].required);
  assert.ok(!absent.some((f) => f.name === "id" || f.name === "source" || f.name === "seats"));
  assert.ok(absent.some((f) => f.name === "source-id"));
  assert.deepEqual(absentFields(profile, ["# No frontmatter"]).map((f) => f.name), profile.fields.filter((f) => f.required).concat(profile.fields.filter((f) => !f.required)).map((f) => f.name));
});

test("a grouped heading offers what the section's schema names, less what the section carries", () => {
  const experience = vocabulary.get("experience")!;
  const kinds = names.get("achievement-kind")!;
  assert.ok(kinds.length >= 2);
  const lines = ["# A", "", "## Achievements", "", `### ${kinds[0]}`, "", "- Did it.", "", "### "];
  const c = candidatesFor({ kind: "grouped", section: "Achievements", typed: "", start: 4 }, experience, names, lines);
  assert.deepEqual(labels(c), kinds.slice(1));
  // A section its schema does not declare grouped offers nothing.
  assert.deepEqual(candidatesFor({ kind: "grouped", section: "Summary", typed: "", start: 4 }, experience, names, lines), []);
});

test("a grouped heading typed in full is complete, and nothing replaces it on Enter", () => {
  const experience = vocabulary.get("experience")!;
  const kinds = names.get("achievement-kind")!;
  const lines = ["# A", "", "## Achievements", "", `### ${kinds[0]}`];
  assert.deepEqual(candidatesFor({ kind: "grouped", section: "Achievements", typed: kinds[0], start: 4 }, experience, names, lines), []);
});

// The Properties widget in Live Preview: a declared field offers from the schema, less what the
// list holds, and a plain field is left to Obsidian.
test("a widget input offers the type's names less the pills it holds, an enum its values, an image the pictures beside the note", () => {
  const seats = profile.fields.find((f) => f.name === "seats")!;
  assert.deepEqual(propertyCandidates(seats, "", names, ["Reviewer"], []), ["Backend Engineer"]);
  assert.deepEqual(propertyCandidates(seats, "rev", names, [], []), ["Reviewer"]);
  assert.deepEqual(propertyCandidates(seats, "", names, ["Backend Engineer", "Reviewer"], []), []);
  const nature = profile.fields.find((f) => f.name === "nature")!;
  assert.deepEqual(propertyCandidates(nature, "", names, [], []), ["human", "agent"]);
  const image = profile.fields.find((f) => f.name === "image")!;
  assert.deepEqual(propertyCandidates(image, "", names, [], ["ai-agent.md", "ai-agent.png", "notes.txt", "photo.jpg"]), ["ai-agent.png", "photo.jpg"]);
  const location = profile.fields.find((f) => f.name === "location")!;
  assert.equal(propertyCandidates(location, "", names, [], []), null);
});

// A question's Rests on (core 0.40.0): what each of its columns offers is read from the row, and
// from every entity the model holds, which is what suggest.ts hands in.
const every = namedOf(buildModel(files, EXAMPLE).graph!);
const question = vocabulary.get("question")!;
const rests = (column: string, row: Record<string, string>, typed = "") =>
  labels(candidatesFor({ kind: "cell", section: "Rests on", column, typed, start: 0, row }, question, names, [], every));

test("the Type column offers the types the vault's core declares", () => {
  const types = rests("Type", { Type: "", Entity: "", Owner: "", For: "" });
  assert.deepEqual(types, [...vocabulary.keys()].sort((a, b) => a.localeCompare(b)));
  assert.ok(types.includes("experience") && types.includes("question"));
  assert.deepEqual(rests("Type", { Type: "exp" }, "exp"), ["experience", "experience-kind"]);
});

test("the Entity column offers the names of the row's type, within the row's owner where the type is owned", () => {
  assert.deepEqual(rests("Entity", { Type: "experience", Owner: "Mira Halvorsen" }), ["Rebuilding the order pipeline", "Splitting the billing domain"]);
  assert.equal(rests("Entity", { Type: "`experience`", Owner: "`Tomas Reyes`" }).length, 3);
  assert.deepEqual(rests("Entity", { Type: "experience", Owner: "" }), [], "an owned type waits for its owner");
  assert.deepEqual(rests("Entity", { Type: "feature", Owner: "" }), names.get("feature"));
  assert.deepEqual(rests("Entity", { Type: "", Owner: "" }), [], "no type, nothing to offer");
});

test("the Owner column offers the names of the type that owns the row's type, and nothing for an unowned one", () => {
  assert.deepEqual(rests("Owner", { Type: "experience" }), names.get("profile"));
  assert.deepEqual(rests("Owner", { Type: "feature" }), []);
});

test("a Rests on cell with no row read, or no entities handed in, offers no names rather than guess", () => {
  assert.deepEqual(labels(candidatesFor({ kind: "cell", section: "Rests on", column: "Entity", typed: "", start: 0 }, question, names, [], every)), []);
  assert.deepEqual(labels(candidatesFor({ kind: "cell", section: "Rests on", column: "Entity", typed: "", start: 0, row: { Type: "experience", Owner: "Mira Halvorsen" } }, question, names, [])), []);
});

// A note of a pack's type (software, meta-model 0.68.0) is completed like a core one: its type is
// found from its path, its fields are the pack schema's, and the names offered are those it may
// use, where an owned type's names stay within the context the note is in.
test("a pack note is completed from its pack schema, and an owned type's names stay within their context", () => {
  const notes = packed();
  const pv = vocabularyOf(schemasOf(notes, PACKED));
  const type = typeOf(CONTEXT, PACKED)!;
  assert.equal(type, "bounded-context");
  const pnames = namesByType(buildModel(wholePacked(notes), PACKED).graph!);
  const value = candidatesFor({ kind: "value", field: "realizes", typed: "co", start: 4, item: true, glued: false }, pv.get(type)!, pnames, []);
  assert.deepEqual(labels(value), ["Core"]);
  const enumValue = candidatesFor({ kind: "value", field: "classification", typed: "", start: 16, item: false, glued: false }, pv.get(type)!, pnames, []);
  assert.deepEqual(labels(enumValue), ["core", "supporting", "generic"]);
  const named = [
    { id: "1", address: "a", type: "aggregate", name: "Lookup", path: "model/bounded-contexts/a/aggregates/lookup.md" },
    { id: "2", address: "b", type: "aggregate", name: "Billing Run", path: "model/bounded-contexts/b/aggregates/billing-run.md" },
  ];
  const from = "model/bounded-contexts/a/concept-designs/edge.md";
  assert.deepEqual(namesIn(named, from, "model", typesOf(PACKED)).get("aggregate"), ["Lookup"]);
  assert.deepEqual(namesIn(named, from, "model").get("aggregate"), ["Billing Run", "Lookup"]);
});

// Meta-model 0.100.0: the flow pack's step is completed from its schema, within its own flow. The
// names a note may use are those `namesIn` gives it, as the editor hands them to `candidatesFor`.
const FLOW = "example/model/flows/build-a-change";
const WRITE = `${FLOW}/steps/write-the-change.md`;
const SENDER = `${FLOW}/steps/change-handed-to-release.md`;
const step = vocabulary.get("step")!;
const flowNames = (from: string) => namesIn(every, from, EXAMPLE.model, typesOf(EXAMPLE));
const stepCell = (from: string, section: string, column: string, row?: Record<string, string>, typed = "") =>
  labels(candidatesFor({ kind: "cell", section, column, typed, start: 0, row }, step, flowNames(from), [], every));
const stepValue = (field: string, typed = "") =>
  labels(candidatesFor({ kind: "value", field, typed, start: 0, item: false, glued: false }, step, flowNames(WRITE), []));

test("Leads to offers the steps of the step's own flow and none of another flow's", () => {
  assert.deepEqual(stepCell(WRITE, "Leads to", "Step"), [
    "Change handed to release",
    "Fix the findings",
    "Read the draft page",
    "Review the change",
    "Run the suite",
    "Specification approved",
    "Write the change",
    "Write the draft page",
  ]);
  assert.ok(!stepCell(WRITE, "Leads to", "Step").includes("Release requested"));
  assert.deepEqual(stepCell(WRITE, "Leads to", "Step", undefined, "run"), ["Run the suite"]);
  // From a step of another flow the same cell offers that flow's steps.
  assert.ok(stepCell("example/model/flows/publish-a-release/steps/release-requested.md", "Leads to", "Step").includes("Publish the page"));
  assert.ok(!stepCell("example/model/flows/publish-a-release/steps/release-requested.md", "Leads to", "Step").includes("Run the suite"));
});

test("Data offers the data objects of the step's own flow, and Access its two values", () => {
  assert.deepEqual(stepCell(WRITE, "Data", "Data object"), ["Draft page", "Review findings", "Reviewed change", "Specification"]);
  assert.deepEqual(stepCell(WRITE, "Data", "Access"), ["reads", "writes"]);
});

test("a Sends row offers step and flow as its Type, the flows as its Owner and the steps the row names as its Entity", () => {
  assert.deepEqual(stepCell(SENDER, "Sends", "Type"), ["step", "flow"]);
  assert.deepEqual(stepCell(SENDER, "Sends", "Owner", { Type: "step" }), ["Build a change", "Credit a charge", "Publish a release"]);
  assert.deepEqual(stepCell(SENDER, "Sends", "Entity", { Type: "step", Owner: "Publish a release" }), [
    "Change released",
    "Merge and tag the release",
    "Publish the page",
    "Release requested",
    "Watch the release",
  ]);
  // A flow is no one's, so the Entity of a `flow` row names every flow and its Owner cell waits for nothing.
  assert.deepEqual(stepCell(SENDER, "Sends", "Entity", { Type: "flow", Owner: "" }), ["Build a change", "Credit a charge", "Publish a release"]);
  assert.deepEqual(stepCell(SENDER, "Sends", "Owner", { Type: "flow" }), []);
  assert.deepEqual(stepCell(SENDER, "Sends", "Entity", { Type: "step", Owner: "" }), [], "an owned type waits for its owner");
});

test("a step's kind offers the step kinds, calls the flows and split its value", () => {
  assert.deepEqual(stepValue("kind"), ["Automated step", "End", "Message received", "Message sent", "Start", "Task"]);
  assert.deepEqual(stepValue("calls"), ["Build a change", "Credit a charge", "Publish a release"]);
  assert.deepEqual(stepValue("split"), ["parallel"]);
  assert.deepEqual(stepValue("join"), ["parallel"]);
  assert.deepEqual(stepValue("kind", "mess"), ["Message received", "Message sent"]);
});
