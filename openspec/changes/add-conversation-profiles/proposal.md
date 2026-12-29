# Versioned Agent Presets and Conversation Profiles

## Why

Conversation configuration needs to compose model, workspace, instructions and available Agent capabilities for one Conversation. Reusable templates need to evolve independently of the startup configuration that identifies a persisted Session.

## What Changes

- Publish a versioned node catalog of Agent Presets with original-request lookup and a portable JSON schema.
- Allow authorized Workspace Conversations to save an append configuration or an independent Fork. Report effective configuration and incompatibilities.
- Reuse the original Session, Conversation and configuration receipt boundaries.

## Impact

- Affected specs: `conversation-profile`.
- Affected code: Pakka Runtime catalog, Pocket Workspace, WebUI services and public protocol/client packages. Pakka GUI consumes these published capabilities.
