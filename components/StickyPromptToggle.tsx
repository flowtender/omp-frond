/** Renders the button on a floating prompt that pushes it to the side, and the pull-tab that brings it back. The stylesheet shows it in the mobile layout only. */

import { useI18n } from "@/hooks/useI18n";
import { setStickyPromptCollapsed } from "@/hooks/useStickyPrompt";
import { ChevronIcon } from "./SidebarIcons";

export function StickyPromptToggle({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  const label = t(collapsed ? "chat.stickyPromptExpand" : "chat.stickyPromptCollapse");
  return (
    <button type="button" className="transcript-sticky-toggle" aria-label={label} title={label} onClick={() => setStickyPromptCollapsed(!collapsed)}>
      <ChevronIcon size={16} />
    </button>
  );
}
