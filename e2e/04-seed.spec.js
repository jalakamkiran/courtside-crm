import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { seedFacts, signature } from "./sql.js";

test("seed is idempotent and leaves the documented counts", async ({ request }) => {
  test.setTimeout(120_000);
  const first = execFileSync("npm", ["run", "seed"], {
    cwd: "/agent/repos/courtside",
    encoding: "utf8",
    timeout: 60_000,
  });
  const parsed = JSON.parse(first.slice(first.indexOf("{")));
  expect(parsed.first).toEqual(parsed.second);
  expect(parsed.first).toMatchObject({ teams: 5, athletes: 40, plans: 40, sessions: 300, notes: 60 });
  const afterFirst = signature();
  const facts = seedFacts();
  expect(facts.athletes).toBe(40);
  expect(facts.sessions).toBe(300);
  expect(facts.outsideWindow).toBe(0);
  const second = execFileSync("npm", ["run", "seed"], {
    cwd: "/agent/repos/courtside",
    encoding: "utf8",
    timeout: 60_000,
  });
  expect(second).toContain('"athletes": 40');
  expect(signature()).toBe(afterFirst);
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  const athletes = await (await request.get("/api/athletes")).json();
  expect(athletes.athletes).toHaveLength(40);
  const plans = await (await request.get("/api/plans")).json();
  expect(plans.plans).toHaveLength(40);
});
