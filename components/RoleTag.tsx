/** Renders a model role's tag in the colour omp's theme gives the role. */

/** omp's theme tokens for `MODEL_ROLES[role].color`, mapped to the web UI's palette. */
const ROLE_COLOR_VAR: Record<string, string> = {
  success: "var(--success)",
  warning: "var(--warning)",
  accent: "var(--accent)",
  error: "var(--danger)",
  muted: "var(--text-muted)",
  dim: "var(--text-dim)",
};

export function roleColorVar(token: string | undefined): string {
  return (token && ROLE_COLOR_VAR[token]) || "var(--text-muted)";
}

/**
 * `shortenable` splits the tag after its first character, so a style rule can hide the rest
 * (`.role-tag-rest`) and leave the tag as its initial; `title` then names the role in full.
 */
export function RoleTag({ tag, color, title, shortenable = false }: { tag: string; color?: string; title?: string; shortenable?: boolean }) {
  const ink = roleColorVar(color);
  const initial = shortenable ? Array.from(tag)[0] ?? "" : tag;
  return (
    <span
      title={title}
      style={{
        flexShrink: 0,
        padding: "1px 6px",
        borderRadius: 4,
        border: `1px solid color-mix(in srgb, ${ink} 50%, var(--border))`,
        background: `color-mix(in srgb, ${ink} 10%, transparent)`,
        color: ink,
        fontFamily: "var(--font-mono)",
        fontSize: 9.5,
        fontWeight: 700,
        letterSpacing: "0.06em",
        lineHeight: 1.4,
      }}
    >
      {initial}
      {shortenable && <span className="role-tag-rest">{tag.slice(initial.length)}</span>}
    </span>
  );
}
