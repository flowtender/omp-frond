"use client";

/** Lists the skills a new conversation would load in a folder as a collapsible checklist, and stores the ones switched off for it. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { setNextChatDisabledSkills, useNextChatDisabledSkills } from "@/hooks/useNextChatSkills";
import type { SkillsResponse } from "@/lib/api-types";
import { onSkillsChanged } from "@/lib/skills-changed";

interface ListedSkill {
  name: string;
  description: string;
}

export function NewChatSkills({ cwd }: { cwd: string }) {
  const { t } = useI18n();
  const disabled = useNextChatDisabledSkills();
  const [skills, setSkills] = useState<ListedSkill[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback((signal: AbortSignal) => {
    fetch(`/api/skills?cwd=${encodeURIComponent(cwd)}`, { signal })
      .then((res) => res.ok ? res.json() as Promise<Partial<SkillsResponse>> : Promise.reject(new Error(String(res.status))))
      .then((data) => {
        // Skills a config layer already hides are not offered: they would read as on.
        const hidden = new Set(data.disabledSkills ?? []);
        setSkills((data.skills ?? [])
          .filter((skill) => !hidden.has(skill.name))
          .map(({ name, description }) => ({ name, description }))
          .sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => {});
  }, [cwd]);

  useEffect(() => {
    const controller = new AbortController();
    setSkills([]);
    load(controller.signal);
    // Changing which skill sources load (Settings › Skills) changes this list while the page stays open.
    const stopListening = onSkillsChanged(() => load(controller.signal));
    return () => {
      stopListening();
      controller.abort();
    };
  }, [load]);

  const off = useMemo(() => new Set(disabled), [disabled]);
  if (skills.length === 0) return null;
  const offCount = skills.filter((skill) => off.has(skill.name)).length;

  const toggle = (name: string) => {
    setNextChatDisabledSkills(off.has(name) ? disabled.filter((entry) => entry !== name) : [...disabled, name]);
  };

  return (
    <div className="new-chat-skills">
      <button
        type="button"
        className="new-chat-skills-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={open ? "new-chat-skills-chevron is-open" : "new-chat-skills-chevron"}>
          <path d="M9 6l6 6-6 6" />
        </svg>
        <span className="new-chat-skills-title">{t("chat.newChatSkills")}</span>
        <span className={offCount > 0 ? "new-chat-skills-summary is-off" : "new-chat-skills-summary"}>
          {offCount > 0
            ? t("chat.newChatSkillsSomeOff", { off: offCount, count: skills.length })
            : t("chat.newChatSkillsAllOn", { count: skills.length })}
        </span>
      </button>
      {open && (
        <div className="new-chat-skills-panel">
          <p className="new-chat-skills-hint">{t("chat.newChatSkillsHint")}</p>
          <ul className="new-chat-skills-list">
            {skills.map((skill) => (
              <li key={skill.name}>
                <label className="new-chat-skills-row" title={skill.description}>
                  <input type="checkbox" checked={!off.has(skill.name)} onChange={() => toggle(skill.name)} />
                  <span className="new-chat-skills-name">{skill.name}</span>
                  <span className="new-chat-skills-description">{skill.description}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
