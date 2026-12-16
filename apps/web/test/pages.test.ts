import { expect, test } from "vitest";
import { pageFrom } from "../src/pages.ts";

test("an address without a page, or with one that does not exist, opens the fleet", () => {
  expect(["", "#", "#queue", "#fleet", "#printers"].map(pageFrom)).toEqual(["fleet", "fleet", "fleet", "fleet", "printers"]);
});
