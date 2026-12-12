import test from "node:test";
import assert from "node:assert/strict";
import { uuidv7 } from "@companygraph/meta-model/ids";
import { buildModel, concerns, namesByType, schemaKeyOf, schemasOf, typeOf } from "../src/model.ts";
import { example, EXAMPLE, reference, REFERENCE, edited, whole, wholePacked, packed, PACKED, CONTEXT } from "./helpers.ts";

const SEAT = "example/model/seats/backend-engineer.md";

test("the example passes and parses", () => {
  const m = buildModel(whole(example()), EXAMPLE);
  assert.deepEqual(m.failures, []);
  assert.deepEqual(m.skipped, []);
  assert.ok(m.graph);
  assert.deepEqual(namesByType(m.graph!).get("source"), ["Google Workspace", "Local"]);
});

test("the reference instance passes and parses, in its own layout", () => {
  const m = buildModel(whole(reference()), REFERENCE);
  assert.deepEqual(m.failures, []);
  assert.ok(m.graph);
});

// Core 0.55.0, and the reason this task exists: a phase's `## If not met` table names, for each
// outcome, the phase the work goes back to, and may leave `Leads to` empty to say the process
// stops there. The parser bundled before this release read that empty cell the way it read any
// other ref cell, and threw R4 on it instead of building the graph — so a vault with the tables
// lost completion, name marks and the references pane over the whole vault, not only the one
// phase. Release is the example's last phase, and its `## If not met` row leaves `Leads to`
// empty by design, so the graph must still build and the row must report no failure of its own.
const RELEASE = "example/model/processes/delivery/phases/release.md";
test("a phase's `## If not met` row with an empty `Leads to` stops the process, and the graph still builds", () => {
  const m = buildModel(whole(example()), EXAMPLE);
  assert.ok(m.graph);
  assert.deepEqual(m.failures.filter((f) => f.startsWith(RELEASE)), []);
});

test("an unresolvable reference is reported once: the checks speak, the parser's throw is dropped", () => {
  const m = buildModel(whole(edited(example(), SEAT, (t) => t.replace("source: Local", "source: Nowhere"))), EXAMPLE);
  assert.equal(m.graph, null);
  assert.equal(m.failures.length, 1);
  assert.ok(m.failures[0].startsWith(SEAT + ": "));
});

test("a core with a schema missing names the type as skipped", () => {
  const files = example();
  files.delete("core/skill-schema.md");
  assert.ok(buildModel(whole(files), EXAMPLE).skipped.includes("skill"));
});

test("an empty note in a type folder is never offered as a name", () => {
  const files = example();
  files.set("example/model/skills/untitled.md", "");
  const m = buildModel(whole(files), EXAMPLE);
  // The empty note fails the checks and the graph parses all the same, which is what puts an
  // entity named "" in front of completion.
  assert.ok(m.failures.length > 0);
  assert.ok(m.graph);
  assert.deepEqual(namesByType(m.graph!).get("skill"), ["Domain-Driven Design", "Java Programming", "Product Discovery"]);
});

test("two processes whose phases share their names are valid, as core 0.31.0 has it", () => {
  // This case served, until core 0.31.0, as the one where the parser threw and the checks found
  // nothing: a phase's name was unique across the instance. Since that release a name of an owned
  // type is unique within its owner, so it parses and passes, and the parser and the checks agree
  // by design; no real input is known any more on which the parser alone speaks. buildModel still
  // shows the parser's own message when the checks found nothing, as a defence and not a case.
  // A page copied to start another takes an id of its own (R18), as `companygraph id` gives it.
  const files = example();
  const from = "example/model/processes/delivery/";
  const fresh = (text: string) => text.replace(/^id: .*$/m, `id: ${uuidv7()}`);
  for (const [path, text] of [...files])
    if (path.startsWith(from))
      files.set(
        path.replace(from, "example/model/processes/review/").replace("/delivery.md", "/review.md"),
        fresh(path.endsWith("/delivery.md") ? text.replace("# Delivery", "# Review") : text),
      );
  const m = buildModel(whole(files), EXAMPLE);
  assert.deepEqual(m.failures, []);
  assert.ok(m.graph);
});
test("a required section renamed is reported once, by the heading the schema expects (core 0.31.1)", () => {
  const LEVEL = "example/model/proficiency-levels/expert.md";
  const files = edited(example(), LEVEL, (t) => t.replace("## What it means", "## What it is"));
  const m = buildModel(whole(files), EXAMPLE);
  assert.deepEqual(m.failures, [
    `${LEVEL}: no \`## What it means\`, which proficiency-level-schema.md requires`,
  ]);
  // A section of the page's own breaks nothing, so the graph still parses.
  assert.ok(m.graph);
});

