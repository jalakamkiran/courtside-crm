import { api } from "./api.js";
import { STAGES, sportLabel } from "./format.js";
import { initShell } from "./shell.js";
import { el, showBanner, toast } from "./ui.js";

initShell();

let plans = [];

async function move(id, stage, name) {
  showBanner("page-error", "");
  try {
    await api(`/api/plans/${id}/stage`, { method: "POST", body: { stage } });
    document.getElementById("plan-status").textContent = `Moved ${name} to ${stage}`;
    toast(`Moved to ${stage}`);
    await load();
  } catch (error) {
    showBanner("page-error", error.fields?.stage || error.message || "Could not change the stage.");
    await load();
  }
}

function card(plan) {
  const select = el("select", { "aria-label": `Stage for ${plan.athleteName}` });
  for (const stage of STAGES) {
    const option = el("option", { value: stage }, stage);
    if (stage === plan.stage) option.selected = true;
    select.append(option);
  }
  select.addEventListener("change", () => move(plan.id, select.value, plan.athleteName));
  select.addEventListener("mousedown", (event) => event.stopPropagation());
  const node = el("article", { class: "plan-card", draggable: "true" }, [
    el("p", { class: "drag-label" }, "Drag card"),
    el("a", { href: `/athletes/${plan.athleteId}` }, plan.athleteName),
    el("p", {}, plan.title),
    el("p", { class: "hint" }, sportLabel(plan.sport)),
    el("label", { class: "field" }, [el("span", {}, "Stage"), select]),
  ]);
  node.addEventListener("dragstart", (event) => {
    if (event.target.closest("select, a, label")) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("text/plain", String(plan.id));
    event.dataTransfer.effectAllowed = "move";
    node.dataset.dragging = "true";
  });
  node.addEventListener("dragend", () => {
    delete node.dataset.dragging;
  });
  return node;
}

function render() {
  const board = document.getElementById("board");
  board.replaceChildren();
  for (const stage of STAGES) {
    const items = plans.filter((plan) => plan.stage === stage);
    const list = el("div", { class: "column-cards" });
    if (!items.length) list.append(el("p", { class: "empty-mini" }, "No plans"));
    for (const plan of items) list.append(card(plan));
    const column = el("section", { class: "column", "data-stage": stage }, [
      el("div", { class: "column-head" }, [
        el("h2", {}, stage),
        el("span", { class: "badge" }, String(items.length)),
      ]),
      list,
    ]);
    column.setAttribute("aria-label", `${stage}, ${items.length} plans`);
    column.addEventListener("dragover", (event) => {
      event.preventDefault();
      column.classList.add("is-drop");
    });
    column.addEventListener("dragleave", (event) => {
      if (!column.contains(event.relatedTarget)) column.classList.remove("is-drop");
    });
    column.addEventListener("drop", async (event) => {
      event.preventDefault();
      column.classList.remove("is-drop");
      const id = Number(event.dataTransfer.getData("text/plain"));
      const plan = plans.find((item) => item.id === id);
      if (!plan || plan.stage === stage) return;
      await move(id, stage, plan.athleteName);
    });
    board.append(column);
  }
}

async function load() {
  try {
    const data = await api("/api/plans");
    plans = data.plans;
    render();
  } catch (error) {
    showBanner("page-error", error.message || "Could not load plans.");
  }
}

load();
