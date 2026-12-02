// tools/e2e/scenarios/memo-markdown.mjs

// Markdown, pasted images and image resizing inside floating memos, against real Obsidian:
// 1. Add a memo whose text uses Markdown (bold, list, task, internal and external links): the bubble renders it.
// 2. Click the task checkbox with the real mouse: the note body gets `- [x]`.
// 3. Edit, paste a PNG (ClipboardEvent with a DataTransfer file) into the text area, Enter: the PNG is stored in
//    the vault and the note body holds the embed; the bubble shows the image.
// 4. Hover the image, drag its corner grip with the real mouse: the note body gets `|W` and the bubble grew.

import fs from "node:fs";
import path from "node:path";
import { pickAnchorMonday, toIsoStr, addDaysIso, writeDragFixture } from "./drag-fixture.mjs";
import { centerOf, dblclickAt, dismissTrustDialogIfPresent, dragGesture, keydownOn, moveMouse, mouseDown, mouseUp, rectOf, setFieldValue, sleep } from "./cdp-input.mjs";

const GANTT = "vault-gantt:open-task-gantt";
const MEMO_TEXT = "**太字** と [[E2E Markdown]]\n- 項目A\n- [ ] 作業 [外部](https://example.com)";

async function clickAt(cdp, x, y, button = "left") {
  await moveMouse(cdp, x, y);
  await sleep(20);
  await mouseDown(cdp, x, y, { button });
  await mouseUp(cdp, x, y, { button });
  await sleep(150);
}

async function waitFor(check, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await sleep(200);
  }
}

const memoFiles = (vaultDir) => {
  const dir = path.join(vaultDir, "tasks", "_memos");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(".md")).map((name) => path.join(dir, name)) : [];
};

function findPastedPng(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".obsidian") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { const found = findPastedPng(full); if (found) return found; }
    else if (/^Pasted image \d+.*\.png$/.test(entry.name)) return full;
  }
  return null;
}

