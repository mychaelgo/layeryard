import "@fontsource-variable/archivo/wdth.css";
import "./tokens.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { FleetScreen } from "./FleetScreen.tsx";
import { useFleet, useNow } from "./useFleet.ts";

function App() {
  return <FleetScreen link={useFleet()} now={useNow()} />;
}

const element = document.getElementById("root");
if (element) {
  const root = createRoot(element);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("fixtures")) {
    const { FixturesPage } = await import("./fixtures/FixturesPage.tsx");
    root.render(<FixturesPage />);
  } else {
    root.render(<App />);
  }
}
