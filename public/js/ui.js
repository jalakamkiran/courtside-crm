export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = String(value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

let toastTimer;
export function toast(message) {
  const node = document.getElementById("toast");
  if (!node) return;
  node.hidden = false;
  node.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 2800);
}

export function showBanner(id, message) {
  const node = document.getElementById(id);
  if (!node) return;
  if (!message) {
    node.hidden = true;
    node.textContent = "";
    return;
  }
  node.hidden = false;
  node.textContent = message;
}

function fieldInput(field, id) {
  if (field.type === "select") {
    const select = el("select", { id, name: field.name });
    for (const option of field.options || []) {
      const node = el("option", { value: option.value }, option.label);
      if (String(field.value ?? "") === String(option.value)) node.selected = true;
      select.append(node);
    }
    return select;
  }
  if (field.type === "textarea") {
    const area = el("textarea", { id, name: field.name, rows: "5" });
    area.value = field.value ?? "";
    return area;
  }
  if (field.type === "checkbox") {
    const input = el("input", { id, name: field.name, type: "checkbox" });
    input.checked = Boolean(field.value);
    return input;
  }
  const input = el("input", {
    id,
    name: field.name,
    type: field.type || "text",
    autocomplete: field.name === "email" ? "off" : "on",
  });
  if (field.min != null) input.min = field.min;
  if (field.max != null) input.max = field.max;
  if (field.placeholder) input.placeholder = field.placeholder;
  input.value = field.value ?? "";
  return input;
}

function applyErrors(form, fields) {
  let focused = false;
  const leftover = [];
  for (const [key, message] of Object.entries(fields || {})) {
    const slot = form.querySelector(`[data-error-for="${key}"]`);
    const wrap = form.querySelector(`[data-field="${key}"]`);
    if (!slot) {
      leftover.push(message);
      continue;
    }
    slot.textContent = message;
    if (wrap) wrap.classList.add("invalid");
    const input = wrap?.querySelector("input, select, textarea");
    if (input) input.setAttribute("aria-invalid", "true");
    if (!focused && input) {
      input.focus();
      focused = true;
    }
  }
  return leftover;
}

function clearErrors(form) {
  form.querySelectorAll(".field-error").forEach((node) => {
    node.textContent = "";
  });
  form.querySelectorAll(".field").forEach((node) => node.classList.remove("invalid"));
  form.querySelectorAll("[aria-invalid]").forEach((node) => node.removeAttribute("aria-invalid"));
}

function closeModal(result, resolve) {
  document.body.classList.remove("modal-open");
  document.getElementById("modal-root").replaceChildren();
  resolve(result);
}

export function openForm({ title, submitLabel = "Save", fields, onSubmit }) {
  return new Promise((resolve) => {
    const root = document.getElementById("modal-root");
    const banner = el("p", { class: "banner" });
    banner.hidden = true;
    const form = el("form", { class: "form", novalidate: "novalidate" });
    const inputs = {};
    for (const field of fields) {
      const id = `f-${field.name}`;
      const wrap = el("div", { class: field.type === "checkbox" ? "field check" : "field", "data-field": field.name });
      const input = fieldInput(field, id);
      const label = el("label", { for: id }, field.label);
      if (field.type === "checkbox") wrap.append(input, label);
      else wrap.append(label, input);
      if (field.help) wrap.append(el("p", { class: "help" }, field.help));
      const error = el("p", { class: "field-error", id: `${id}-error`, "data-error-for": field.name, role: "alert" });
      input.setAttribute("aria-describedby", `${id}-error`);
      wrap.append(error);
      form.append(wrap);
      inputs[field.name] = input;
    }
    const cancel = el("button", { type: "button", class: "btn btn-ghost" }, "Cancel");
    const submit = el("button", { type: "submit", class: "btn btn-primary" }, submitLabel);
    form.append(el("div", { class: "form-actions" }, [cancel, submit]));
    const dialog = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "modal-title" }, [
      el("h2", { id: "modal-title" }, title),
      banner,
      form,
    ]);
    const backdrop = el("div", { class: "modal-back" }, dialog);
    root.replaceChildren(backdrop);
    document.body.classList.add("modal-open");
    const first = dialog.querySelector("input, select, textarea");
    first?.focus();

    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      }
    };
    const finish = (result) => {
      document.removeEventListener("keydown", onKey);
      closeModal(result, resolve);
    };
    document.addEventListener("keydown", onKey);
    cancel.addEventListener("click", () => finish(null));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) finish(null);
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearErrors(form);
      banner.hidden = true;
      const payload = {};
      for (const field of fields) {
        const input = inputs[field.name];
        if (field.type === "checkbox") payload[field.name] = input.checked;
        else if (field.type === "number") payload[field.name] = input.value === "" ? "" : Number(input.value);
        else payload[field.name] = input.value;
      }
      submit.disabled = true;
      const previous = submit.textContent;
      submit.textContent = "Saving…";
      try {
        finish(await onSubmit(payload));
      } catch (error) {
        const leftover = applyErrors(form, error.fields || {});
        if (!error.fields || !Object.keys(error.fields).length || leftover.length) {
          banner.hidden = false;
          banner.textContent = leftover.join(" ") || error.message || "Could not save.";
        }
        submit.disabled = false;
        submit.textContent = previous;
      }
    });
  });
}

export function confirmAction({ title, body, confirmLabel = "Delete" }) {
  return new Promise((resolve) => {
    const root = document.getElementById("modal-root");
    const cancel = el("button", { type: "button", class: "btn btn-ghost" }, "Cancel");
    const confirm = el("button", { type: "button", class: "btn btn-danger" }, confirmLabel);
    const dialog = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "confirm-title" }, [
      el("h2", { id: "confirm-title" }, title),
      el("p", { class: "lede" }, body),
      el("div", { class: "form-actions" }, [cancel, confirm]),
    ]);
    const backdrop = el("div", { class: "modal-back" }, dialog);
    root.replaceChildren(backdrop);
    document.body.classList.add("modal-open");
    cancel.focus();
    const onKey = (event) => {
      if (event.key === "Escape") finish(false);
    };
    const finish = (result) => {
      document.removeEventListener("keydown", onKey);
      closeModal(result, resolve);
    };
    document.addEventListener("keydown", onKey);
    cancel.addEventListener("click", () => finish(false));
    confirm.addEventListener("click", () => finish(true));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) finish(false);
    });
  });
}
