import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App } from "../src/App.tsx";
import { NOW, scenes } from "../src/fixtures/fleet.ts";
import { pretendServer } from "../src/fixtures/server.ts";

test.each(Object.entries(scenes))("the %s screen has one heading, names every printer and draws each one", (_, scene) => {
  const html = renderToStaticMarkup(<App link={scene.link} now={NOW} api={pretendServer(scene).api} />);
  expect(html.match(/<h1/g)).toHaveLength(1);
  const printers = "printers" in scene.link ? scene.link.printers : [];
  expect(html.match(/<h2/g) ?? []).toHaveLength(printers.length);
  const drawings = html.match(/role="img" aria-label="[^"]+"/g) ?? [];
  expect(drawings).toHaveLength(Math.max(printers.length, "printers" in scene.link ? 1 : 0));
});

test("the only button on the fleet screen is the one that works", () => {
  const scene = scenes["workshop"];
  if (!scene) throw new Error("No scene");
  const html = renderToStaticMarkup(<App link={scene.link} now={NOW} api={pretendServer(scene).api} />);
  expect(html.match(/<button[^>]*>([^<]*)/g)).toEqual([expect.stringContaining("Add printer")]);
});
