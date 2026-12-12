import fs from "node:fs";
import { expect } from "@playwright/test";

export const SHOTS = "/tmp/courtside-e2e";

export function watchPage(page) {
  const errors = [];
  const failed = [];
  const external = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (host !== "localhost" && host !== "127.0.0.1") external.push(request.url());
  });
  return { errors, failed, external };
}

export async function shot(page, name, fullPage = true) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
}

export async function expectNoPageScroll(page) {
  const delta = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(delta, `page scrolls horizontally by ${delta}px`).toBeLessThanOrEqual(1);
}

export async function expectClean(watch) {
  expect(watch.errors, watch.errors.join("\n")).toEqual([]);
  expect(watch.failed, watch.failed.join("\n")).toEqual([]);
  expect(watch.external, watch.external.join("\n")).toEqual([]);
}

export function parseUiNumber(text) {
  const cleaned = String(text).replace(/,/g, "").replace(/^\+/, "").trim();
  return Number(cleaned);
}

export function gb(value) {
  return new Intl.NumberFormat("en-GB").format(value);
}
