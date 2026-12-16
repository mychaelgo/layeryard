import type { Ref } from "react";
import type { Link } from "./link.ts";
import { ago } from "./time.ts";

/** What every page needs around its own content. */
export type Frame = {
  link: Link;
  now: number;
  example: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onAdd: () => void;
};

export function PageTop({
  link,
  now,
  example,
  headingRef,
  onAdd,
  heading,
  sentence,
}: Frame & { heading: string; sentence: string }) {
  return (
    <>
      <header className="top">
        <div aria-live="polite">
          <h1 ref={headingRef} tabIndex={-1}>
            {heading}
          </h1>
          {sentence && <p>{sentence}</p>}
        </div>
        {(link.kind === "live" || link.kind === "lost") && (
          <button type="button" className="button button-main" onClick={onAdd}>
            Add printer
          </button>
        )}
      </header>
      {link.kind === "lost" && (
        <p className="notice notice-lost" role="status">
          <strong>Not connected to the server.</strong>{" "}
          {link.why === "unreadable"
            ? "It sent something this page cannot read. Reload the page."
            : "This page keeps trying."}{" "}
          What you see was true {ago(link.since, now)}.
        </p>
      )}
      {example && (
        <p className="notice">
          <strong>These are example printers.</strong> Adding your first printer replaces them.
        </p>
      )}
    </>
  );
}

type Waiting = Exclude<Link, { printers: unknown }>;

/** Stands in for any page until the first message arrives. */
export function WaitingPage({ link, ...frame }: Omit<Frame, "link"> & { link: Waiting }) {
  return <PageTop {...frame} link={link} {...waitingText(link)} />;
}

function waitingText(link: Waiting): { heading: string; sentence: string } {
  if (link.kind === "connecting") {
    return { heading: "Connecting to the server", sentence: "Your printers appear here when it answers." };
  }
  return link.why === "unreadable"
    ? {
        heading: "This page cannot read what the server sends",
        sentence: "The server may have been updated. Reload the page.",
      }
    : {
        heading: "The server is not answering",
        sentence: "Check that LayerYard is running on its computer. This page keeps trying.",
      };
}
