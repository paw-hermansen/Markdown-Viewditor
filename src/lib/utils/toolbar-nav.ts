/**
 * Keyboard navigation for toolbar-style button rows (ViewToggle,
 * EditorToolbar). The item list is queried from the component root, so two
 * instances on one page — and tests — never fight over a document-wide
 * selector.
 *
 * This is the toolbar cousin of `listNav` in ./popup.ts: the same wrap-around
 * stepping for a row rather than a popup, with Left/Right as the primary
 * axis and optional radio-group activation.
 */
export interface ToolbarNavOptions {
  /** Selector for the navigable items inside `root`. */
  selector: string;
  /** Also step with ArrowUp/ArrowDown (radio-group convention). */
  vertical?: boolean;
  /** Home/End jump to the first/last item. */
  homeEnd?: boolean;
  /** Move focus AND activate (radio groups); default is focus only. */
  activate?: boolean;
}

/**
 * Handle one keydown for a toolbar row. Returns true when the key was
 * claimed (and prevented); the wrap-around math matches the hand-rolled
 * versions this replaces, quirk included: from an untracked focus (the
 * container itself) a backward step lands on the second-to-last item.
 */
export function toolbarNav(
  e: KeyboardEvent,
  root: HTMLElement,
  options: ToolbarNavOptions,
): boolean {
  const {
    selector,
    vertical = true,
    homeEnd = true,
    activate = false,
  } = options;
  const items = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const currentIndex = items.indexOf(document.activeElement as HTMLElement);

  const step = (next: number) => {
    e.preventDefault();
    items[next]?.focus();
    if (activate) items[next]?.click();
  };

  if (e.key === "ArrowRight" || (vertical && e.key === "ArrowDown")) {
    step((currentIndex + 1) % items.length);
    return true;
  }
  if (e.key === "ArrowLeft" || (vertical && e.key === "ArrowUp")) {
    step((currentIndex - 1 + items.length) % items.length);
    return true;
  }
  if (homeEnd && e.key === "Home") {
    step(0);
    return true;
  }
  if (homeEnd && e.key === "End") {
    step(items.length - 1);
    return true;
  }
  return false;
}
