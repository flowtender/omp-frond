# Keep conversation ownership with shared workers

## Status

Accepted, 2026-11-30.

## Context

The omp SDK runs multiple sessions in one process and shares settings, credentials, and the model registry across those sessions. A dedicated process for each conversation would require a different agent-home ownership model.

## Decision

omp-frond assigns each conversation to one worker and lets that worker host multiple conversations. The browser follows the conversation’s owning worker when it opens a saved session. The web server reaches the worker over authenticated TCP on loopback or a private container network, without publishing the worker port or supporting cross-host deployment. [ADR 0001](0001-isolate-project-command-environments.md) records the environment and control-token boundary.

## Consequences

Conversations on the same worker share its process lifetime. Restarting that worker interrupts its live sessions. If conversations later need process isolation, omp-frond will revisit worker allocation and agent-home ownership together.
