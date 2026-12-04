import { useBlocker } from "@tanstack/react-router";
export function useDirty(dirty: boolean) {
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm("Zahodit neuložené změny?"),
    enableBeforeUnload: dirty,
  });
}
