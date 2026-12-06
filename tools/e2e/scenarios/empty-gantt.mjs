// tools/e2e/scenarios/empty-gantt.mjs

// Gantt with ZERO parent tasks: the add row must still be rendered, and the first parent
// can be created through the real UI (add button → menu → name modal → Enter → note + bar).

import fs from "node:fs";
import path from "node:path";

import { centerOf, moveMouse, mouseDown, mouseUp, rectOf, dismissTrustDialogIfPresent, sleep } from "./cdp-input.mjs";

const GANTT = "vault-gantt:open-task-gantt";
const NAME = "E2E First Parent";

async function clickAt(cdp, x, y) {
  await moveMouse(cdp, x, y);
  await sleep(20);
  await mouseDown(cdp, x, y);
  await mouseUp(cdp, x, y);
  await sleep(150);
}

export async function run({ cdp, vaultDir }) {
  const failures = [];
  const details = [];
  const fail = (m) => { failures.push(m); return { ok: false, failures, details: details.join(" | ") }; };

  fs.mkdirSync(path.join(vaultDir, "tasks"), { recursive: true });
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(GANTT)}), true`);
  try {
    await cdp.waitForExpression(`!!document.querySelector(".task-gantt-empty")`, { timeoutMs: 30000, label: "empty gantt" });
  } catch (err) {
    return fail(`gantt did not open: ${err.message}`);
  }
  details.push(`trust dialog: ${await dismissTrustDialogIfPresent(cdp)}`);
  cdp.resetCapturedErrors();

  if (!(await cdp.evaluate(`!!document.querySelector(".task-gantt-parent-add-button")`))) {
    return fail("no 「新規親タスクを追加」 button while there are 0 parents");
  }
  details.push("add button present");

  await cdp.evaluate(`document.querySelector(".task-gantt-parent-add-button").scrollIntoView({ block: "center" }), true`);
  const btn = centerOf(await rectOf(cdp, ".task-gantt-parent-add-button"));
  await clickAt(cdp, btn.x, btn.y);
  const itemSel = ".menu-item";
  const found = await cdp.evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(itemSel)})].find((e) => e.textContent.trim() === "新しく親タスクを作る"); if (!el) return false; el.setAttribute("data-e2e", "t"); return true; })()`);
  if (!found) return fail("menu has no 「新しく親タスクを作る」");
  await clickAt(cdp, ...Object.values(centerOf(await rectOf(cdp, "[data-e2e=t]"))));

  const INPUT = ".modal-container .modal input[type='text']";
  try {
    await cdp.waitForExpression(`!!document.querySelector(${JSON.stringify(INPUT)})`, { timeoutMs: 15000, label: "name modal" });
  } catch (err) {
    return fail(`name modal never appeared: ${err.message}`);
  }
  await cdp.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(INPUT)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(NAME)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    return true;
  })()`);

  // Creating the note opens it in a new tab; go back to the gantt tab like a user would.
  await sleep(1500);
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(GANTT)}), true`);
  try {
    await cdp.waitForExpression(`!document.querySelector(".task-gantt-empty") && !!document.querySelector(".task-gantt-parent-timeline")`, { timeoutMs: 20000, label: "parent row rendered" });
  } catch (err) {
    return fail(`first parent did not appear in the gantt: ${err.message}`);
  }
  const saved = fs.readdirSync(path.join(vaultDir, "tasks"), { recursive: true }).filter((f) => String(f).includes(NAME));
  if (saved.length === 0) failures.push("note was not written to tasks/");
  details.push(`saved: ${saved.join(",")}`);

  const errors = cdp.capturedErrors();
  if (errors.length) failures.push(`page errors: ${errors.map((e) => e.text).join(" / ")}`);
  return { ok: failures.length === 0, failures, details: details.join(" | ") };
}
