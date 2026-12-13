import test from "node:test";
import assert from "node:assert/strict";
import { checkInstance, nameCellsOf } from "@companygraph/meta-model/checks";
import { buildModel, schemasOf, typesOf } from "../src/model.ts";
import type { Files, Layout } from "../src/model.ts";
import { vocabularyOf } from "../src/vocabulary.ts";
import { namedOf } from "../src/scope.ts";
import { cellMentions, deletePlan, referencesTo, renamePlan } from "../src/refactor.ts";
import type { RenamePlan } from "../src/refactor.ts";
import { edited, example, EXAMPLE, reference, REFERENCE, whole, wholePacked, packed, PACKED } from "./helpers.ts";

const setup = (files: Map<string, string>, layout: Layout) => {
  const all = layout === PACKED ? wholePacked : whole;
  const graph = buildModel(all(files), layout).graph!;
  const named = namedOf(graph);
  return {
    graph,
    files,
    paths: new Set(all(files).keys()),
    named,
    vocabulary: vocabularyOf(schemasOf(files, layout)),
    model: layout.model,
    types: typesOf(layout),
  };
};
const entity = (named: ReturnType<typeof namedOf>, type: string, name: string) => named.find((n) => n.type === type && n.name === name)!;

// The files after a plan is carried out, as the vault would hold them: every key under a moved
// folder moves with it, bytes included, as the vault's own folder rename does. `files` is
// `whole`, since a plan's moves and texts never mention a picture and there would be nothing to
// carry it otherwise.
function carried(files: Files, plan: RenamePlan): Files {
  assert.ok(!("refused" in plan), "refused" in plan ? plan.refused : "");
  const next = new Map(files);
  for (const [path, text] of plan.texts) next.set(path, text);
  for (const move of plan.moves) {
    if (move.from.endsWith(".md")) {
      next.set(move.to, next.get(move.from)!);
      next.delete(move.from);
    } else
      for (const [path, text] of [...next])
        if (path.startsWith(`${move.from}/`)) {
          next.delete(path);
          next.set(move.to + path.slice(move.from.length), text);
        }
  }
  return next;
}

test("a skill's references are found in frontmatter lists and table cells, and nowhere else", () => {
  const { files, named, vocabulary, model } = setup(example(), EXAMPLE);
  const java = entity(named, "skill", "Java Programming");
  const found = referencesTo(files, vocabulary, named, model, java);
  assert.deepEqual([...new Set(found.map((m) => m.path))].sort(), [
    "example/model/profiles/mira-halvorsen/experiences/2018-northwind-atelier.md",
    "example/model/profiles/mira-halvorsen/experiences/2022-beacon-systems.md",
    "example/model/profiles/mira-halvorsen/mira-halvorsen.md",
    "example/model/profiles/tomas-reyes/tomas-reyes.md",
    "example/model/seats/backend-engineer.md",
  ]);
  // The skill's own H1 is its name, not a reference to it.
  assert.ok(!found.some((m) => m.path === java.path));
});

test("renaming a skill rewrites its H1, its file and every reference, and the checks pass after", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "skill", "Java Programming"), "Java");
  assert.ok(!("refused" in plan));
  assert.deepEqual(plan.moves, [{ from: "example/model/skills/java-programming.md", to: "example/model/skills/java.md" }]);
  const after = carried(whole(files), plan);
  assert.ok((after.get("example/model/skills/java.md") as string).includes("\n# Java\n"));
  assert.ok(!(after.get("example/model/seats/backend-engineer.md") as string).includes("Java Programming"));
  assert.deepEqual(checkInstance(after, EXAMPLE).failures, []);
});

test("renaming a phase rewrites its process's table and its sibling's gate-to, within that process", () => {
  const { files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "phase", "Build"), "Implement", types);
  const after = carried(whole(files), plan);
  // Meta-model 0.100.0: the flow that is the inside of the phase names it in its own `## Realizes` row.
  assert.ok((after.get("example/model/flows/build-a-change/build-a-change.md") as string).includes("| phase | Implement | Delivery |"));
  assert.ok(after.has("example/model/processes/delivery/phases/implement.md"));
  assert.ok((after.get("example/model/processes/delivery/delivery.md") as string).includes("| Implement |"));
  assert.deepEqual(checkInstance(after, EXAMPLE).failures, []);
});