export async function run({ cdp, vaultDir }) {
  const failures = [];
  const details = [];
  const fail = (message) => { failures.push(message); return { ok: false, failures, details: details.join(" | ") }; };

  const start = toIsoStr(pickAnchorMonday({ minDaysFromToday: 7 }));
  const { parentPath } = await writeDragFixture({ vaultDir, parentName: "E2E Markdown", startDate: start, endDate: addDaysIso(start, 4) });
  try {
    await cdp.waitForExpression(`(() => { const f = app.vault.getAbstractFileByPath(${JSON.stringify(parentPath)}); const c = f && app.metadataCache.getFileCache(f); return !!(c && c.frontmatter && c.frontmatter.gantt === true); })()`, { timeoutMs: 15000, label: "fixture indexed" });
    await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(GANTT)}), true`);
    await cdp.waitForExpression(`document.querySelectorAll(".task-gantt-bar").length === 1`, { timeoutMs: 30000, label: "gantt rendered" });
  } catch (err) {
    return fail(`gantt did not open: ${err.message}`);
  }
  details.push(`trust dialog: ${await dismissTrustDialogIfPresent(cdp)}`);
  await cdp.startErrorCapture();
  cdp.resetCapturedErrors();

  // 1. Add a Markdown memo from the bar's menu.
  const bar = await rectOf(cdp, ".task-gantt-bar");
  if (!bar) return fail("no bar to right-click");
  await clickAt(cdp, bar.left + 12, bar.top + bar.height / 2, "right");
  const itemShown = await cdp.evaluate(`(() => { const el = [...document.querySelectorAll(".menu-item")].find((e) => e.textContent.includes("メモを追加")); if (!el) return false; el.setAttribute("data-e2e", "add-memo"); return true; })()`);
  if (!itemShown) return fail("the bar menu has no 「メモを追加」");
  await clickAt(cdp, ...Object.values(centerOf(await rectOf(cdp, "[data-e2e=add-memo]"))));
  try {
    await cdp.waitForExpression(`!!document.querySelector(".vg-memo-edit")`, { timeoutMs: 5000, label: "draft textarea" });
  } catch (err) {
    return fail(`no draft bubble: ${err.message}`);
  }
  await setFieldValue(cdp, ".vg-memo-edit", MEMO_TEXT, { multiline: true });
  await keydownOn(cdp, ".vg-memo-edit", "Enter");
  let notePath;
  try {
    notePath = await waitFor(() => memoFiles(vaultDir)[0], "memo note");
  } catch (err) {
    return fail(`the memo note was not created: ${err.message}`);
  }
  const body = () => fs.readFileSync(notePath, "utf8");
  try {
    await cdp.waitForExpression(`(() => { const t = document.querySelector(".vg-memo .vg-memo-text.is-md"); return !!t && !!t.querySelector("strong") && t.querySelectorAll("li").length === 2 && !!t.querySelector("input.task-list-item-checkbox") && !!t.querySelector("a.internal-link") && !!t.querySelector("a.external-link"); })()`, { timeoutMs: 10000, label: "rendered Markdown" });
  } catch (err) {
    const html = await cdp.evaluate(`document.querySelector(".vg-memo .vg-memo-text")?.outerHTML ?? null`);
    return fail(`the bubble did not render the Markdown: ${err.message}\n${html}`);
  }
  details.push("OK render");

  // 2. Tick the task with a real click.
  await clickAt(cdp, ...Object.values(centerOf(await rectOf(cdp, ".vg-memo-text input.task-list-item-checkbox"))));
  try {
    await waitFor(() => body().includes("- [x] 作業"), "task ticked in the note");
  } catch (err) {
    return fail(`clicking the checkbox did not tick the note: ${err.message}\n${body()}`);
  }
  details.push("OK task toggle");

  // 3. Edit and paste a PNG.
  await cdp.waitForExpression(`!!document.querySelector(".vg-memo-text.is-md")`, { timeoutMs: 5000, label: "re-rendered" });
  const textRect = await rectOf(cdp, ".vg-memo .vg-memo-text");
  await dblclickAt(cdp, textRect.left + 8, textRect.bottom - 4);
  try {
    await cdp.waitForExpression(`!!document.querySelector(".vg-memo-edit")`, { timeoutMs: 5000, label: "edit mode" });
  } catch (err) {
    return fail(`double-click did not start editing: ${err.message}`);
  }
  const pasted = await cdp.evaluate(`(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160; canvas.height = 100;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#3a7bd5"; ctx.fillRect(0, 0, 160, 100);
    ctx.fillStyle = "#fff"; ctx.fillRect(20, 20, 60, 30);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "image.png", { type: "image/png" }));
    const area = document.querySelector(".vg-memo-edit");
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    const evt = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    area.dispatchEvent(evt);
    return evt.defaultPrevented;
  })()`);
  if (!pasted) return fail("the paste of an image was not handled (default not prevented)");
  try {
    await cdp.waitForExpression(`/!\\[\\[Pasted image [^\\]]+\\.png\\]\\]/.test(document.querySelector(".vg-memo-edit")?.value ?? "")`, { timeoutMs: 10000, label: "link inserted at the cursor" });
  } catch (err) {
    return fail(`no embed link in the text area: ${err.message}`);
  }
  await keydownOn(cdp, ".vg-memo-edit", "Enter");
  try {
    await waitFor(() => /!\[\[Pasted image [^\]|]+\.png\]\]/.test(body()), "embed in the note");
  } catch (err) {
    return fail(`the note body lacks the embed: ${err.message}\n${body()}`);
  }
  const png = findPastedPng(vaultDir);
  if (!png) return fail("the pasted PNG is not in the vault");
  if (fs.statSync(png).size < 100) return fail(`the stored PNG is ${fs.statSync(png).size} bytes`);
  try {
    await cdp.waitForExpression(`(() => { const img = document.querySelector(".vg-memo-text img"); return !!img && img.complete && img.naturalWidth > 0; })()`, { timeoutMs: 10000, label: "image shown in the bubble" });
  } catch (err) {
    return fail(`the bubble does not show the image: ${err.message}`);
  }
  details.push(`OK paste → ${path.basename(png)}`);

  // 4. Resize with the corner grip.
  const boxBefore = await rectOf(cdp, ".vg-memo");
  const imgRect = await rectOf(cdp, ".vg-memo-text img");
  await moveMouse(cdp, imgRect.left + imgRect.width / 2, imgRect.top + imgRect.height / 2);
  try {
    await cdp.waitForExpression(`getComputedStyle(document.querySelector(".vg-memo-img-grip")).display === "block"`, { timeoutMs: 5000, label: "grip shown on hover" });
  } catch (err) {
    return fail(`no resize grip on hover: ${err.message}`);
  }
  const grip = centerOf(await rectOf(cdp, ".vg-memo-img-grip"));
  await dragGesture(cdp, { fromX: grip.x, fromY: grip.y, toX: grip.x + 120, toY: grip.y + 40 });
  let width;
  try {
    width = Number(await waitFor(() => body().match(/!\[\[Pasted image [^\]|]+\.png\|(\d+)\]\]/)?.[1], "width in the note"));
  } catch (err) {
    const notices = await cdp.evaluate(`[...document.querySelectorAll(".notice")].map((n) => n.textContent)`);
    return fail(`dragging the grip did not write |W: ${err.message}\nnotices: ${JSON.stringify(notices)}\n${body()}`);
  }
  if (!(width > imgRect.width + 40)) return fail(`the width ${width} did not grow from ${imgRect.width}`);
  try {
    await cdp.waitForExpression(`Math.round(document.querySelector(".vg-memo-text img").getBoundingClientRect().width) === ${width} || Math.abs(document.querySelector(".vg-memo-text img").getBoundingClientRect().width - ${width}) < 2`, { timeoutMs: 8000, label: "re-rendered at the new width" });
  } catch (err) {
    const seen = await cdp.evaluate(`(() => { const i = document.querySelector(".vg-memo-text img"); const b = document.querySelector(".vg-memo"); return JSON.stringify({ img: i && i.getBoundingClientRect().width, style: i && i.getAttribute("style"), width: i && i.getAttribute("width"), box: b.getBoundingClientRect().width }); })()`);
    return fail(`the image is not shown at ${width}px: ${err.message} ${seen}`);
  }
  const boxAfter = await rectOf(cdp, ".vg-memo");
  if (!(boxAfter.width > boxBefore.width)) return fail(`the bubble did not grow (${boxBefore.width} -> ${boxAfter.width})`);
  details.push(`OK resize → |${width}, bubble ${Math.round(boxBefore.width)} → ${Math.round(boxAfter.width)}`);

  const errors = cdp.capturedErrors();
  if (errors.length) failures.push(`console errors: ${JSON.stringify(errors).slice(0, 500)}`);
  return { ok: failures.length === 0, failures, details: details.join(" | ") };
}
