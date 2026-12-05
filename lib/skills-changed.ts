/** Tells mounted skill lists in this browser tab that the skill discovery settings changed, so they load the list again. */

const SKILLS_CHANGED_EVENT = "frond:skills-changed";

export function announceSkillsChanged(): void {
  window.dispatchEvent(new Event(SKILLS_CHANGED_EVENT));
}

/** Calls `listener` on each announcement; returns the function that stops listening. */
export function onSkillsChanged(listener: () => void): () => void {
  window.addEventListener(SKILLS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(SKILLS_CHANGED_EVENT, listener);
}
