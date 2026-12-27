// The compliance pane, the status bar and the marks a failure puts on the screen: a clean
// instance says so; a failure made in a cell and one made in the frontmatter are each listed,
// tinted where they stand, and opened from the pane where they are, the cell its message names
// and the Properties row of the field; and a failure found from two pages links the other.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { available, start } from "./obsidian.ts";
import type { Session } from "./obsidian.ts";
import { PROFILE, focusedCell, openNote, tablesOf } from "./notes.ts";
import { clearNotices, command, entityOf, onDisk, waitForChecks, waitForNotice } from "./ui.ts";

const skip = available() ? false : "Obsidian is not installed here; set OBSIDIAN_BIN to run this suite";

// The status bar adds "pin differs" whenever the fixture's manifest names another release than
// the one this build bundles, which it does for as long as the plugin has taken a release the
// reference instance has not. That is the guard's own fact, held in test/manifest.test.ts; here it
// is read from the two files rather than assumed away.
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8"));
const PIN = read("test/fixtures/mental-model/.companygraph/manifest.json").tooling ===
  read("node_modules/@companygraph/meta-model/package.json").version ? "" : ", pin differs";

describe("the compliance pane and what a failure marks", { skip }, () => {
  let session: Session;
  before(async () => { session = await start(); });
  afterEach(async (t) => { if (!(t as { passed?: boolean }).passed) await session.record((t as { name: string }).name); });
  after(async () => { await session?.stop(); });

  test("a clean instance says it complies, in the pane and in the status bar, and the report can be copied", async () => {
    const { ui } = session;
    await openNote(ui, PROFILE);
    await command(ui, "check-now");
    await waitForChecks(ui, "the checks to have run clean", "none");
    await command(ui, "open-checks");
    const said = await ui.waitFor("the pane to say the instance complies", () => {
      const text = (app.workspace.getLeavesOfType("companygraph-checks")[0]?.view.contentEl as HTMLElement | undefined)?.innerText ?? "";
      return /complies with the meta-model/i.test(text) ? text : null;
    });
    assert.match(said, /meta-model \d/);
    const bar = await ui.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(".status-bar-item")).map((el) => el.innerText).find((t) => t.startsWith("CompanyGraph")) ?? "");
    assert.equal(bar, `CompanyGraph: complies${PIN}`);
    await clearNotices(ui);
    await ui.click(".companygraph-copy");
    await waitForNotice(ui, "report copied");
  });

  test("a report the clipboard refuses says it could not be copied, and why", async () => {
    const { ui } = session;
    await command(ui, "open-checks");
    await ui.waitFor("the pane to offer its copy control", () => document.querySelector(".companygraph-copy") ? true : null);
    await clearNotices(ui);
    await ui.evaluate(() => {
      const clipboard = navigator.clipboard as Clipboard & { was?: Clipboard["writeText"] };
      clipboard.was = clipboard.writeText;
      clipboard.writeText = () => Promise.reject(new DOMException("Document is not focused.", "NotAllowedError"));
    });
    try {
      await ui.click(".companygraph-copy");
      await waitForNotice(ui, "report could not be copied \\(Document is not focused\\.\\)");
    } finally {
      await ui.evaluate(() => {
        const clipboard = navigator.clipboard as Clipboard & { was?: Clipboard["writeText"] };
        if (clipboard.was) delete (clipboard as { writeText?: unknown }).writeText;
        delete clipboard.was;
      });
    }
  });

  test("a failure in a cell is listed, tints its row and says why, and opens the cell its message names", async () => {
    const { ui } = session;
    const before = (await onDisk(ui, PROFILE))!;
    const skills = tablesOf(before).find((t) => t.header.join("|") === "Skill|Level")!;
    const line = skills.first + 3;
    const cells = before.split("\n")[line].split("|");
    await openNote(ui, PROFILE);
    await ui.evaluate(async (at: string, n: number, was: string) => {
      const file = app.vault.getAbstractFileByPath(at);
      const lines = ((await app.vault.read(file)) as string).split("\n");
      lines[n] = lines[n].replace(`| ${was} |`, "| Nonesuch |");
      await app.vault.modify(file, lines.join("\n"));
    }, [PROFILE, line, cells[2].trim()]);
    const found = await waitForChecks(ui, "the checks to find the level that names nothing", "some");
    assert.equal(found.failures, 1);

    const listed = await ui.waitFor("the pane to list the failure under its file", () => {
      const pane = app.workspace.getLeavesOfType("companygraph-checks")[0]?.view.contentEl as HTMLElement | undefined;
      const item = pane?.querySelector<HTMLElement>("li.companygraph-open");
      return item ? { line: item.querySelector(".companygraph-line")?.textContent, message: item.querySelector(".companygraph-message")?.textContent, file: pane!.querySelector(".companygraph-file-name")?.textContent } : null;
    });
    assert.equal(listed.line, String(line + 1));
    assert.match(listed.message!, /Nonesuch/);
    assert.match(listed.file!, /^robert-blust/);
    assert.equal(await ui.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(".status-bar-item")).map((el) => el.innerText).find((t) => t.startsWith("CompanyGraph"))), `CompanyGraph: 1 failure${PIN}`);

    const row = await ui.waitFor("the failing row to be tinted and to say why", (at: number) => {
      const tr = document.querySelector(".cm-table-widget table")?.querySelectorAll("tr")[at] as HTMLElement | undefined;
      return tr?.classList.contains("companygraph-mark") ? { says: tr.getAttribute("aria-label"), fill: getComputedStyle(tr).backgroundColor } : null;
    }, [line - skills.first - 1]);
    assert.match(row.says!, /Nonesuch/);
    assert.notEqual(row.fill, "rgba(0, 0, 0, 0)");

    // Away, and back by the pane: the failure's message names the Level column, and that cell opens.
    await openNote(ui, await entityOf(ui, "skill"));
    await ui.click("li.companygraph-open");
    const landed = await ui.waitFor("the failing cell to be open", focusedCell);
    const cell = await ui.waitFor("the focus to be in the Level cell of the failing row", (at: number) => {
      const td = document.activeElement?.closest?.(".cm-table-widget td") as HTMLTableCellElement | null;
      const tr = td?.closest("tr");
      return td && tr && td.cellIndex === 1 && Array.from(tr.closest("table")!.rows).indexOf(tr) === at ? td.innerText.trim() : null;
    }, [line - skills.first - 1]).catch(() => `landed in ${JSON.stringify(landed)}`);
    assert.match(cell, /^Nonesuch/);
    await session.restore([PROFILE]);
    await waitForChecks(ui, "the checks to be clean again", "none");
  });

  test("a failure found from two pages is listed once, and links the other page at the field its message names, unmarked", async () => {
    const { ui } = session;
    // A row of the profile's Evidence names a skill and an experience, and the experience is made
    // to stop listing the skill: one failure, about the profile, found from both pages.
    const other = "model/profiles/robert-blust/experiences/2018-conperi-automated-claims.md";
    const was = (await onDisk(ui, other))!;
    assert.match(was, /^  - MLOps$/m);
    await ui.evaluate(async (at: string, text: string) => app.vault.modify(app.vault.getAbstractFileByPath(at), text), [other, was.replace("  - MLOps\n", "")]);
    try {
      assert.equal((await waitForChecks(ui, "the checks to find the row the experience no longer backs", "some")).failures, 1);
      await openNote(ui, PROFILE);
      const listed = await ui.waitFor("the pane to link the experience from the failure", () => {
        const items = document.querySelectorAll<HTMLElement>("li.companygraph-open");
        const links = Array.from(document.querySelectorAll<HTMLElement>("li.companygraph-open .companygraph-related-page"));
        return links.length ? { entries: items.length, links: links.map((l) => l.getAttribute("aria-label")), file: document.querySelector(".companygraph-file-name")?.textContent } : null;
      });
      assert.equal(listed.entries, 1);
      assert.deepEqual(listed.links, [other]);
      assert.match(listed.file!, /^robert-blust/);

      // The press is the link's alone: the entry around it would have opened the profile.
      await ui.click(".companygraph-related-page");
      await ui.waitFor("the skills row of the experience to hold the focus", (at: string) => {
        const key = document.activeElement?.closest?.(".metadata-property")?.getAttribute("data-property-key");
        return app.workspace.getActiveFile()?.path === at && key === "skills" ? key : null;
      }, [other]);
      // The experience is where to look next and not where the fault is said to be.
      const marks = await ui.evaluate(() => {
        const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view;
        return { lines: view.containerEl.querySelectorAll(".companygraph-mark").length as number, rows: app.plugins.plugins.companygraph.rowStyle.textContent as string };
      });
      assert.deepEqual(marks, { lines: 0, rows: "" });
    } finally {
      await ui.evaluate(async (at: string, text: string) => app.vault.modify(app.vault.getAbstractFileByPath(at), text), [other, was]);
    }
    await waitForChecks(ui, "the checks to be clean again", "none");
  });

  test("a failure in the frontmatter opens the note on the Properties row of its field", async () => {
    const { ui } = session;
    const note = await entityOf(ui, "experience");
    const was = (await onDisk(ui, note))!;
    await ui.evaluate(async (at: string) => {
      const file = app.vault.getAbstractFileByPath(at);
      await app.vault.modify(file, ((await app.vault.read(file)) as string).replace(/^source: .*$/m, "source: Nonesuch"));
    }, [note]);
    await waitForChecks(ui, "the checks to find the source that names nothing", "some");
    await openNote(ui, PROFILE);
    await ui.click("li.companygraph-open");
    const focus = await ui.waitFor("the source row of the Properties widget to hold the focus", (at: string) => {
      const key = document.activeElement?.closest?.(".metadata-property")?.getAttribute("data-property-key");
      return app.workspace.getActiveFile()?.path === at && key === "source" ? key : null;
    }, [note]);
    assert.equal(focus, "source");
    await ui.evaluate(async (at: string, text: string) => app.vault.modify(app.vault.getAbstractFileByPath(at), text), [note, was]);
    await waitForChecks(ui, "the checks to be clean again", "none");
  });
});
