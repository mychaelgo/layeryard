import "@fontsource-variable/geist";
import "./tokens.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { setupApi } from "./setup.ts";
import { useFleet, useNow } from "./useFleet.ts";

function Live() {
  return <App link={useFleet()} now={useNow()} api={setupApi} />;
}

const element = document.getElementById("root");
if (element) {
  const root = createRoot(element);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("fixtures")) {
    const { FixturesPage } = await import("./fixtures/FixturesPage.tsx");
    root.render(<FixturesPage />);
  } else {
    root.render(<Live />);
  }
}