test("a heading only the frontmatter holds is no section, for the checks as for the editor (0.31.2)", () => {
  // Until 0.31.2 the checks read a YAML comment that looked like a required heading as the section,
  // while the parser and this plugin's heading marks did not. Now the pane and the marks agree.
  const LEVEL = "example/model/proficiency-levels/expert.md";
  const files = edited(example(), LEVEL, (t) =>
    t.replace(/\n## What it means\n[\s\S]*$/, "\n").replace(/^---\n/, "---\n## What it means\n"),
  );
  assert.deepEqual(buildModel(whole(files), EXAMPLE).failures, [
    `${LEVEL}: no \`## What it means\`, which proficiency-level-schema.md requires`,
  ]);
});

// Core 0.40.0: the checks the re-pin brings hold a question's row cell by cell (R4, R9), and the
// plugin reports what they say; the parser's own throw on the same row is dropped, as for any row.
const WHO = "example/model/questions/who-split-billing-out-of-the-monolith.md";

test("a question row naming an owner that is not there fails by name, and the graph does not parse", () => {
  const m = buildModel(whole(edited(example(), WHO, (t) => t.replace("| Mira Halvorsen |", "| Mira Nobody |"))), EXAMPLE);
  assert.equal(m.graph, null);
  assert.deepEqual(m.failures, [`${WHO}: \`Entity\` in "## Rests on" names "Mira Nobody" as its owner, which names no profile in example/model/ (R4)`]);
});

test("a question row whose type is owned and whose owner is blank fails by name", () => {
  const m = buildModel(whole(edited(example(), WHO, (t) => t.replace("| Mira Halvorsen |", "| |"))), EXAMPLE);
  assert.equal(m.failures.length, 1);
  assert.match(m.failures[0], /which a profile owns, and the row names no profile \(R4\)$/);
});

// The software pack (meta-model 0.68.0): its schemas sit at `<units>/software/`, beside core's.
test("the pack's schemas are read beside core's, under a key that names the pack", () => {
  const schemas = schemasOf(packed(), PACKED);
  assert.ok(schemas.has("software/bounded-context-schema.md"));
  assert.ok(schemas.has("seat-schema.md"));
  assert.ok(![...schemas.keys()].some((k) => k.startsWith("meta/")));
});

test("an instance with a bounded context passes the checks with its packs and fails without them", () => {
  const files = wholePacked(packed());
  const taken = buildModel(files, PACKED);
  assert.deepEqual(taken.failures, []);
  assert.ok(taken.graph?.entities.some((e) => e.type === "bounded-context" && e.name === "Resolution"));
  const without = buildModel(files, REFERENCE);
  assert.ok(without.failures.some((f) => f.includes("bounded-contexts")), without.failures.join("\n"));
});

test("an instance that takes no pack is read as before", () => {
  assert.deepEqual(buildModel(whole(reference()), REFERENCE).failures, []);
  assert.deepEqual([...schemasOf(reference(), REFERENCE).keys()].filter((k) => k.includes("/")), []);
});

// Meta-model 0.86.0, 0.89.0, 0.94.0 and 0.100.0: the example takes the organization, landscape, requirements and flow packs, and its
// groups, jobs, group kinds, systems, use cases and requirements are read against the packs' schemas beside core's;
// since 0.95.0 its requirement and its use case each name a realization level of the pack's.
test("the example takes the organization, landscape, requirements and flow packs, and its pages are read against the packs' schemas", () => {
  assert.deepEqual(buildModel(whole(example()), EXAMPLE).failures, []);
  assert.deepEqual([...schemasOf(example(), EXAMPLE).keys()].filter((k) => k.includes("/")).sort(),
    [
      "flow/flow-data-object-schema.md",
      "flow/flow-schema.md",
      "flow/step-kind-schema.md",
      "flow/step-schema.md",
      "landscape/data-object-schema.md",
      "landscape/environment-schema.md",
      "landscape/service-schema.md",
      "landscape/system-kind-schema.md",
      "landscape/system-schema.md",
      "organization/group-kind-schema.md",
      "organization/group-schema.md",
      "organization/job-schema.md",
      "requirements/requirement-realization-schema.md",
      "requirements/requirement-schema.md",
      "requirements/use-case-realization-schema.md",
      "requirements/use-case-schema.md",
    ]);
  assert.equal(typeOf("example/model/groups/billing-run-team.md", EXAMPLE), "group");
});

test("a pack type is found by its path, and a core type still is", () => {
  assert.equal(typeOf(CONTEXT, PACKED), "bounded-context");
  assert.equal(typeOf("model/skills/x.md", PACKED), "skill");
  assert.equal(typeOf(CONTEXT, REFERENCE), null);
  assert.equal(schemaKeyOf("bounded-context", PACKED), "software/bounded-context-schema.md");
  assert.equal(schemaKeyOf("skill", PACKED), "skill-schema.md");
});

test("a file under a pack's folder concerns the checks, and one outside the three folders does not", () => {
  assert.ok(concerns("meta/software/aggregate-schema.md", PACKED));
  assert.ok(!concerns("meta/software/aggregate-schema.md", REFERENCE));
  assert.ok(concerns("meta/core/seat-schema.md", PACKED));
  assert.ok(concerns(CONTEXT, REFERENCE));
  assert.ok(!concerns("notes/today.md", PACKED));
});
