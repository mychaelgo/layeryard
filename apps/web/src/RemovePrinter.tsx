import type { PrinterSetup } from "@layeryard/core";
import { useState } from "react";
import { Dialog } from "./Dialog.tsx";
import type { SetupApi } from "./setup.ts";
import { asSentence } from "./words.ts";

type Props = { api: SetupApi; printer: PrinterSetup; onRemoved: () => void; onClosed: () => void };

export function RemovePrinter({ api, printer, onRemoved, onClosed }: Props) {
  const [state, setState] = useState<{ removing: boolean; problem: string | null }>({ removing: false, problem: null });

  async function remove(close: () => void) {
    setState({ removing: true, problem: null });
    const answer = await api.remove(printer.id);
    if (!answer.ok) return setState({ removing: false, problem: asSentence(answer.problem.error) });
    close();
    onRemoved();
  }

  return (
    <Dialog title={`Remove ${printer.name}?`} onClosed={onClosed}>
      {(close) => (
        <>
          <p className="before">
            LayerYard stops watching it and deletes its saved details. A print that is running carries on. You can add the
            printer again later.
          </p>
          <div role="alert">{state.problem && <p className="problem">{state.problem}</p>}</div>
          <footer>
            <button type="button" className="button button-plain" onClick={close}>
              Cancel
            </button>
            <button type="button" className="button button-danger" disabled={state.removing} onClick={() => void remove(close)}>
              {state.removing ? "Removing" : "Remove printer"}
            </button>
          </footer>
        </>
      )}
    </Dialog>
  );
}
