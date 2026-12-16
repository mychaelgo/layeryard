import type { CheckResponse, PrinterReport } from "@layeryard/core";
import { Spools } from "./Spools.tsx";
import { listNames } from "./summary.ts";
import { answerText, asSentence } from "./words.ts";

export function CheckResult({ result }: { result: CheckResponse }) {
  if (result.kind === "failed") {
    return (
      <div className="answer answer-failed">
        <p className="answer-title">The printer did not connect</p>
        <p>{asSentence(result.reason)}</p>
        <p className="quiet">You can still add it. LayerYard keeps trying to connect.</p>
      </div>
    );
  }
  const { report } = result;
  return (
    <div className="answer">
      <p className="answer-title">The printer answered</p>
      <dl>
        <div>
          <dt>Now</dt>
          <dd>{answerText(report)}</dd>
        </div>
        <div>
          <dt>{report.tools.length === 1 ? "Tool" : "Tools"}</dt>
          <dd>{toolsText(report)}</dd>
        </div>
        <div>
          {/* The units name themselves, so only a screen reader needs the term. */}
          <dt className={report.feeders.length > 0 ? "unseen" : undefined}>Filament</dt>
          <dd>{report.feeders.length > 0 ? <Spools report={report} materials /> : "The printer lists none."}</dd>
        </div>
      </dl>
    </div>
  );
}

/** "Left nozzle and right nozzle", while names such as "T1" stay as they are. */
function toolsText({ tools }: PrinterReport): string {
  return listNames(tools.map(({ label }, index) => (index > 0 && / nozzle$/i.test(label) ? label.toLowerCase() : label)));
}
