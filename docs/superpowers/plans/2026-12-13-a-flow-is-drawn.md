# A flow is drawn, the plugin's part — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New entity says only what is so about what a new page still owes, read from the schemas, and Rename entity also renames the plain-text cells a check holds to the renamed entity's name, so a rename leaves the checks as clean as it found them.

**Architecture:** The plugin implements no rule of its own. Both changes replace a guess with a question to the meta-model: `listingsOf(schemas)` says which owner must hold which owned type and in which section, and `nameCellsOf(graph, types, id)` says which table cells carry an entity's name as text. The pure modules `src/scaffold.ts` and `src/refactor.ts` take what those two give as arguments; the modules that import Obsidian only fetch it and pass it on.

**Tech Stack:** TypeScript run by Node's type stripping, `node:test`, esbuild, the e2e suite under `e2e/` driving a real Obsidian.

**Spec:** `companygraph/meta-model`, `docs/superpowers/specs/2026-12-12-a-flow-is-drawn-design.md`, "Part 5: the Obsidian plugin takes the pack", with "What an owner must hold" and "Where a name stands as plain text". No picture of a flow is drawn in Obsidian by this plan.

## Global Constraints

- "No rule is implemented here" (`AGENTS.md`): the plugin reads no schema for a listing itself and knows no check's row. What it says and rewrites comes from the two functions.
- The pin moves only by `npm install --save-exact @companygraph/meta-model@<version>`, never by editing the line; `npm run notices` follows a move, and `test/pin.test.ts` holds the three places together.
- A change to a module that imports `obsidian` (`src/main.ts`, `src/newentity.ts`, `src/entitycommands.ts`) runs `npm run e2e` before its pull request, and the `Verified:` line says that it ran. If Obsidian is not installed where the task runs, the task stops and says so; it does not claim the run.
- `test/layout.test.ts` holds the source's form: every pure module has a test beside it, no `node:` import in `src`, erasable syntax only, relative imports with `.ts`, types through `import type`.
- Notices are English sentences ending in a period, in the voice of the ones beside them. There is no second language here.
- No type is cast to `any` to make `tsc` pass.
- Commits: `--author "Implementer <implementer@companygraph.io>"`, a subject that is a sentence in plain words, a prose body, one line beginning `Verified:` naming what ran and passed, then `Process: Delivery`, `Phase: Implement`, `Track: Code` and `Co-Authored-By` with no blank line between them. This plan's own commit is the Planner's, `Phase: Plan`, `Track: Prose`.
- `export PATH=/opt/homebrew/bin:$PATH` before any command. Before each commit: `npm run typecheck`, `npm test`, `npm run build`, `sh conventions/conventions-format`, `sh conventions/conventions-check`.
- Nothing is merged, tagged or released without the owner's word. A release here is a tag with no `v` and three files uploaded by hand, and it is the owner's.

## Review Focus

1. A type that owns something no required table lists, a flow, a profile, a bounded context, must be made with no notice about a first owned page, and must then pass the checks with none. Pinned in Task 2, against the meta-model release Task 1 takes.
2. An owner that lists one owned type and not another must be told of the one alone, and a page of the other must be told nothing. Pinned in Task 2 with a schema edited in the test.
3. A cell written in backticks must keep them around the new name; a cell whose text is no longer the old name when the rename runs must be left as it is. Pinned in Task 3.
4. A cell and a reference on one line of one file must both be rewritten, neither shifting the other's place. Pinned in Task 3.
5. A model that does not parse gives no graph: Rename entity must refuse as it does today, not rename the references and skip the cells. Pinned in Task 3.

---

## Repositories and worktrees

| Worktree | Branch |
| --- | --- |
| `~/git/companygraph/obsidian-plugin-takes-the-meta-model` | `takes-the-meta-model`, Task 1 |
| `~/git/companygraph/obsidian-plugin-a-flow-is-drawn` | `a-flow-is-drawn`, Tasks 2 to 4, cut from `main` once Task 1 is merged |

Each runs `sh conventions/conventions-sync sync` and `npm ci` once before its first test. The local clone's `node_modules` and `test/fixtures` are older than the pin and prove nothing.

---

### Task 1: The plugin takes the meta-model release that asks an owner only for what it lists

