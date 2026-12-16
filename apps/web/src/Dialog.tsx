import { type ReactNode, type RefObject, useEffect, useId, useRef } from "react";

type Props = {
  title: string;
  /** Called after the dialog has closed, by which time the browser has put focus back. */
  onClosed: () => void;
  children: (close: () => void) => ReactNode;
};

export function Dialog({ title, onClosed, children }: Props) {
  const ref: RefObject<HTMLDialogElement | null> = useRef(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={heading} onClose={onClosed}>
      <h2 id={heading}>{title}</h2>
      {children(() => ref.current?.close())}
    </dialog>
  );
}
