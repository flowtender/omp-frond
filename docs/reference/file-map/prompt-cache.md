# Prompt cache

Files that the reference doc [prompt-cache.md](../prompt-cache.md) names. Back to the [file map](../file-map.md).

```
components/PromptCacheIndicator.tsx        The cache marker (composer + sidebar rows), per the Appearance settings.
components/UiSettings.tsx                  Renders browser settings for appearance, animations, input, tool display, notifications, and language.
hooks/usePromptCacheIndicator.ts           Prompt-cache marker settings (localStorage).
lib/agent-client.ts                        Typed fetch helper for /api/agent commands.
lib/model-preset-client.ts                 Activates a model preset via the activate API, asking the user before switching an open chat whose warm prompt cache would be lost.
lib/model-preset-http.ts                   Request helpers shared by the model-presets routes.
lib/prompt-cache-shared.ts                 Client-safe view of omp's prompt-cache status (the terminal's `cache` marker).
lib/prompt-cache.ts                        Prompt-cache status for the browser's `cache` marker, from a live session's own warmer or, for a session nobody has open, from its transcript.
worker/api/agent/[id]/route.ts             POST/GET State | POST any command.
worker/api/sessions/prompt-cache/route.ts  GET Prompt-cache status of every listed session, read off its transcript.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
app/api/workers/[id]/restart/route.ts  POST Restarts a launcher-managed worker by ID, first refusing with a 409 when it has running sessions or a warm prompt cache unless forced.
components/ModelRolesConfig.tsx        Settings › Model roles: current roles + presets list (draft, Apply; Activate per row).
hooks/createLocalSettingsStore.ts      Shared localStorage store behind those per-browser settings.
hooks/useChatScrollMode.ts             Stores the chat scroll mode preference, either "follow" or "anchor", persisted in localStorage and shared with React components.
hooks/useEnterSendMode.ts              A React hook and shared store that persist the Enter-to-send preference, letting chat inputs choose between plain Enter or Ctrl+Enter.
hooks/useFilesPlacement.ts             React hook and store that persist the desktop sidebar's file browser placement, below sessions or in a tab, across browser tabs.
hooks/useHeaderControls.ts             Creates persisted, cross-component visibility toggles for the header's theme and language switches, read via React hooks.
hooks/useModelPresets.ts               A React hook that loads the model presets for a chat and activates one into its project, reporting the result through a notice callback.
hooks/usePythonFormat.ts               A React hook module that stores the user's Python formatting preference in local storage, syncs it across browser tabs, and reports which formatters the server has installed.
hooks/useSessionEventNotices.ts        Which session-event lines the chat draws (localStorage).
hooks/useShowCostWithUsage.ts          A React hook and persisted setter that let users keep cash cost visible alongside subscription usage.
hooks/useToolDisplayPreference.ts      React hook and setter that persist per-tool display toggles to localStorage and sync them across components and tabs.
lib/i18n/format.ts                     Formats interpolated i18n messages and locale-aware relative and short timestamps for the app's UI strings.
lib/push-client.ts                     Client-side Web Push subscription.
lib/session-event-notice-settings.ts   Client-safe kinds, defaults and parsing of those switches.
worker/api/model-presets/route.ts      GET/POST/PUT/DELETE Omp's modelPresets (saved in the global config).
```
