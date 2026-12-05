# Prompt cache

Frond displays omp's estimate of whether the next request can reuse the provider's prompt cache. The browser's marker settings change only the display; the worker checks for cache loss separately.

## Marker and settings

`PromptCacheIndicator` in `components/PromptCacheIndicator.tsx` renders beside the context meter in `ChatInput`. The composer shows warm or cold status and includes the cold reason in the tooltip and accessible label. `SessionTree` passes `warmOnly`, so sidebar rows hide cold markers.

The sidebar's [Active view](sidebar.md#tree-and-archive) reuses the same lifetime rules to decide which chats are warm, regardless of the marker setting.

`lib/prompt-cache-shared.ts` defines `PromptCacheReport` as `{ live, info }`. `PromptCacheInfo` is omp's `PromptCacheStatus` without `cachedTokens` and `nextTokens`. `live` identifies the report's source; `info.inferred` identifies an estimate. A live session can report an inferred entry after it resumes from disk. `promptCacheViewAt()` compares `touchedAt + ttlMs` with the browser clock and marks a warm entry cold at expiry, even without a server event. A report with a refresh in flight stays warm until the worker reports the outcome.

Settings › UI › Appearance exposes the following controls in `components/UiSettings.tsx`. `hooks/usePromptCacheIndicator.ts` stores them in browser `localStorage` under `omp-prompt-cache-indicator`.

| Setting | Behavior |
| --- | --- |
| Cache marker | **No indicator** (`off`) hides both markers. **Live sessions only** (`live`) accepts worker session reports, including estimates from a resumed live session. **Infer from last time** (`inferred`, default) also accepts saved-transcript reports. |
| Cache marker colour | **Match terminal** (`terminal`, default) uses dim text for warm and warning for cold. **Gradient by time left** (`gradient`) fades from success toward warning as the lifetime runs out and uses danger for cold. |
| Mark inferred cache times | `distinguishInferred` dims inferred markers and adds `?`. It defaults to off; the tooltip and accessible label identify estimates either way. |
| Inferred cache timeout (minutes) | `inferredTimeoutMinutes` supplies a local lifetime for a warm, inferred report without `ttlMs`, including one from a live session. Blank or zero leaves omp's estimate unchanged. It cannot create a report or replace a known lifetime. |

## Live reports

