# omp-frond

omp-frond hosts coding-agent sessions for user-selected projects while keeping the web server's runtime concerns separate from project work.

## Language

**Host Runtime Environment**:
The environment owned by the omp-frond web server and its framework runtime.
_Avoid_: Project environment, shell environment

**Project Command Environment**:
The environment presented to a command that omp-frond runs on behalf of a user-selected project.
_Avoid_: Host environment, inherited environment

**Built-in Project Shell**:
A shell entry point owned and operated by omp-frond for commands associated with a project.
_Avoid_: Extension shell, arbitrary child process

**Worker**:
The Bun process that owns an agent home, hosts agent sessions, and answers the web server's relayed `/api` requests.
_Avoid_: Backend, agent server

**Agent Home**:
The directory holding omp's sessions, credentials and configuration, and omp-frond's own state files. One worker owns it at a time.
_Avoid_: Config directory, data directory

**Session Wrapper**:
The worker's live object for one session id, wrapping omp's `AgentSession`. A session with no wrapper is read from its transcript file.
_Avoid_: Agent, runtime

**Fork**:
A new transcript file copied from a session's branch, linked to its source by `parentSession`.
_Avoid_: Branch, clone

**In-session Branch**:
A second leaf in one transcript file, reached by navigating the entry tree.
_Avoid_: Fork

**Model Role**:
A named scope of work (`default`, `smol`, `plan`, …) that omp assigns a model to.
_Avoid_: Model slot, model profile

**Model Preset**:
A saved set of model role assignments that can be activated together.
_Avoid_: Model profile

**Trusted Project**:
A project root whose executable resources (extensions, custom tools, hooks, MCP servers) the user has allowed omp-frond to load.
_Avoid_: Allowed folder, safe project
