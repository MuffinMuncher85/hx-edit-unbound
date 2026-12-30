// Renders the pending confirmation prompt for destructive or state-changing Workbench actions.

import { traceRender } from "../../shared/dev/renderTrace";
import { useEffect, useState } from "react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";

// The pending Workbench question. The runtime's `confirmBox()` returns a promise and receives
// the confirm button's answer (true), Cancel (false), or the typed text when it asked for one.
export default function WorkbenchConfirm() {
  traceRender("WorkbenchConfirm");
  const { answerConfirm } = useWorkbenchRuntime();
  const pending = useWorkbenchStore((state) => state.confirm);
  const [value, setValue] = useState("");
  useEffect(() => {
    setValue(pending?.initial || "");
  }, [pending?.id]);

  useEffect(() => {
    if (!pending) return undefined;
    /** Implements the `key` helper in the workbench confirm module. */
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape") {
        event.stopPropagation();
        answerConfirm(pending.id, false);
      } else if (event.key === "Enter" && target?.tagName !== "BUTTON") {
        event.stopPropagation();
        answerConfirm(pending.id, pending.withInput ? value.trim() : true);
      }
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [pending, value, answerConfirm]);

  if (!pending) return null;
  return (
    <ConfirmDialog
      open
      title=""
      message={pending.message}
      confirmLabel={pending.okLabel || "OK"}
      onCancel={() => answerConfirm(pending.id, false)}
      onConfirm={() => answerConfirm(pending.id, pending.withInput ? value.trim() : true)}
    >
      {pending.withInput ? (
        <input
          autoFocus
          value={value}
          maxLength={40}
          spellCheck={false}
          onChange={(event) => setValue(event.target.value)}
        />
      ) : null}
    </ConfirmDialog>
  );
}