Both functions are in meta-model 0.101.0. But 0.101.0 still fails every owner whose folder lacks a folder for each type it owns, so a flow made with no notice would turn red at once. The owner decided on December 13, 2026, that the check gives way: it asks for an owned folder only where the listing is required. That change is its own pull request in the meta-model and ships in the release after 0.101.0. This task takes that release and no earlier one. Until it is on npm, stop and say so.

**Files:** `package.json`, `package-lock.json`, `NOTICE`, and `test/scaffold.test.ts` where one line states the old check.

- [ ] **Step 1:** `npm install --save-exact @companygraph/meta-model@<that release>`, `npm run notices`, `npm run fixtures`.
- [ ] **Step 2:** `npm test`. The test "every type scaffolded into the reference instance owes only what its notice says" allows `/is missing (phases|tracks|experiences)\//`; with this release a profile with no experiences fails nothing, so the pattern becomes `/is missing (phases|tracks)\//`. Change that line and no other, and show that the test fails with the old pin and the new line.
- [ ] **Step 3:** The commands of the Global Constraints, and `sh conventions/conventions-sync check`. Commit, subject `Take the meta-model that asks an owner only for what it lists`. Push, `gh pr create`, stop for the owner's word.

---

### Task 2: New entity says what the schemas say

**Files:**

- Modify: `src/scaffold.ts` (`targetsFor`, the comment at `Target.owes`)
- Modify: `src/main.ts` (the one call of `targetsFor` in the command `new-entity`)
- Test: `test/scaffold.test.ts`

**Interfaces:**

- Consumes: `listingsOf(schemas: Map<string, string>): Map<string, { owned: string; section: string | null; column: string | null; required: boolean }[]>` from `@companygraph/meta-model/instance`, keyed by owner type, entries sorted by the owned type's name; `this.schemas` in `src/main.ts`, the vendored schemas keyed as the parser addresses them, which is the keying `listingsOf` reads.
- Produces: `targetsFor(model, activePath, exists, types = TYPES, listings: Listings = new Map())`, with `export type Listings = ReturnType<typeof listingsOf>`. `src/scaffold.ts` does not call `listingsOf`; its caller does.

**The two notices.**

- A new owner: for each entry of its type's listing with `required: true`, in the listing's order, `A <type> needs its first <a> and its first <b>: run New entity from it next.`, the sentence as it is today. With no such entry, `owes` is `null`.
- A new owned page, made from inside its owner: where its owner's listing has an entry for its type with a `section`, `Add this <type> to the <owner>'s ## <Section>, in its place.` Where the entry has no section, `owes` is `null`. Whether the section is required does not matter here: a row that may be written is still the author's to write.
- With no listings given, both are `null`.

- [ ] **Step 1: Failing tests** in `test/scaffold.test.ts`, with `const listings = listingsOf(schemasOf(example(), EXAMPLE))` beside the file's `vocabulary`.

```ts
test("a new owner is told of its first owned page only where its schema requires the listing", () => {
  // process: "A process needs its first phase and its first track: run New entity from it next."
  // flow, profile and bounded-context: owes === null
});
test("a new owned page is told the section that lists it, and nothing where its owner lists none", () => {
  // phase, from inside a process: "Add this phase to the process's ## Phases, in its place."; track likewise with ## Tracks
  // step and flow-data-object from inside a flow, experience from inside a profile: owes === null
});
test("an owner that lists one owned type and not another says the one alone", () => {
  // the process schema with `## Tracks` made not required: the owner's notice names the phase alone;
  // with the Tracks table's column no longer a ref to track: a new track owes null
});
test("a flow made by its scaffold with no step and no data object passes the checks", () => {
  // scaffold a flow into the example, run checkInstance: no finding names the new flow's folder
});
test("with no listings nothing is owed", /* targetsFor without the fifth argument */);
```

The three tests that state the old notices change with this task and the report says so: lines 91 to 99 take `listings` and the new owned sentence (`/process's ## Phases/`, `/process's ## Tracks/`); line 245 expects `context.owes` to be `null`; lines 288 to 295 expect `null` for the flow and for the step.

- [ ] **Step 2:** `node --test test/scaffold.test.ts` fails on the notices and on the argument.
- [ ] **Step 3:** Build it. In `src/main.ts` the call passes `listingsOf(this.schemas)`. The comment at `Target.owes` says what is owed now and where it is read from.
- [ ] **Step 4:** The focused test, the commands of the Global Constraints, and `npm run e2e`.
- [ ] **Step 5:** Commit, subject `New entity says what a new page owes from the schemas`.

