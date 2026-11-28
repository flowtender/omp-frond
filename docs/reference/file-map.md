# File map

What the main files are for. It lists the files whose purpose is not clear from their names; other files are found by name. `bun run docs:check` reports an entry whose file no longer exists.

Most routes are served by the SDK worker and relayed by the web server; a few are answered by the web server itself (see [architecture](../../architecture.md)).

## API routes (`worker/api/`)

```
worker/api/sessions/route.ts                               GET  list all sessions
worker/api/sessions/[id]/route.ts                          GET/PATCH/DELETE session
worker/api/sessions/[id]/context/route.ts                  GET ?leafId= — context for a specific leaf
worker/api/sessions/[id]/export/route.ts                   GET exported HTML for a session
worker/api/sessions/prompt-cache/route.ts                  GET prompt-cache status of every listed session, read off its transcript
worker/api/agent/new/route.ts                              POST { cwd, message, toolNames?, provider?, modelId? }
worker/api/agent/[id]/route.ts                             GET state | POST any command
worker/api/agent/[id]/events/route.ts                      GET SSE stream
worker/api/agent/[id]/form-media/[token]/[index]/route.ts  GET a picture of an open ask form
worker/api/agent/running/route.ts                          GET currently-running session ids + live prompt-cache statuses
worker/api/auth/all-providers/route.ts                     GET API-key provider list
worker/api/auth/api-key/[provider]/route.ts                GET/POST/DELETE provider API key status/storage
worker/api/auth/login/[provider]/route.ts                  GET OAuth/device-code SSE | POST manual code
worker/api/auth/logout/[provider]/route.ts                 POST OAuth logout
worker/api/auth/providers/route.ts                         GET OAuth + API-key provider lists for the Models panel
worker/api/cwd/validate/route.ts                           POST validate/select a cwd
worker/api/default-cwd/route.ts                            POST create ~/omp-cwd-YYYYMMDD
worker/api/files/[...path]/route.ts                        GET file contents for viewer | POST uploads
worker/api/home/route.ts                                   GET user home directory
worker/api/model-roles/route.ts                            GET/PUT omp's modelRoles record (candidates follow enabledModels)
worker/api/model-presets/route.ts                          GET/POST/PUT/DELETE omp's modelPresets (saved in the global config)
worker/api/model-presets/activate/route.ts                 POST write a preset into the role setup + switch the open chat
worker/api/models/route.ts                                 GET { models, modelList, defaultModel, roles }
worker/api/models/enabled/route.ts                         GET/PUT enabledModels switches (minimal pattern edits) + new-model tags
worker/api/models-config/route.ts                          GET/PUT — read/write ~/.omp/agent/models.yml
worker/api/models-config/catalog/route.ts                  GET models.dev pricing presets
worker/api/models-config/discover/route.ts                 POST fetch a configured provider's upstream model list
worker/api/models-config/test/route.ts                     POST test a configured model/provider
worker/api/plugins/route.ts                                GET/POST omp plugin management
worker/api/skills/route.ts                                 GET/PATCH loaded skills and disable-model-invocation
worker/api/skills/install/route.ts                         POST install skills through npx skills add
worker/api/settings/route.ts                               GET/PATCH omp settings (?cwd= or ?project=) | DELETE a project's own value
worker/api/settings/project-overrides/route.ts             GET which settings each project's own config sets on a tab
worker/api/worktrees/route.ts                              GET/POST/DELETE git worktrees
worker/api/push/config/route.ts                            GET VAPID public key
worker/api/push/subscribe/route.ts                         POST register a web-push subscription
worker/api/terminal/route.ts                               POST create a shell terminal session
worker/api/terminal/[id]/route.ts                          GET session info | POST input/resize | DELETE kill
worker/api/terminal/[id]/events/route.ts                   GET SSE stream
```

## Web server routes (`app/api/`)

```
app/api/[...workerPath]/route.ts      relays every other /api request to the worker
app/api/web-access/route.ts           GET/PUT the password lock (settings -> Access)
app/api/web-access/recovery/route.ts  POST recovery code request/redeem (unauthenticated)
app/api/web-access/login/route.ts     browser login
app/api/web-access/logout/route.ts    browser logout
app/api/workers/route.ts              GET the workers new conversations can start on
app/api/workers/[id]/restart/route.ts restart a launcher-managed worker
```

## `lib/`