test("renaming an owner moves its folder and its file, and what it owns goes with it", () => {
  const { files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  // The example's system serves "Delivery" (landscape pack), so the rename must follow it there.
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "process", "Delivery"), "Shipping", types);
  assert.ok(!("refused" in plan));
  assert.deepEqual(plan.moves, [
    { from: "example/model/processes/delivery", to: "example/model/processes/shipping" },
    { from: "example/model/processes/shipping/delivery.md", to: "example/model/processes/shipping/shipping.md" },
  ]);
  const after = carried(whole(files), plan);
  assert.ok(after.has("example/model/processes/shipping/phases/build.md"));
  assert.deepEqual(checkInstance(after, EXAMPLE).failures, []);
});

test("renaming a pictured owner moves its picture with the folder, and the checks stay clean", () => {
  // The edit this wave came from: `carried` used to put a fixture's pictures back at their
  // ORIGINAL paths after a plan moved the folder, so a rename of AI Agent could never be tried.
  const { files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "profile", "AI Agent"), "Helper", types);
  assert.ok(!("refused" in plan));
  const after = carried(whole(files), plan);
  assert.ok(after.has("example/model/profiles/helper/ai-agent.png"), [...after.keys()].join("\n"));
  assert.ok(!after.has("example/model/profiles/ai-agent/ai-agent.png"));
  assert.deepEqual(checkInstance(after, EXAMPLE).failures, []);
});

test("an experience keeps its chosen filename, and a name taken in the same scope is refused", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const experience = named.find((n) => n.type === "experience")!;
  const plan = renamePlan(files, paths, vocabulary, named, model, experience, "A New Title");
  assert.ok(!("refused" in plan));
  assert.deepEqual(plan.moves, []);
  assert.deepEqual(checkInstance(carried(whole(files), plan), EXAMPLE).failures, []);
  const taken = renamePlan(files, paths, vocabulary, named, model, entity(named, "skill", "Java Programming"), "Product Discovery");
  assert.ok("refused" in taken && /named "Product Discovery" already/.test(taken.refused));
  const same = renamePlan(files, paths, vocabulary, named, model, entity(named, "skill", "Java Programming"), "Java Programming");
  assert.ok("refused" in same);
  const empty = renamePlan(files, paths, vocabulary, named, model, entity(named, "skill", "Java Programming"), " -- ");
  assert.ok("refused" in empty);
});

test("renaming any entity of the reference instance leaves the checks as clean as it found them", () => {
  // Every entity, one at a time: a review found the achievement kinds, named by the `###` headings
  // of grouped sections, left behind by a rename that read only fields and cells.
  const { files, paths, named, vocabulary, model } = setup(reference(), REFERENCE);
  assert.deepEqual(checkInstance(whole(files), REFERENCE).failures, []);
  const broken: string[] = [];
  for (const target of named) {
    const plan = renamePlan(files, paths, vocabulary, named, model, target, `${target.name} X`);
    if ("refused" in plan) {
      broken.push(`${target.type} ${target.name}: refused, ${plan.refused}`);
      continue;
    }
    const failures = checkInstance(carried(whole(files), plan), REFERENCE).failures;
    if (failures.length) broken.push(`${target.type} ${target.name}: ${failures[0]}`);
  }
  assert.deepEqual(broken, []);
});

test("an achievement kind's references are the grouped headings that name it", () => {
  const { files, named, vocabulary, model } = setup(reference(), REFERENCE);
  const kind = named.find((n) => n.type === "achievement-kind")!;
  const found = referencesTo(files, vocabulary, named, model, kind);
  assert.ok(found.length > 0);
  for (const m of found) assert.equal(files.get(m.path)!.split("\n")[m.line].slice(0, 4), "### ");
});

