"use client";

/** Floats todo and subagent panels in the transcript's margins, or pulls them in from the screen edges when narrow. */

import { useCallback, useRef, useState, type ComponentProps, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";
import type { TodoPhase } from "@/lib/types";
import { useChatAppearance } from "@/hooks/useChatAppearance";
import { useDockGeometry } from "@/hooks/useDockGeometry";
import { useDockPlacement } from "@/hooks/useDockPlacement";
import { useI18n } from "@/hooks/useI18n";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useResizablePanel } from "@/hooks/useResizablePanel";
import { useSpawnLink } from "@/hooks/useSpawnLink";
import { TodoChecklistPreview } from "./MessageView";
import { isSubagentActive, SubagentPanel } from "./SubagentPanel";

/** Width of a floating panel; the stylesheet reads it as `--dock-width`. */
const DOCK_WIDTH_PX = 288;
/** Narrowest and widest the user can make the subagent panel. */
const ACTIVITY_MIN_WIDTH_PX = 240;
const ACTIVITY_MAX_WIDTH_PX = 720;
/** Space kept between a floating panel and the chat edge, the transcript or the composer. */
const DOCK_GAP_PX = 16;
/** Strip the chat's minimap takes at the right edge. */
const MINIMAP_PX = 36;
/** A pointer that moves less than this on a drawer tab is a tap. */
const TAP_SLOP_PX = 6;
/** Share of the drawer that must be pulled out for it to stay open on release. */
const OPEN_THRESHOLD = 0.35;

type DrawerName = "todo" | "activity";

function TodoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M5.5 3.25h7M5.5 7h7M5.5 10.75h7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="m1.5 3.1 1 1 1.7-1.9M1.5 6.85l1 1 1.7-1.9M1.5 10.6l1 1 1.7-1.9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="3" cy="3" r="1.6" /><circle cx="3" cy="11" r="1.6" /><circle cx="11" cy="7" r="1.6" />
      <path d="M3 4.6v2.8M3 7h5.4" />
    </svg>
  );
}

/** A panel that slides in from one edge of the column; its tab stays visible when closed and can be tapped or pulled. */
function EdgeDrawer({ side, tabLabel, closeLabel, tab, open, onOpenChange, bottom, children }: {
  side: "left" | "right";
  tabLabel: string;
  closeLabel: string;
  tab: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Distance from the column's bottom edge to the drawer's bottom edge. */
  bottom: number;
  children: ReactNode;
}) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ startX: number; from: number; width: number; pulled: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [pulled, setPulled] = useState<number | null>(null);
  const direction = side === "left" ? 1 : -1;

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const width = drawerRef.current?.querySelector<HTMLElement>(".session-dock-drawer-body")?.offsetWidth ?? 0;
    const from = open ? width : 0;
    gesture.current = { startX: event.clientX, from, width, pulled: from, moved: false };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const current = gesture.current;
    if (!current) return;
    const travel = (event.clientX - current.startX) * direction;
    if (Math.abs(travel) > TAP_SLOP_PX) current.moved = true;
    if (!current.moved) return;
    current.pulled = Math.min(current.width, Math.max(0, current.from + travel));
    setPulled(current.pulled);
  };
  const onPointerUp = () => {
    const current = gesture.current;
    gesture.current = null;
    if (!current?.moved) return;
    dragged.current = true;
    onOpenChange(current.pulled > current.width * OPEN_THRESHOLD);
    setPulled(null);
  };
  const onPointerCancel = () => {
    gesture.current = null;
    setPulled(null);
  };
  const onTabClick = () => {
    // The click that ends a pull must not toggle the drawer back.
    if (dragged.current) { dragged.current = false; return; }
    onOpenChange(!open);
  };

  return (
    <div
      ref={drawerRef}
      className="session-dock-drawer"
      data-side={side}
      data-open={open || undefined}
      data-pulling={pulled !== null || undefined}
      style={{ "--drawer-bottom": `${bottom}px`, ...(pulled === null ? {} : { "--drawer-pull": `${pulled}px` }) } as CSSProperties}
      onKeyDown={(event) => { if (event.key === "Escape") onOpenChange(false); }}
    >
      <button
        type="button"
        className="session-dock-tab"
        aria-label={tabLabel}
        aria-expanded={open}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClick={onTabClick}
      >
        {tab}
      </button>
      <div className="session-dock-drawer-body" inert={!open}>
        <div className="session-dock-drawer-bar">
          <button type="button" className="session-dock-close" aria-label={closeLabel} onClick={() => onOpenChange(false)}>×</button>
        </div>
        <div className="session-dock-drawer-content">{children}</div>
      </div>
    </div>
  );
}

