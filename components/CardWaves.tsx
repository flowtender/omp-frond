/** Renders translucent bands of the session colour that slide back and forth across a chat card. Only opacity and transform animate. */

import { useState, type AnimationEvent } from "react";

export function CardWaves({ repeat }: {
  /** The waves keep sliding instead of playing for one arrival. */
  repeat?: boolean;
}) {
  const [looping, setLooping] = useState(Boolean(repeat));
  const [faded, setFaded] = useState(false);
  if (repeat && !looping) setLooping(true);
  if (repeat && faded) setFaded(false);
  // "ending" keeps the waves sliding while they fade out after `repeat` stops; "done" stops them.
  const mode = repeat ? "loop" : faded ? "done" : looping ? "ending" : "once";
  const finishFade = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.animationName === "chat-card-waves-out" || event.animationName === "chat-card-waves-once") setFaded(true);
  };
  return (
    <div className="chat-card-waves" data-waves={mode} onAnimationEnd={finishFade} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}