test("a name a table or YAML would read as its own is refused", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const java = entity(named, "skill", "Java Programming");
  for (const bad of ["Java | JVM", '"Java"', "Java'", "[Java]", "#Java", "- Java", "> Java", "&Java", "Java: JVM", "Java #1"])
    assert.ok("refused" in renamePlan(files, paths, vocabulary, named, model, java, bad), bad);
  for (const good of ["Java 21", "C#", "Rob's Java", "Java/JVM", "Java (JVM)"])
    assert.ok(!("refused" in renamePlan(files, paths, vocabulary, named, model, java, good)), good);
});

test("a rename is refused when the target folder exists already as a picture alone", () => {
  // The other half of the same fix: a folder that holds no note, only a picture, has no key in
  // `files` (R9's text map) and would be invisible to a check that read `files.keys()` alone.
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const ghost = new Set(paths);
  ghost.add("example/model/processes/ghost/cover.png");
  const plan = renamePlan(files, ghost, vocabulary, named, model, entity(named, "process", "Delivery"), "Ghost");
  assert.ok("refused" in plan && /ghost\/ exists already/.test(plan.refused), JSON.stringify(plan));
});

test("the model's one identity or vision cannot be deleted", () => {
  const { files, paths, named, vocabulary, model } = setup(reference(), REFERENCE);
  for (const type of ["identity", "vision"]) {
    const one = named.find((n) => n.type === type)!;
    assert.ok("refused" in deletePlan(files, paths, vocabulary, named, model, one), type);
  }
});

test("deleting a skill lists every reference that would name nothing", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const java = entity(named, "skill", "Java Programming");
  const plan = deletePlan(files, paths, vocabulary, named, model, java);
  assert.ok(!("refused" in plan));
  assert.equal(plan.remove, java.path);
  assert.deepEqual(plan.removed, [java.path]);
  assert.equal(plan.mentions.length, referencesTo(files, vocabulary, named, model, java).length);
  assert.ok(plan.mentions.length > 0);
});

test("deleting an owner removes its folder and what it owns, and lists only references from outside", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const plan = deletePlan(files, paths, vocabulary, named, model, entity(named, "process", "Delivery"));
  assert.ok(!("refused" in plan));
  assert.equal(plan.remove, "example/model/processes/delivery");
  assert.ok(plan.removed.includes("example/model/processes/delivery/phases/build.md"));
  // The phases name each other and the process lists them, but all of that goes with them.
  assert.ok(!plan.mentions.some((m) => m.path.startsWith("example/model/processes/delivery/")));
});

test("deleting a pictured owner lists its picture among what is removed", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const plan = deletePlan(files, paths, vocabulary, named, model, entity(named, "profile", "AI Agent"));
  assert.ok(!("refused" in plan));
  assert.deepEqual(plan.removed, [
    "example/model/profiles/ai-agent/ai-agent.md",
    "example/model/profiles/ai-agent/ai-agent.png",
  ]);
});

// The edit this release came from: a track renamed in a process's table left three phases headed
// with the old name and nothing said so. A track is an entity since core 0.33.0, so the heading
// is a reference like any other and a rename carries it.
test("renaming a track rewrites its process's table and every phase heading that names it", () => {
  const { files, paths, named, vocabulary, model } = setup(reference(), REFERENCE);
  const code = entity(named, "track", "Code");
  const headed = referencesTo(files, vocabulary, named, model, code).filter((m) => m.path.includes("/phases/"));
  assert.deepEqual([...new Set(headed.map((m) => m.path.split("/").pop()))].sort(), ["implement.md", "plan.md", "spec.md"]);
  for (const m of headed) assert.equal(files.get(m.path)!.split("\n")[m.line], "### Code");

  const after = carried(whole(files), renamePlan(files, paths, vocabulary, named, model, code, "Software"));
  assert.ok(after.has("model/processes/delivery/tracks/software.md"));
  assert.ok((after.get("model/processes/delivery/delivery.md") as string).includes("| Software |"));
  for (const phase of ["implement", "plan", "spec"]) {
    const text = after.get(`model/processes/delivery/phases/${phase}.md`) as string;
    assert.ok(text.includes("\n### Software\n") && !text.includes("\n### Code\n"), phase);
  }
  assert.deepEqual(checkInstance(after, REFERENCE).failures, []);
});