/** The floating subagent panel; its free edge drags to resize, up to the room left beside the transcript. */
function ActivitySide({ beside, style, maxWidth, children }: {
  beside: boolean;
  style: CSSProperties | undefined;
  maxWidth: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const widthRef = useRef(DOCK_WIDTH_PX);
  const getMaxWidth = useCallback(() => maxWidth, [maxWidth]);
  const resizer = useResizablePanel({
    ariaLabel: t("dock.resizeActivity"),
    cssVariable: "--dock-width",
    defaultWidth: DOCK_WIDTH_PX,
    getMaxWidth,
    // Beside the transcript the panel's left edge is fixed; at the window edge its right edge is.
    growthDirection: beside ? "right" : "left",
    maxWidth: ACTIVITY_MAX_WIDTH_PX,
    minWidth: ACTIVITY_MIN_WIDTH_PX,
    persistClamp: false,
    storageKey: "omp-dock-activity-width",
    widthRef,
  });
  return (
    <div ref={resizer.panelRef} className="session-dock-side" data-side="right" style={{ ...style, "--dock-width": `${resizer.width}px` } as CSSProperties}>
      <div className="session-dock-card">
        {children}
        <div
          {...resizer.separatorProps}
          className={`session-dock-resize${resizer.isResizing ? " is-resizing" : ""}`}
          data-edge={beside ? "right" : "left"}
        />
      </div>
    </div>
  );
}

export function SessionDock({ columnRef, todoPhases, activity }: {
  /** The element that holds the transcript; the dock overlays it and measures its margins. */
  columnRef: RefObject<HTMLElement | null>;
  todoPhases: TodoPhase[];
  activity: Omit<ComponentProps<typeof SubagentPanel>, "onRowHover">;
}) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const { width: contentWidth } = useChatAppearance();
  const placement = useDockPlacement();
  const geometry = useDockGeometry(columnRef);
  const [openDrawer, setOpenDrawer] = useState<DrawerName | null>(null);
  const [todoCollapsed, setTodoCollapsed] = useState(false);
  const { onRowHover, line } = useSpawnLink(columnRef);

  const todoTotal = todoPhases.reduce((sum, phase) => sum + phase.tasks.length, 0);
  const todoDone = todoPhases.reduce((sum, phase) => sum + phase.tasks.filter((task) => task.status === "completed").length, 0);
  const hasTodo = todoTotal > 0;
  const { subagents, backgroundJobs } = activity;
  const hasActivity = subagents.length > 0 || backgroundJobs.length > 0;
  const activityRunning = subagents.filter(isSubagentActive).length + backgroundJobs.filter((job) => job.status === "running").length;

  if (geometry === null || (!hasTodo && !hasActivity)) return null;

  const contentLeft = geometry.contentLeft ?? (geometry.width - contentWidth) / 2;
  const contentRight = geometry.contentRight ?? (geometry.width + contentWidth) / 2;
  const neededSpace = DOCK_WIDTH_PX + 2 * DOCK_GAP_PX;
  const floating = !isMobile
    && (!hasTodo || contentLeft >= neededSpace)
    && (!hasActivity || geometry.width - contentRight - MINIMAP_PX >= neededSpace);
  const beside = placement === "beside";
  // Beside the transcript, a panel's bottom edge rests just above the composer.
  const bottom = (geometry.composerTop === null ? 0 : geometry.height - geometry.composerTop) + DOCK_GAP_PX;
  const sideStyle = (side: "left" | "right"): CSSProperties | undefined => !beside ? undefined
    : side === "left" ? { left: "auto", right: geometry.width - contentLeft + DOCK_GAP_PX, bottom }
    : { right: "auto", left: contentRight + DOCK_GAP_PX, bottom };
  const dockStyle = { "--dock-width": `${DOCK_WIDTH_PX}px` } as CSSProperties;
  const drawerOpen = (name: DrawerName, present: boolean) => present && openDrawer === name;
  const setDrawer = (name: DrawerName) => (open: boolean) => setOpenDrawer(open ? name : null);

  if (floating) {
    return (
      <div className="session-dock" data-placement={placement} style={dockStyle}>
        {hasTodo && (
          <div className="session-dock-side" data-side="left" style={sideStyle("left")}>
            <div className="session-dock-todo"><TodoChecklistPreview phases={todoPhases} collapsed={todoCollapsed} onCollapsedChange={setTodoCollapsed} /></div>
          </div>
        )}
        {hasActivity && (
          <ActivitySide beside={beside} style={sideStyle("right")} maxWidth={geometry.width - contentRight - MINIMAP_PX - 2 * DOCK_GAP_PX}>
            <SubagentPanel {...activity} onRowHover={onRowHover} />
          </ActivitySide>
        )}
        {line && (
          <svg className="session-dock-link" aria-hidden="true">
            <path d={`M${line.x1} ${line.y1}C${(line.x1 + line.x2) / 2} ${line.y1} ${(line.x1 + line.x2) / 2} ${line.y2} ${line.x2} ${line.y2}`} />
            <circle cx={line.x1} cy={line.y1} r="3" />
          </svg>
        )}
      </div>
    );
  }

  return (
    <div className="session-dock">
      {openDrawer && <div className="session-dock-backdrop" onClick={() => setOpenDrawer(null)} />}
      {hasTodo && (
        <EdgeDrawer
          side="left"
          tabLabel={t("dock.openTodo")}
          closeLabel={t("dock.close")}
          tab={<><TodoIcon /><span>{todoDone}/{todoTotal}</span></>}
          open={drawerOpen("todo", hasTodo)}
          bottom={bottom}
          onOpenChange={setDrawer("todo")}
        >
          <TodoChecklistPreview phases={todoPhases} />
        </EdgeDrawer>
      )}
      {hasActivity && (
        <EdgeDrawer
          side="right"
          tabLabel={t("dock.openActivity")}
          closeLabel={t("dock.close")}
          tab={<><ActivityIcon /><span>{activityRunning}</span></>}
          open={drawerOpen("activity", hasActivity)}
          bottom={bottom}
          onOpenChange={setDrawer("activity")}
        >
          <SubagentPanel {...activity} />
        </EdgeDrawer>
      )}
    </div>
  );
}
