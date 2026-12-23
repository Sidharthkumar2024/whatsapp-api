import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("accepts every menu item the partner menu page saves", () => {
  const read = (path: string) => readFileSync(resolve(__dirname, path), "utf8");
  const page = [...read("../../../web/app/partner/menu/page.tsx").matchAll(/\{ key: "(\w+)"/g)].map((m) => m[1]);
  const accepted = read("./partner.routes.ts").match(/const PARTNER_MENU_KEYS = \[([^\]]+)\]/)![1];
  expect(page.length).toBeGreaterThan(10);
  expect(page.filter((key) => !accepted.includes(`"${key}"`))).toEqual([]);
});