test("a track renamed in the table alone is a failure naming the row, which is what went unsaid", () => {
  const files = reference();
  const path = "model/processes/delivery/delivery.md";
  files.set(path, files.get(path)!.replace("| Code |", "| Code2 |"));
  const failures = checkInstance(whole(files), REFERENCE).failures;
  assert.ok(failures.some((f) => f.startsWith(`${path}: `) && f.includes('"Code2"') && f.includes("ref → track")), failures.join("\n"));
  assert.ok(failures.some((f) => f.includes('does not list "Code"')), failures.join("\n"));
});

// A question's Rests on (core 0.40.0): the Entity cell names what its row's Type and Owner say,
// and the Owner cell names the owner, so a rename of either reaches the row, and a delete of
// either leaves the row naming nothing.
const WHO = "example/model/questions/who-split-billing-out-of-the-monolith.md";
const HOW = "example/model/questions/how-do-i-find-out-why-a-line-is-on-my-invoice.md";

test("renaming an experience a question rests on rewrites the row's Entity cell, and the checks pass after", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "experience", "Splitting the billing domain"), "Splitting billing");
  assert.ok(!("refused" in plan));
  assert.match(plan.texts.get(WHO)!, /^\| experience \| Splitting billing \| Mira Halvorsen \| the period \|$/m);
  assert.deepEqual(checkInstance(carried(whole(files), plan), EXAMPLE).failures, []);
});

test("renaming an owner rewrites every Owner cell that names it, and the rows still resolve", () => {
  const { files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "profile", "Mira Halvorsen"), "Mira Hale", types);
  assert.ok(!("refused" in plan));
  assert.match(plan.texts.get(WHO)!, /^\| experience \| Splitting the billing domain \| Mira Hale \| the period \|$/m);
  assert.deepEqual(checkInstance(carried(whole(files), plan), EXAMPLE).failures, []);
});

test("renaming a feature a question rests on rewrites its cell, and leaves a row of another feature alone", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const plan = renamePlan(files, paths, vocabulary, named, model, entity(named, "feature", "Pricing rules"), "Price rules");
  assert.ok(!("refused" in plan));
  const text = plan.texts.get(HOW)!;
  assert.match(text, /^\| feature \| Price rules \| \| what it costs \|$/m);
  assert.match(text, /^\| feature \| Charge explanation \| \| where a line comes from \|$/m);
});

test("a row naming the same name under another owner is not the renamed entity's", () => {
  // Tomas has no experience of this name; a row saying he has is a broken row, not a mention.
  const files = edited(example(), WHO, (t) => t.replace("| Mira Halvorsen |", "| Tomas Reyes |"));
  const { named, vocabulary, model } = setup(example(), EXAMPLE);
  const found = referencesTo(files, vocabulary, named, model, entity(named, "experience", "Splitting the billing domain"));
  assert.ok(!found.some((m) => m.path === WHO));
});

