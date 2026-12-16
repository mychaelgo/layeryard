import type { PrinterSetup } from "@layeryard/core";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { AddPrinter } from "./AddPrinter.tsx";
import { EditPrinter } from "./EditPrinter.tsx";
import { FleetPage } from "./FleetPage.tsx";
import { type Frame, WaitingPage } from "./PageTop.tsx";
import { PrintersPage } from "./PrintersPage.tsx";
import { RemovePrinter } from "./RemovePrinter.tsx";
import type { Link } from "./link.ts";
import { PAGES, pageFrom } from "./pages.ts";
import type { SetupApi } from "./setup.ts";
import { useSetup } from "./useSetup.ts";

type Open = { kind: "add" } | { kind: "edit" | "remove"; printer: PrinterSetup } | null;

export function App({ link, now, api }: { link: Link; now: number; api: SetupApi }) {
  const page = usePage();
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState<Open>(null);
  const [news, setNews] = useState("");
  const fleet = link.kind === "live" ? link.printers.map(({ id, name }) => `${id} ${name}`).join("\n") : null;
  const setup = useSetup(api, fleet);
  const example = setup.known?.example ?? false;

  const closed = useCallback(() => setOpen(null), []);
  const saved = (what: string) => {
    setNews(what);
    setup.reload();
  };

  const frame = { now, example, headingRef: heading, onAdd: () => setOpen({ kind: "add" }) } satisfies Omit<Frame, "link">;
  return (
    <div className="app">
      <nav aria-label="Pages">
        <p className="product">LayerYard</p>
        {PAGES.map(({ id, title }) => (
          <a key={id} href={`#${id}`} aria-current={id === page ? "page" : undefined}>
            {title}
          </a>
        ))}
      </nav>
      <main>
        {link.kind === "connecting" || link.kind === "unreachable" ? (
          <WaitingPage {...frame} link={link} />
        ) : page === "fleet" ? (
          <FleetPage {...frame} link={link} printers={link.printers} />
        ) : (
          <PrintersPage
            {...frame}
            link={link}
            printers={link.printers}
            setup={setup}
            onEdit={(printer) => setOpen({ kind: "edit", printer })}
            onRemove={(printer) => setOpen({ kind: "remove", printer })}
          />
        )}
      </main>
      <p className="unseen" role="status">
        {news}
      </p>
      {open?.kind === "add" && (
        <AddPrinter
          api={api}
          taken={example ? [] : (setup.known?.printers.map(({ name }) => name) ?? [])}
          onAdded={({ name }) => saved(`${name} was added.`)}
          onClosed={closed}
        />
      )}
      {open?.kind === "edit" && (
        <EditPrinter api={api} printer={open.printer} onChanged={() => saved("Changes saved.")} onClosed={closed} />
      )}
      {open?.kind === "remove" && (
        <RemovePrinter
          api={api}
          printer={open.printer}
          onRemoved={() => {
            saved(`${open.printer.name} was removed.`);
            // The button that had focus goes away with its printer.
            heading.current?.focus();
          }}
          onClosed={closed}
        />
      )}
    </div>
  );
}

function usePage() {
  return pageFrom(useSyncExternalStore(onHashChange, () => location.hash, () => ""));
}

function onHashChange(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}
