import { useEffect, useRef, type FocusEvent, type RefObject } from "react";
import { stepFocusId } from "./PreviewQuestions";

/**
 * Another tab can replace or erase what this one shows. A focus that was on something it took away, or on a dialog
 * opened from there, goes to the start of what is shown now. `container` must stay the same element, with these handlers.
 */
export function useLostFocus(container: RefObject<HTMLElement | null>) {
  const focused = useRef<Element>(null);
  useEffect(() => {
    if (!container.current) return;
    const observer = new MutationObserver(() => {
      if (!focused.current || focused.current.isConnected || document.activeElement !== document.body) return;
      focused.current = null;
      container.current?.querySelector<HTMLElement>(`#${stepFocusId}, h1[tabindex]`)?.focus();
    });
    observer.observe(container.current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [container]);
  return {
    onFocus: (event: FocusEvent) => {
      focused.current = event.target;
    },
    onBlur: (event: FocusEvent) => {
      // Changing to another tab also blurs, but the element keeps the focus of its page. Some browsers blur what is removed.
      if (event.target.isConnected && document.activeElement !== event.target) focused.current = null;
    },
  };
}
