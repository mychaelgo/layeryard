import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { FleetScreen } from "../src/FleetScreen.tsx";
import { NOW, scenes } from "../src/fixtures/fleet.ts";

test.each(Object.entries(scenes))("the %s screen has one heading, names every printer and offers no dead buttons", (_, { link }) => {
  const html = renderToStaticMarkup(<FleetScreen link={link} now={NOW} />);
  expect(html.match(/<h1/g)).toHaveLength(1);
  expect(html).not.toMatch(/<button/);
  const printers = "printers" in link ? link.printers : [];
  expect(html.match(/<h2/g) ?? []).toHaveLength(printers.length);
  expect(html.match(/role="img" aria-label="[^"]+"/g) ?? []).toHaveLength(printers.length);
});