```
lib/agent-client.ts                   typed fetch helper for /api/agent commands
lib/draft-store.ts                    local draft persistence helpers
lib/session-draft-shared.ts           client-safe rules of a saved session's shared composer draft
lib/session-draft-sync.ts             keeps the composer draft in step with other devices (client)
lib/session-draft-store.ts            server store of each saved session's shared draft
lib/file-access.ts                    allowed file roots for /api/files and worktrees
lib/file-paths.ts                     client/server path encoding helpers
lib/form-dialog.ts                    ask form: SDK parse -> browser shape, browser state -> form data, picture loading
lib/form-dialog-types.ts              client-safe wire types of the ask form
lib/form-media.ts                     ask form pictures: <img src> loader (10 MB cap, 10 s fetch timeout) + standalone <svg>
lib/extension-node-view.ts            pi-tui node views of extension widgets and `ctx.ui.custom`: offline `renderBlock` at 92 columns, repaint on signal change, raw browser keys routed to the focused node (terminal backend order: ancestor `onKey`, then the widget); the clock never ticks, so spinners stay on one frame, and there is no mouse
lib/file-upload-client.ts             browser upload to /api/files, shared by explorer and chat drops
lib/markdown.ts                       shared markdown helpers
lib/enabled-models.ts                 pure minimal-edit editor for enabledModels patterns
lib/enabled-models-runtime.ts         omp SDK adapter for it: per-pattern resolution, config.yml read/write
lib/model-roles.ts                    omp's model roles, read/written for the browser; the role candidate pool
lib/model-presets.ts                  omp's model presets: list, create, edit, delete, activate into a scope
lib/model-preset-http.ts              request helpers shared by the model-presets routes
lib/model-display-name.ts             short model name for the composer, copying the TUI status line's rule
lib/model-family.ts                   a model's vendor read off its id, for the second icon on the model chip
lib/model-scope.ts                    enabledModels resolution shared by UI and startup
lib/npx.ts                            npx runner used by skill install
lib/omp-runtime.ts                    shared Settings + AuthStorage + ModelRegistry
lib/omp-types.ts                      structural view of omp's AgentSession
lib/project-trust.ts                  gates a project's executable resources
lib/project-settings-file.ts          writes a project's .omp/config.yml (omp writes only model roles there)
lib/seen-models.ts                    models already shown, for the "new" tags (omp-frond-seen-models.json)
lib/prompt-cache.ts                   prompt-cache status: a live session's warmer, or inferred from a transcript
lib/prompt-cache-shared.ts            client-safe prompt-cache report, view-at-time and indicator settings
lib/cache-miss-markers.ts             omp's cache-miss marker per assistant entry (history routes + live message_end)
lib/transcript-notices.ts             client-safe shape of that marker on a chat message, its formatting and fold summary
lib/entry-notices.ts                  notices for model usage and model/thinking/service-tier changes, per message
lib/session-event-notice-settings.ts  client-safe kinds, defaults and parsing of those switches
lib/push-client.ts                    browser push subscription helpers
lib/web-push.ts                       VAPID keys + web-push notification sending
lib/rpc-manager.ts                    AgentSessionWrapper + registry + startRpcSession
lib/session-reader.ts                 session listing + path cache + buildSessionContext adapter
lib/session-system-prompt.ts          SYSTEM.md / APPEND_SYSTEM.md resolution per session cwd
lib/session-title.ts                  thin wrapper over omp's own title generator
lib/terminal-client.ts                browser side of /api/terminal (create, input, SSE)
lib/terminal-manager.ts               server-side PTY sessions with connection leases
lib/tool-presets.ts                   PRESET_NONE/DEFAULT/FULL + getPresetFromTools()
lib/types.ts                          shared TypeScript types
lib/normalize.ts                      normalizeToolCalls() — field name mismatch between file format and our types
lib/worktree.ts                       project/worktree resolution and git worktree operations
```

## `components/`

```
components/AccessConfig.tsx           password lock panel inside the settings modal
components/FormDialog.tsx             the ask tool's HTML form, drawn natively (ui.formDialog)
components/SettingsScopePicker.tsx    "Edit for": global or one project, on project-scoped settings tabs
components/PromptCacheIndicator.tsx   the cache marker (composer + sidebar rows), per the Appearance settings
components/AppShell.tsx               layout + URL state + tab management
components/SessionSidebar.tsx         session tree + FileExplorer
components/ChatWindow.tsx             chat composition + completion sound wrapper
components/ChatInput.tsx              input bar + model/role/thinking/tools/compact controls
components/MessageView.tsx            renders one message (user/assistant/toolCall/toolResult)
components/BranchNavigator.tsx        in-session branch switcher
components/MarkdownBody.tsx           markdown renderer
components/ModelsConfig.tsx           modal for providers/auth (opened from sidebar bottom)
components/ModelRolesConfig.tsx       Settings › Model roles: current roles + presets list (draft, Apply; Activate per row)
components/ModelRoleRows.tsx          per-role model picker + thinking strip, shared by roles and preset drafts
components/PromptCacheLossDialog.tsx  asks before a model/thinking/reload change discards a warm prompt cache
components/EnabledModelsSection.tsx   per-model enabledModels switches + controller hook + new-model badge
components/PluginsConfig.tsx          modal for installed omp plugins
components/SkillsConfig.tsx           modal for loaded/search/installable skills
components/FileExplorer.tsx           file tree inside sidebar
components/FileIcons.tsx              file icon helpers
components/FileViewer.tsx             file content in a tab
components/TerminalPanel.tsx          terminal tab in the right-hand file panel
components/TabBar.tsx                 tab bar (Chat + open file tabs)
```

## `hooks/`

```
hooks/useAgentSession.ts           messages + streaming + SSE + fork/navigate/reconciliation logic
hooks/useAudio.ts                  completion sound + browser AudioContext unlock
hooks/useSessionReload.ts          settings panels' session reload, asking first while the chat's cache is warm
hooks/usePromptCacheIndicator.ts   prompt-cache marker settings (localStorage)
hooks/useSessionEventNotices.ts    which session-event lines the chat draws (localStorage)
hooks/createLocalSettingsStore.ts  shared localStorage store behind those per-browser settings
hooks/useDragDrop.ts               shared drag/drop state
hooks/useIsMobile.ts               responsive breakpoint hook
hooks/useTheme.ts                  theme state
hooks/useTerminalTheme.ts          terminal's own dark/light choice (localStorage)
```
