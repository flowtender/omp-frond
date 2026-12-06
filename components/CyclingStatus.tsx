"use client";

/** Shows one status label, or rotates through several every second with a cross-fade, at a constant height. */

import { useEffect, useState } from "react";

const CYCLE_MS = 1000;

export function CyclingStatus({ labels }: { labels: readonly string[] }) {
  const [index, setIndex] = useState(0);
  const count = labels.length;
  useEffect(() => {
    if (count < 2) return;
    const timer = setInterval(() => setIndex((current) => current + 1), CYCLE_MS);
    return () => clearInterval(timer);
  }, [count]);
  if (count < 2) return <div className="break-words">{labels[0]}</div>;
  const active = index % count;
  // Every label sits in the same grid cell, so the line is as tall as the tallest and only opacity changes.
  return (
    <div className="grid" aria-live="off">
      {labels.map((label, i) => (
        <div key={label} className="break-words transition-opacity duration-200 motion-reduce:transition-none [grid-area:1/1]"
          style={{ opacity: i === active ? 1 : 0 }} aria-hidden={i !== active}>
          {label}
        </div>
      ))}
    </div>
  );
}