---

### Task 3: Rename entity renames the cells that carry the name

**Files:**

- Modify: `src/refactor.ts` (`renamePlan`, a new `cellMentions`)
- Modify: `src/entitycommands.ts` (`current()` keeps the graph; `review()` and `rename()` pass the cells; the setting's description)
- Modify: `src/model.ts` only where the graph's type must be the parser's own for `nameCellsOf` to take it
- Test: `test/refactor.test.ts`

**Interfaces:**

- Consumes: `nameCellsOf(graph: InstanceGraph, types: TypeEntry[], id: string): { entity: string; path: string; section: string; column: string; row: number }[]` from `@companygraph/meta-model/checks`. `path` is the file's key as the plugin's parse has it, the vault path. `row` counts the body rows of the section's first table from zero. `types` is `typesOf(layout)`; `id` is the renamed entity's, `Named.id`.
- Produces, in `src/refactor.ts`:

```ts
export interface NameCell { path: string; section: string; column: string; row: number }
// The span of each cell that still carries `name`, backticks left outside the span.
export function cellMentions(files: Map<string, string>, cells: NameCell[], name: string): Mention[]
export function renamePlan(files, paths, vocabulary, named, model, target, newName, types = TYPES, cells: NameCell[] = []): RenamePlan
```

`cellMentions` finds, in the file at `path`, the line `## <section>`, the first table under it, the body row `row` and the cell under the header `column`; the span is the cell's text without the spaces around it and without one pair of backticks. A cell whose text is not `name`, a section, a table, a row or a column that is not there, give no mention and no error. `renamePlan` adds these to the references' mentions before it rewrites, one mention for one place even where a reference and a cell name the same span, so `plan.mentions` counts what the review lists and the notice says. `deletePlan` does not change.

In `src/entitycommands.ts`, `current()` returns the graph it already parses; `review()` and `rename()` both pass `nameCellsOf(state.graph, typesOf(state.layout), target.id)`. The description under the new name reads "The H1, the file where its name derives, every reference that resolves to it and every cell a check holds to its name".

- [ ] **Step 1: Failing tests** in `test/refactor.test.ts`; `setup` also returns the graph.

```ts
test("renaming a data object that a phase names as a deliverable renames the deliverable with it", () => {
  // the example: a data object one of its flows writes and its realized phase lists under `## What it produces`;
  // after the plan the phase's cell is the new name and checkInstance over the carried files has no finding
});
test("a cell in backticks keeps them, and a cell that no longer carries the name is left", /* cellMentions on two small tables */);
test("a reference and a cell on one line are both rewritten", /* one file, one row, two columns */);
test("a section, a table, a row or a column that is not there gives no mention", /* four cells, [] */);
test("the mentions count the cells", /* plan.mentions.length is the references plus the cells */);
```

The test "renaming any entity of the example, questions among them, leaves the checks clean" records the gap today: it expects `["Draft page", "Published page", "Released change", "Reviewed change"]` to stay unfinished. It passes the cells and expects `[]`, and its comment says what closed the gap. The same test over the reference instance stays as it is.

- [ ] **Step 2:** `node --test test/refactor.test.ts` fails on the function that is not there and on the four names.
- [ ] **Step 3:** Build it.
- [ ] **Step 4:** The focused test, the commands of the Global Constraints, and `npm run e2e`; the rename test of `e2e/entities.e2e.ts` passes unchanged.
- [ ] **Step 5:** Commit, subject `Rename entity carries a name into the cells that hold it`.

---

### Task 4: The texts and the hand-off

- [ ] `README.md`: read the sentences that speak of New entity and Rename entity (lines 25 to 33) and add what is new in the fewest words: what New entity says after an owner and after an owned page, and that Rename entity also renames a cell a check holds to the name. The design `docs/superpowers/specs/2026-09-18-obsidian-plugin-design.md` describes both commands near lines 204 to 208: make those sentences true.
- [ ] The commands of the Global Constraints. Commit, subject `The texts say what New entity and Rename entity do now`.
- [ ] Push `a-flow-is-drawn`, open its pull request, and stop. Its description says what changed for a person in the vault, that `npm run e2e` ran and on which Obsidian, and that the release is the owner's.
