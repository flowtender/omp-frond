"use client";

/** React slider whose value changes only by dragging its thumb or pressing keys on it, never by the wheel, a track tap or a page scroll. */

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { sliderValueFromDrag, sliderValueFromKey } from "@/lib/slider-value";

interface Drag {
  pointerId: number;
  startX: number;
  startValue: number;
  travelPx: number;
}

/**
 * The thumb is the only control: it has `touch-action: pan-y`, so a vertical swipe that starts on it scrolls the page
 * (the browser cancels the pointer) and a horizontal one drags it. The track ignores pointers.
 */
export function ConfigSlider({
  value,
  min,
  max,
  step,
  label,
  valueText,
  disabled = false,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  valueText?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const range = { min, max, step };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (disabled || !track || event.button !== 0) return;
    const thumb = event.currentTarget;
    thumb.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startValue: value,
      travelPx: track.clientWidth - thumb.offsetWidth,
    };
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const next = sliderValueFromDrag(current.startValue, event.clientX - current.startX, current.travelPx, range);
    if (next !== value) onChange(next);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey) return;
    const next = sliderValueFromKey(event.key, value, range);
    if (next === null) return;
    event.preventDefault();
    if (next !== value) onChange(next);
  };

  return (
    <div
      ref={trackRef}
      className={`config-slider${dragging ? " is-dragging" : ""}${disabled ? " is-disabled" : ""}`}
      style={{ "--slider-fill": (value - min) / (max - min) } as CSSProperties}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText}
        aria-orientation="horizontal"
        aria-disabled={disabled || undefined}
        className="config-slider-thumb"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