- `AgentSessionWrapper.send()` in `lib/rpc-manager.ts` returns `get_state.promptCache` through `livePromptCacheReport()`, which reads the SDK's `getPromptCacheStatus()`. `GET /api/sessions/[id]` also uses that report for a live wrapper.
- `getLivePromptCaches()` collects reports from alive wrappers, even idle ones. The `prompt-cache` topic of the [activity stream](sidebar.md#activity-stream) carries them as `livePromptCaches`, and `GET /api/agent/running` still returns them for the worker restart route. `SessionSidebar` overlays those reports on its saved-transcript reports by session id.
- `useAgentSession` re-reads `get_state` through `refreshContextUsage()` when the event stream delivers `cache_warming_end`. For an idle live report it schedules the earliest future check: 5 seconds after a scheduled refresh, 5 seconds from now if a refresh is already in flight, or the reported expiry. A new report recalculates the timer.
- `AgentSessionWrapper` in `lib/rpc-manager.ts` records `requestSentAt` at each `turn_start` and clears it at the assistant `message_end` or `agent_end`. While it is set, `livePromptCacheReport()` passes the report through `holdPromptCacheForRequest()` in `lib/prompt-cache-shared.ts`: omp publishes the entry a request writes only when its reply arrives, so without the hold an entry that lapsed during a long first reply would read as expired, although the request read it before it lapsed. The hold moves `touchedAt` to the send time; a request sent after the lapse, or a cache cold for another reason, is left alone.

## Saved-transcript inference

- `GET /api/sessions/[id]` uses `savedSessionPromptCacheReport()` when no live wrapper owns the chat. After the full session list loads or changes, `SessionSidebar` also requests `GET /api/sessions/prompt-cache` in `inferred` mode. The bulk route (`worker/api/sessions/prompt-cache/route.ts`) returns `{ reports }` keyed by session id, skips transient rows and starts no agent sessions. A session with no report is absent from the map.
- `savedPromptCacheReports()` in `lib/prompt-cache.ts` reads up to four sessions at a time. `readSavedPromptCacheState()` opens each file with `SessionManager.open()` and `suppressBreadcrumb: true` so a sidebar read leaves the terminal's continue breadcrumb alone. `globalThis.__ompPromptCacheStates` caches the branch observation and working directory by session path and a `size:mtimeMs` fingerprint; the bulk read resolves current retention settings per working directory.
- `observeBranchPromptCache()` scans the active branch, not the newest reply anywhere in the file. It keeps the latest non-error assistant reply with cache reads or writes, drops the observation at a `reset_boundary`, and records later compaction. A completed refresh that hit or wrote cache extends the entry from the refresh's send time; one that did neither records a miss. A refresh with no recorded outcome leaves the observation alone. The branch's latest parseable default-role `model_change` supplies the resume model.
- `inferPromptCacheEntry()` looks up the model used for the request (the requested model when a server fallback retagged the reply). It prefers the retention tier reported in usage, then the currently requested tier, then the model's default tier. It checks for a changed resume model, retention tier or compaction, in that order. The SDK's `promptCacheStatus()` turns those observations into warm or cold status; expiry takes precedence over a recorded change or refresh miss. Without a usable observation, model, tier or lifetime, Frond omits the report, except that the SDK can report persistent caches without a lifetime.
- On SDK upgrades, compare these functions with `scanBranchPromptCache()` and `#inferredPromptCacheEntry()` in the SDK's `src/session/agent-session.ts`. The pinned 19.2.1 SDK compares the recorded system-prompt digest with the current prompt and uses the actual resumed model. The disk-only Frond path cannot check the current system prompt, thinking level or tool set. `lib/prompt-cache.test.mjs` covers active-branch selection, refresh hits and misses, model changes, compaction, absent entries and display expiry.

## Confirming cache loss

`AgentSessionWrapper.confirmPromptCacheLoss()` checks `set_model`, `set_role_model`, `set_thinking_level`, `reload`, `reload_mcp`, `restart_mcp_server` and `refresh_system_prompt` in `lib/rpc-manager.ts`; the `execute_slash_command` case checks a typed `/reload-plugins` and a reconnecting `/mcp` subcommand the same way (`kind: "reload"`), but not while a response runs. `promptCacheChangeFor()` compares provider and model id for model commands and the configured level for `set_thinking_level`; selecting the same model id on the same provider or the same level does not ask. The reload commands first refuse busy sessions, then check the cache because reloading resources or reconnecting MCP can change the next request's prompt or tools. `refresh_system_prompt` does the same with change kind `prompt` and then calls `refreshBaseSystemPrompt()`, which re-runs prompt discovery; the SDK also does this on its own when it rebuilds the prompt for a tool-list change, a model switch or `reload()`, so a chat can read an edit without being asked.

`assertPromptCacheLossConfirmed()` in `lib/prompt-cache.ts` checks the SDK's current status on the worker clock, including the SDK's own inference for a session just reopened from disk. If the cache is warm and the command lacks `confirmCacheLoss: true`, it throws before applying the change. `worker/api/agent/[id]/route.ts` and `lib/model-preset-http.ts` turn `PromptCacheLossError` into HTTP 409 with `{ error, code: "prompt_cache_warm", accepted: false, cacheLoss: { change, expiresAt? } }`.

`sendConfirmingCacheLoss()` in `lib/agent-client.ts` sends the command unconfirmed, then retries with confirmation only if the user proceeds in `PromptCacheLossDialog`. The dialog explains the change and, when the worker supplied an expiry, gives the approximate minutes left. Cancel keeps the chat's model or thinking level; it does not undo a default already saved with ★. For Settings reloads (Skills and Plugins), `useSessionReload()` returns `false` on cancel, so `SettingsConfig` leaves the reload notice up. Settings › Prompts and Settings › MCP use the same hook through [`ApplyToChatOffer`](../../components/ApplyToChatOffer.tsx), sending `refresh_system_prompt` and `reload_mcp`; cancelling leaves the offer up and the chat unchanged. The chat's MCP panel sends its own [MCP reconnects](mcp.md#connecting-and-reconnecting) and likewise changes nothing when cancelled. The composer's `/reload`, typed or chosen from the palette, sends the guarded `reload` command through `sendAskingCacheLoss()` in `useAgentSession`, and declining reloads nothing. A typed `/reload-plugins` and a reconnecting `/mcp` subcommand go through the same function with `execute_slash_command`. Other commands dispatched through `execute_slash_command` and extension-driven changes such as `ctx.reload()` do not use this cache-loss check.

### Model preset activation

Settings › Model roles › Activate uses `activateModelPresetAskingCacheLoss()` in `lib/model-preset-client.ts` to post to `POST /api/model-presets/activate`. The worker route defaults `liveSwitch` to `ask`: when the preset would change the live chat's model or thinking level and discard its warm cache, the route returns 409 before writing settings. The dialog offers three choices:

| Choice | Effect |
| --- | --- |
| **Switch this chat** | `liveSwitch: "switch"` saves the preset's role setup and any preset default thinking level, then sends `apply_model_roles` to switch the live chat to the resolved default role. That command does not ask again. |
| **Only for new chats** | `liveSwitch: "skip"` saves the same settings without switching the live chat. |
| **Cancel** | The browser sends no second request and the route writes nothing. |

When no live wrapper exists, the route saves the settings without starting a chat. See [model roles](models-and-auth.md#model-roles-are-the-model-selector) for role resolution.

The composer widget's Apply switches the open chat in one `set_chat_model_roles` command through `sendConfirmingCacheLoss()`, so a change to several roles asks at most once, and only when the active role's resulting model or reasoning level differs from the chat's current one. Cancel leaves the chat's roles and entry unchanged and keeps the widget's pending changes.