test("renaming any entity of the example, questions among them, leaves the checks clean", () => {
  const { graph, files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  assert.ok(named.some((n) => n.type === "question"));
  const broken: string[] = [];
  // Meta-model 0.100.0: a flow that realizes a phase is held to the phase's deliverables, each of which
  // must be the name of a flow data object a step writes (R16). A deliverable is a plain string in a
  // `## What it produces` row and no reference, so the references alone cannot reach it. Since
  // meta-model 0.102.0 the package says which cells a check holds to a name, `nameCellsOf`, and the
  // rename carries the name into them, so no data object is left unfinished.
  const unfinished: string[] = [];
  for (const target of named) {
    const plan = renamePlan(files, paths, vocabulary, named, model, target, `${target.name} X`, types, nameCellsOf(graph, types, target.id));
    if ("refused" in plan) {
      broken.push(`${target.type} ${target.name}: refused, ${plan.refused}`);
      continue;
    }
    const failures = checkInstance(carried(whole(files), plan), EXAMPLE).failures;
    if (target.type === "flow-data-object" && failures.length && failures.every((f) => /no step writes a flow-data-object of that name \(R16\)/.test(f))) {
      unfinished.push(target.name);
      continue;
    }
    if (failures.length) broken.push(`${target.type} ${target.name}: ${failures[0]}`);
  }
  assert.deepEqual(broken, []);
  assert.deepEqual(unfinished, []);
});

test("deleting what a question rests on lists the question's row among what would name nothing", () => {
  const { files, paths, named, vocabulary, model } = setup(example(), EXAMPLE);
  const experience = deletePlan(files, paths, vocabulary, named, model, entity(named, "experience", "Splitting the billing domain"));
  assert.ok(!("refused" in experience));
  const row = files.get(WHO)!.split("\n").findIndex((l) => l.startsWith("| experience |"));
  assert.ok(experience.mentions.some((m) => m.path === WHO && m.line === row));
  // An owner goes with what it owns: its row's Entity cell and its Owner cell both name nothing.
  const owner = deletePlan(files, paths, vocabulary, named, model, entity(named, "profile", "Mira Halvorsen"));
  assert.ok(!("refused" in owner));
  assert.equal(owner.mentions.filter((m) => m.path === WHO && m.line === row).length, 2);
});

test("a bounded context is renamed as the owner it is, with its folder, once the packs' types are known", () => {
  const files = packed();
  const s = setup(files, PACKED);
  const target = entity(s.named, "bounded-context", "Resolution");
  const types = typesOf(PACKED);
  const plan = renamePlan(s.files, s.paths, s.vocabulary, s.named, s.model, target, "Naming", types);
  assert.ok(!("refused" in plan));
  assert.deepEqual((plan as { moves: unknown[] }).moves, [
    { from: "model/bounded-contexts/resolution", to: "model/bounded-contexts/naming" },
    { from: "model/bounded-contexts/naming/resolution.md", to: "model/bounded-contexts/naming/naming.md" },
  ]);
  assert.ok("refused" in renamePlan(s.files, s.paths, s.vocabulary, s.named, s.model, target, "Naming"));
});

test("deleting a bounded context removes its folder and what it owns, and lists only references from outside", () => {
  const s = setup(packed(), PACKED);
  const target = entity(s.named, "bounded-context", "Resolution");
  const plan = deletePlan(s.files, s.paths, s.vocabulary, s.named, s.model, target, typesOf(PACKED));
  assert.ok(!("refused" in plan));
  const removed = (plan as { removed: string[] }).removed;
  assert.ok(removed.includes("model/bounded-contexts/resolution/resolution.md"));
  assert.ok(removed.includes("model/bounded-contexts/resolution/aggregates/graph.md"));
  // Without the packs' types the context has no kind, and the plan would remove one file.
  const blind = deletePlan(s.files, s.paths, s.vocabulary, s.named, s.model, target);
  assert.deepEqual((blind as { removed: string[] }).removed, ["model/bounded-contexts/resolution/resolution.md"]);
});

// Meta-model 0.100.0: a step is renamed where the steps before it and a sender of a message name it.
test("renaming a step rewrites the Leads to rows and the Sends row that name it", () => {
  const { files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  const STEPS = "example/model/flows/build-a-change/steps";
  const suite = renamePlan(files, paths, vocabulary, named, model, entity(named, "step", "Run the suite"), "Run the tests", types);
  const afterSuite = carried(whole(files), suite);
  assert.ok(afterSuite.has(`${STEPS}/run-the-tests.md`) && !afterSuite.has(`${STEPS}/run-the-suite.md`));
  for (const from of ["write-the-change", "fix-the-findings"]) {
    const text = afterSuite.get(`${STEPS}/${from}.md`) as string;
    assert.ok(text.includes("| Run the tests | |") && !text.includes("Run the suite"), from);
  }
  assert.deepEqual(checkInstance(afterSuite, EXAMPLE).failures, []);
  // The row of a message names a step of another flow, by the type, the name and the owner it states.
  const sent = renamePlan(files, paths, vocabulary, named, model, entity(named, "step", "Release requested"), "Release asked for", types);
  const afterSent = carried(whole(files), sent);
  assert.ok((afterSent.get(`${STEPS}/change-handed-to-release.md`) as string).includes("| step | Release asked for | Publish a release |"));
  assert.ok(afterSent.has("example/model/flows/publish-a-release/steps/release-asked-for.md"));
  assert.deepEqual(checkInstance(afterSent, EXAMPLE).failures, []);
});

// Meta-model 0.102.0: a cell a check holds to an entity's name, a phase's deliverable, is no
// reference, and the package says where each one is, `nameCellsOf`. A rename carries the name there.
const BUILD = "example/model/processes/delivery/phases/build.md";
const PRODUCES = (body: string) => `# Build\n\n## What it produces\n\n| Deliverable | Description |\n| --- | --- |\n${body}`;

test("renaming a data object that a phase names as a deliverable renames the deliverable with it", () => {
  const { graph, files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  const target = entity(named, "flow-data-object", "Draft page");
  const cells = nameCellsOf(graph, types, target.id);
  assert.deepEqual(cells.map((c) => [c.path, c.section, c.column, c.row]), [[BUILD, "What it produces", "Deliverable", 1]]);
  const plan = renamePlan(files, paths, vocabulary, named, model, target, "Draft notes", types, cells);
  assert.ok(!("refused" in plan));
  assert.match(plan.texts.get(BUILD)!, /^\| Draft notes \| The customer-facing description of what changed, unpublished \|$/m);
  assert.ok(!plan.texts.get(BUILD)!.includes("Draft page"));
  assert.deepEqual(checkInstance(carried(whole(files), plan), EXAMPLE).failures, []);
});

test("a cell in backticks keeps them, and a cell that no longer carries the name is left", () => {
  const ticked = PRODUCES("| `Draft page` | one |\n");
  const [m] = cellMentions(new Map([["a.md", ticked]]), [{ path: "a.md", section: "What it produces", column: "Deliverable", row: 0 }], "Draft page");
  const line = ticked.split("\n")[m.line];
  assert.equal(line.slice(m.from, m.to), "Draft page");
  assert.equal(line[m.from - 1], "`");
  assert.equal(line[m.to], "`");
  // Changed since the plan was asked for: the cell holds another name now, and is not the rename's.
  const changed = PRODUCES("| Draft page | one |\n| Draft pages | two |\n");
  const found = cellMentions(new Map([["b.md", changed]]), [0, 1].map((row) => ({ path: "b.md", section: "What it produces", column: "Deliverable", row })), "Draft page");
  assert.deepEqual(found.map((f) => f.line), [6]);
  // And carried through a plan, the backticks stay around the new name.
  const { files, paths, named, vocabulary, model, types } = setup(edited(example(), BUILD, (t) => t.replace("| Draft page |", "| `Draft page` |")), EXAMPLE);
  const target = entity(named, "flow-data-object", "Draft page");
  const cell = { path: BUILD, section: "What it produces", column: "Deliverable", row: 1 };
  const plan = renamePlan(files, paths, vocabulary, named, model, target, "Draft notes", types, [cell]);
  assert.ok(!("refused" in plan));
  assert.match(plan.texts.get(BUILD)!, /^\| `Draft notes` \| /m);
});

test("a reference and a cell on one line are both rewritten", () => {
  // The For cell made to hold the feature's name as well: one row, a reference in Entity and a
  // cell in For. The new name is shorter, so a span placed after the other moved would cut words.
  const files = edited(example(), HOW, (t) => t.replace("| feature | Pricing rules | | what it costs |", "| feature | Pricing rules | | Pricing rules |"));
  const s = setup(files, EXAMPLE);
  const cell = { path: HOW, section: "Rests on", column: "For", row: 1 };
  const plan = renamePlan(s.files, s.paths, s.vocabulary, s.named, s.model, entity(s.named, "feature", "Pricing rules"), "Price rules", s.types, [cell]);
  assert.ok(!("refused" in plan));
  assert.match(plan.texts.get(HOW)!, /^\| feature \| Price rules \| \| Price rules \|$/m);
  assert.equal(plan.mentions.filter((m) => m.path === HOW).length, 2);
});

test("a section, a table, a row or a column that is not there gives no mention", () => {
  // `## Notes` has no table of its own, and the one below belongs to the next section.
  const text = "# Build\n\n## Notes\n\nNo table here.\n\n## What it produces\n\n| Deliverable | Description |\n| --- | --- |\n| Draft page | one |\n";
  const at = (section: string, column: string, row: number) => ({ path: "a.md", section, column, row });
  const files = new Map([["a.md", text]]);
  assert.equal(cellMentions(files, [at("What it produces", "Deliverable", 0)], "Draft page").length, 1, "the positive control");
  assert.deepEqual(cellMentions(files, [at("What it needs", "Deliverable", 0), at("Notes", "Deliverable", 0), at("What it produces", "Deliverable", 1), at("What it produces", "Owner", 0)], "Draft page"), []);
});

test("the mentions count the cells", () => {
  const { graph, files, paths, named, vocabulary, model, types } = setup(example(), EXAMPLE);
  const target = entity(named, "flow-data-object", "Draft page");
  const references = referencesTo(files, vocabulary, named, model, target, types);
  const cells = nameCellsOf(graph, types, target.id);
  const plan = renamePlan(files, paths, vocabulary, named, model, target, "Draft notes", types, cells);
  assert.ok(!("refused" in plan));
  assert.equal(plan.mentions.length, references.length + cells.length);
  assert.ok(cells.length > 0 && references.length > 0);
  // A cell at the place of a reference is one place, counted once.
  const feature = entity(named, "feature", "Pricing rules");
  const same = renamePlan(files, paths, vocabulary, named, model, feature, "Price rules", types, [{ path: HOW, section: "Rests on", column: "Entity", row: 1 }]);
  assert.ok(!("refused" in same));
  assert.equal(same.mentions.length, referencesTo(files, vocabulary, named, model, feature, types).length);
});

// The section, its table, its row and its cell, read where the parser reads them, since the row
// `nameCellsOf` gives is counted over the parser's table.
const at = (section: string, row: number, column = "Deliverable") => ({ path: "a.md", section, column, row });
const linesOf = (found: ReturnType<typeof cellMentions>, text: string) => found.map((m) => [m.line, text.split("\n")[m.line].slice(m.from, m.to)]);

test("a cell is found under its own heading, past a ### heading, and in the section's first table only", () => {
  const table = (row: string) => `| Deliverable | Description |\n| --- | --- |\n${row}\n`;
  // Two headings that share their first words: each asks its own section, whichever comes first.
  const later = `# P\n\n## What it produces later\n\n${table("| Draft page | later |")}\n## What it produces\n\n${table("| Draft page | now |")}`;
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", later]]), [at("What it produces", 0)], "Draft page"), later), [[12, "Draft page"]]);
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", later]]), [at("What it produces later", 0)], "Draft page"), later), [[6, "Draft page"]]);
  const sooner = `# P\n\n## What it produces\n\n${table("| Other | now |")}\n## What it produces later\n\n${table("| Draft page | later |")}`;
  assert.deepEqual(cellMentions(new Map([["a.md", sooner]]), [at("What it produces", 0)], "Draft page"), [], "no leak into the longer heading");
  // A `###` heading is inside the section, not a section of its own.
  const part = `# P\n\n## What it produces\n\n### Part\n\n${table("| Draft page | one |")}`;
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", part]]), [at("What it produces", 0)], "Draft page"), part), [[8, "Draft page"]]);
  // A second table under the same section is not the section's table.
  const second = `# P\n\n## What it produces\n\n${table("| Other | one |")}\nAnd more:\n\n${table("| Draft page | two |")}`;
  assert.deepEqual(cellMentions(new Map([["a.md", second]]), [at("What it produces", 0)], "Draft page"), []);
});

test("a section's table is its first run of pipes, with a separator row or without, as the parser reads it", () => {
  // Two lines with no separator are a table of no rows to the parser: the valid table after it is
  // not the section's, so its row is no mention.
  const short = "# P\n\n## What it produces\n\n| Deliverable | Description |\n| Draft page | one |\n\n| Deliverable | Description |\n| --- | --- |\n| Draft page | two |\n";
  assert.deepEqual(cellMentions(new Map([["a.md", short]]), [at("What it produces", 0)], "Draft page"), []);
  // Three lines with no separator: the parser's body row 0 is the third line, whatever the second is.
  const three = "# P\n\n## What it produces\n\n| Deliverable | Description |\n| Other | one |\n| Draft page | two |\n";
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", three]]), [at("What it produces", 0)], "Draft page"), three), [[6, "Draft page"]]);
});

test("a row with no closing pipe and a cell in double backticks are rewritten where the package finds them", () => {
  const open = "# P\n\n## What it produces\n\n| Description | Deliverable |\n| --- | --- |\n| one | Draft page\n";
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", open]]), [at("What it produces", 0)], "Draft page"), open), [[6, "Draft page"]]);
  const doubled = "# P\n\n## What it produces\n\n| Deliverable | Description |\n| --- | --- |\n| ``Draft page`` | one |\n";
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", doubled]]), [at("What it produces", 0)], "Draft page"), doubled), [[6, "Draft page"]]);
  // In the example, the cells the package gives are the cells the plan rewrites.
  const rows = [
    "| Deliverable | Description |\n| --- | --- |\n| Reviewed change | Commits on a branch, with the suite passing and every finding resolved |\n| Draft page | The customer-facing description of what changed, unpublished |\n",
    "| Description | Deliverable |\n| --- | --- |\n| Commits on a branch, with the suite passing and every finding resolved | Reviewed change |\n| The customer-facing description of what changed, unpublished | Draft page\n",
  ];
  for (const [table, written, expected] of [
    [rows[1], "The customer-facing description of what changed, unpublished | Draft page\n", /^\| The customer-facing description of what changed, unpublished \| Draft notes$/m],
    [rows[0].replace("| Draft page |", "| ``Draft page`` |"), "| ``Draft page`` |", /^\| ``Draft notes`` \| /m],
  ] as const) {
    const files = edited(example(), BUILD, (t) => t.replace(rows[0], table));
    assert.ok(files.get(BUILD)!.includes(written), "the edit took");
    const s = setup(files, EXAMPLE);
    const target = entity(s.named, "flow-data-object", "Draft page");
    const cells = nameCellsOf(s.graph, s.types, target.id);
    assert.equal(cells.filter((c) => c.path === BUILD).length, 1, "the package gives the cell");
    const plan = renamePlan(s.files, s.paths, s.vocabulary, s.named, s.model, target, "Draft notes", s.types, cells);
    assert.ok(!("refused" in plan));
    assert.match(plan.texts.get(BUILD)!, expected);
  }
});

test("a cell that holds a backtick inside the name is left for its author, and only the backticks around a cell are kept", () => {
  // The checks read `Draft` page as Draft page, but a rewrite of it would keep one backtick and
  // lose the other, so it is no mention; a name in backticks whole keeps them.
  const inside = "# P\n\n## What it produces\n\n| Deliverable | Description |\n| --- | --- |\n| `Draft` page | one |\n| Draft `page` | two |\n";
  assert.deepEqual(cellMentions(new Map([["a.md", inside]]), [at("What it produces", 0), at("What it produces", 1)], "Draft page"), []);
  const wrapped = "# P\n\n## What it produces\n\n| Deliverable | Description |\n| --- | --- |\n| ` Draft page ` | one |\n";
  assert.deepEqual(linesOf(cellMentions(new Map([["a.md", wrapped]]), [at("What it produces", 0)], "Draft page"), wrapped), [[6, "Draft page"]]);
});
