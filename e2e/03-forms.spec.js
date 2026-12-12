import { expect, test } from "@playwright/test";
import { queryOne, utcToday } from "./sql.js";
import { shot, watchPage } from "./support.js";

async function cleanup(request) {
  const response = await request.get("/api/athletes?q=e2e-");
  const body = await response.json();
  for (const athlete of body.athletes || []) await request.delete(`/api/athletes/${athlete.id}`);
}

test.afterAll(async ({ request }) => {
  await cleanup(request);
});

test("athlete form shows the API validation messages", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/athletes");
  await expect(page.locator("#team option")).toHaveCount(6);
  await page.locator("#add-athlete").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Add athlete" })).toBeVisible();
  await dialog.locator("button[type=submit]").click();
  await expect(dialog.locator("[data-error-for='name']")).toHaveText(/name is required/i);
  await expect(dialog.locator("[data-error-for='email']")).toHaveText(/email is required/i);
  await expect(dialog.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByLabel("Name").fill("E2E Invalid");
  await dialog.getByLabel("Email").fill("not-an-email");
  await dialog.getByLabel("Phone").fill("abc");
  await dialog.locator("button[type=submit]").click();
  await expect(dialog.locator("[data-error-for='email']")).toContainText("example.com");
  await expect(dialog.locator("[data-error-for='phone']")).not.toBeEmpty();
  await shot(page, "form-validation-1440", false);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("create, edit, and delete an athlete, session, and note", async ({ page, request }) => {
  test.setTimeout(90_000);
  await cleanup(request);
  const email = `e2e-probe-${Date.now()}@example.com`;
  await page.setViewportSize({ width: 1440, height: 900 });
  const watch = watchPage(page);
  await page.route(/\/api\/athletes$/, async (route) => {
    try {
      if (route.request().method() === "POST") {
        await expect(page.getByRole("dialog").locator("button[type=submit]")).toHaveText("Saving…");
      }
    } finally {
      await route.continue();
    }
  });
  await page.goto("/athletes");
  await expect(page.locator("#team option")).toHaveCount(6);
  await page.locator("#add-athlete").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(`E2E ${"A".repeat(80)}`);
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Phone").fill("555-0188");
  await dialog.getByLabel("Sport").selectOption("running");
  await dialog.locator("button[type=submit]").click();
  await expect(dialog.locator("[data-error-for='name']")).toContainText("80");
  await dialog.getByLabel("Name").fill("E2E Probe");
  await dialog.locator("button[type=submit]").click();
  await expect(dialog).toBeHidden();
  await page.locator("#q").fill("E2E Probe");
  const row = page.locator("#athlete-rows tr", { hasText: "E2E Probe" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Prospect");
  await row.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog");
  await edit.getByLabel("Phone").fill("555-0166");
  await edit.locator("button[type=submit]").click();
  await expect(edit).toBeHidden();
  await row.getByRole("link", { name: "E2E Probe" }).click();
  await expect(page.locator("#athlete-name")).toHaveText("E2E Probe");
  await expect(page.locator("#profile")).toContainText("555-0166");
  await expect(page.locator("#profile")).toContainText(email);
  await expect(page.locator("#plan-body")).toContainText("Running intro plan");
  await expect(page.locator("#plan-body")).toContainText("Prospect");

  await page.locator("#edit-athlete").click();
  const rename = page.getByRole("dialog");
  await rename.getByLabel("Name").fill("E2E Probe Edited");
  await rename.locator("button[type=submit]").click();
  await expect(page.locator("#athlete-name")).toHaveText("E2E Probe Edited");

  await page.locator("#add-session").click();
  const session = page.getByRole("dialog");
  await session.getByLabel("Intensity").fill("11");
  await session.getByLabel("Duration").fill("0");
  await session.getByLabel("Date").fill("2099-01-01");
  await session.locator("button[type=submit]").click();
  await expect(session.locator("[data-error-for='intensity']")).toHaveText("Intensity must be a whole number from 1 to 10");
  await expect(session.locator("[data-error-for='durationMin']")).toHaveText("Duration must be a whole number from 1 to 300");
  await expect(session.locator("[data-error-for='sessionDate']")).toContainText("future");
  await shot(page, "form-session-validation-1440", false);
  await session.getByLabel("Date").fill(utcToday());
  await session.getByLabel("Duration").fill("45");
  await session.getByLabel("Intensity").fill("7");
  await session.getByLabel("Sport").selectOption("running");
  await session.getByLabel("Attended").uncheck();
  await session.locator("button[type=submit]").click();
  await expect(session).toBeHidden();
  await expect(page.locator("#session-rows")).toContainText("No");
  await expect(page.locator("#session-rows")).toContainText("45 min");

  await page.locator("#session-rows").getByRole("button", { name: "Edit" }).click();
  const sessionEdit = page.getByRole("dialog");
  await sessionEdit.getByLabel("Duration").fill("50");
  await sessionEdit.getByLabel("Attended").check();
  await sessionEdit.locator("button[type=submit]").click();
  await expect(page.locator("#session-rows")).toContainText("50 min");
  await expect(page.locator("#session-rows")).toContainText("Yes");

  await page.locator("#add-note").click();
  const note = page.getByRole("dialog");
  await note.locator("button[type=submit]").click();
  await expect(note.locator("[data-error-for='body']")).toHaveText(/note is required/i);
  await note.getByLabel("Note", { exact: true }).fill("E2E keep the warm-up the same.");
  await note.locator("button[type=submit]").click();
  await expect(page.locator(".note")).toContainText("E2E keep the warm-up the same.");
  await page.locator(".note").getByRole("button", { name: "Edit" }).click();
  const noteEdit = page.getByRole("dialog");
  await noteEdit.getByLabel("Note", { exact: true }).fill("E2E note edited.");
  await noteEdit.locator("button[type=submit]").click();
  await expect(page.locator(".note")).toContainText("E2E note edited.");
  await page.locator(".note").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete note" }).click();
  await expect(page.locator("#note-empty")).toBeVisible();

  await page.locator("#session-rows").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete session" }).click();
  await expect(page.locator("#session-empty")).toBeVisible();
  await expect(page.locator("#load-chart .empty")).toBeVisible();
  await expect(page.locator("#attendance-chart .empty")).toContainText(/no sessions/i);
  await shot(page, "athlete-empty-charts-1440");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#add-note").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot(page, "form-note-390", false);
  await page.keyboard.press("Escape");

  await page.locator("#delete-athlete").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete athlete" }).click();
  await expect(page).toHaveURL(/\/athletes$/);
  await page.locator("#q").fill("E2E Probe Edited");
  await expect(page.locator("#athlete-empty")).toBeVisible();
  const unexpected = watch.errors.filter((message) => !/Failed to load resource: the server responded with a status of 400/.test(message));
  expect(unexpected, unexpected.join("\n")).toEqual([]);
});

test("stage menu moves a plan and can move it back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/plans");
  await expect(page.locator("[data-stage='Prospect'] .plan-card").first()).toBeVisible();
  const card = page.locator("[data-stage='Prospect'] .plan-card").first();
  const name = (await card.locator("a").innerText()).trim();
  try {
    await card.getByLabel(`Stage for ${name}`).selectOption("Paused");
    await expect(page.locator("[data-stage='Paused'] .plan-card", { hasText: name })).toBeVisible();
    const stored = queryOne(
      "SELECT p.stage AS stage FROM plans p JOIN athletes a ON a.id = p.athlete_id WHERE a.name = ? ORDER BY p.id DESC LIMIT 1",
      name,
    );
    expect(stored.stage).toBe("Paused");
  } finally {
    const moved = page.locator(".plan-card", { hasText: name }).first();
    if (await moved.count()) await moved.locator("select").selectOption("Prospect");
    await expect(page.locator("[data-stage='Prospect'] .plan-card", { hasText: name })).toBeVisible();
  }
});

test("dragging a plan card changes its stage", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/plans");
  const card = page.locator("[data-stage='Trial'] .plan-card").first();
  await expect(card).toBeVisible();
  const name = (await card.locator("a").innerText()).trim();
  try {
    await page.evaluate(() => {
      const card = document.querySelector("[data-stage='Trial'] .plan-card");
      const column = document.querySelector("[data-stage='Completed']");
      const dataTransfer = new DataTransfer();
      card.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
      column.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
      column.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    });
    await expect(page.locator("[data-stage='Completed'] .plan-card", { hasText: name })).toBeVisible({ timeout: 10_000 });
    const stored = queryOne(
      "SELECT p.stage AS stage FROM plans p JOIN athletes a ON a.id = p.athlete_id WHERE a.name = ? ORDER BY p.id DESC LIMIT 1",
      name,
    );
    expect(stored.stage).toBe("Completed");
  } finally {
    const moved = page.locator(".plan-card", { hasText: name }).first();
    if (await moved.count()) {
      await moved.locator("select").selectOption("Trial");
      await expect(page.locator("[data-stage='Trial'] .plan-card", { hasText: name })).toBeVisible();
    }
  }
});

test("a new athlete with no sessions shows empty charts and lists", async ({ page, request }) => {
  const email = `e2e-empty-${Date.now()}@example.com`;
  const response = await request.post("/api/athletes", { data: { name: "E2E Empty", email, sport: "swimming", phone: "555-0177" } });
  expect(response.status()).toBe(201);
  const athlete = await response.json();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/athletes/${athlete.id}`);
    await expect(page.locator("#athlete-name")).toHaveText("E2E Empty");
    await expect(page.locator("#session-empty")).toBeVisible();
    await expect(page.locator("#note-empty")).toBeVisible();
    await expect(page.locator("#load-chart .empty")).toContainText(/no sessions/i);
    await expect(page.locator("#attendance-chart .empty")).toContainText(/no sessions/i);
    await expect(page.locator("#load-chart svg")).toHaveCount(0);
    await shot(page, "athlete-no-sessions-1440");
  } finally {
    await request.delete(`/api/athletes/${athlete.id}`);
  }
});
