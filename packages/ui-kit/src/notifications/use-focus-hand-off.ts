import {
  type FocusEventHandler,
  type MouseEventHandler,
  type Ref,
  useCallback,
  useLayoutEffect,
  useRef,
} from 'react';

// Inside a shadow root `document.activeElement` is the host, so the focus is read from the root
// the element is in.
function activeElementAround(element: Element): Element | null {
  return (element.getRootNode() as Document | ShadowRoot).activeElement;
}

export function hasFocus(element: Element): boolean {
  return element.contains(activeElementAround(element));
}

export type FocusHandOff = {
  /** Spread on the element that holds the toasts. */
  stackProps: {
    ref: Ref<HTMLDivElement>;
    onFocusCapture: FocusEventHandler<HTMLDivElement>;
    onBlurCapture: FocusEventHandler<HTMLDivElement>;
    onClickCapture: MouseEventHandler<HTMLDivElement>;
  };
  /**
   * Called before a toast's wrapper goes: a toast closed from the keyboard while it has the focus
   * hands it to the toast next to it, or back to where the focus came from when the stack was
   * entered.
   */
  beforeChange: (ids: readonly number[]) => void;
  element: () => HTMLDivElement | null;
};

export function useFocusHandOff(): FocusHandOff {
  const stack = useRef<HTMLDivElement>(null);
  const enteredFrom = useRef<HTMLElement | null>(null);
  const focusInside = useRef(false);
  // ! A pointer click focuses the button in most browsers, so the focus alone does not tell a
  // ! keyboard close from a mouse one; `detail` is 0 for a key press and an assistive-tech click.
  const closedByKeyboard = useRef(false);

  // A window regaining focus reports no `relatedTarget` although the focus never left the stack.
  const onFocusCapture: FocusEventHandler<HTMLDivElement> = ({ relatedTarget }) => {
    const from = relatedTarget instanceof HTMLElement ? relatedTarget : null;
    if (from == null ? !focusInside.current : !stack.current?.contains(from)) {
      enteredFrom.current = from;
    }
    focusInside.current = true;
  };

  const onBlurCapture: FocusEventHandler<HTMLDivElement> = ({ relatedTarget }) => {
    if (relatedTarget instanceof Node && !stack.current?.contains(relatedTarget)) {
      focusInside.current = false;
    }
  };

  const onClickCapture: MouseEventHandler<HTMLDivElement> = ({ detail }) => {
    closedByKeyboard.current = detail === 0;
  };

  const beforeChange = useCallback((ids: readonly number[]): void => {
    const element = stack.current;
    if (element == null || !hasFocus(element)) {
      return;
    }
    const focused = activeElementAround(element);
    const wrapper = focused?.closest<HTMLElement>('[data-notification-id]');
    if (
      ids.length > 0 &&
      (!closedByKeyboard.current ||
        wrapper == null ||
        ids.includes(Number(wrapper.dataset.notificationId)))
    ) {
      return;
    }
    const wrappers = [...element.querySelectorAll<HTMLElement>('[data-notification-id]')];
    const index = wrapper == null ? -1 : wrappers.indexOf(wrapper);
    const kept = (candidate: HTMLElement): boolean =>
      ids.includes(Number(candidate.dataset.notificationId));
    const neighbour =
      wrappers.slice(index + 1).find(kept) ?? wrappers.slice(0, index).findLast(kept);
    const target = neighbour?.querySelector('button') ?? enteredFrom.current;
    if (target?.isConnected) {
      target.focus();
    }
  }, []);

  useLayoutEffect(() => () => beforeChange([]), [beforeChange]);

  return {
    stackProps: { ref: stack, onFocusCapture, onBlurCapture, onClickCapture },
    beforeChange,
    element: useCallback(() => stack.current, []),
  };
}
