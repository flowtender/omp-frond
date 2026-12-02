/** Wraps keyed children and, when `order` changes, slides each child marked `data-slide-id` from where it was drawn to its new place with a transform animation. */

import { Component, createRef, type ContextType, type ReactNode } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";

const SLIDE_MAX_MS = 300;
const SLIDE_ID = "reorder-slide";

/**
 * The new layout takes its final state at once (ADR 0007). Before the commit the children's boxes are read, a slide still
 * running included, so a card moved again mid-slide starts from where it is drawn.
 */
export class ReorderSlide extends Component<{ order: string; className?: string; children?: ReactNode }, unknown, Map<HTMLElement, DOMRect> | null> {
  static contextType = ChatAnimationsContext;
  declare context: ContextType<typeof ChatAnimationsContext>;
  private root = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: { order: string }) {
    const root = this.root.current;
    if (!root || !this.context || previous.order === this.props.order) return null;
    return new Map(Array.from(root.children)
      .filter((child): child is HTMLElement => child instanceof HTMLElement && child.hasAttribute("data-slide-id"))
      .map((child) => [child, child.getBoundingClientRect()]));
  }

  componentDidUpdate(_previous: unknown, _state: unknown, before: Map<HTMLElement, DOMRect> | null) {
    if (!before) return;
    for (const child of before.keys()) {
      for (const animation of child.getAnimations()) if (animation.id === SLIDE_ID) animation.cancel();
    }
    const moves: [HTMLElement, number, number][] = [];
    for (const [child, from] of before) {
      const to = child.getBoundingClientRect();
      if (Math.abs(from.left - to.left) > 0.5 || Math.abs(from.top - to.top) > 0.5) moves.push([child, from.left - to.left, from.top - to.top]);
    }
    for (const [child, dx, dy] of moves) {
      child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        id: SLIDE_ID,
        duration: Math.min(this.context, SLIDE_MAX_MS),
        easing: "cubic-bezier(.2, .8, .2, 1)",
      });
    }
  }

  render() {
    return <div ref={this.root} className={this.props.className}>{this.props.children}</div>;
  }
}
