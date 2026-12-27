# Upgrade the paired Pi Durable implementation to 1.12

## Why
Pakka uses an audited, version-pinned build of Pi Durable. The 1.12 line adds run-end observation, a result for abort and updated model/provider handling. Switching the published package alone loses the policy and storage contracts on which the Runtime relies.

## What Changes
- Rebase the downstream source patch on the fixed 1.12.0 tag and distribute the matching Pi cohort. Keep reproducible inputs and installed consumer coverage.
- Preserve per-attempt policy, native receipts and recovery. Include policy refusal in native run-end observation.
- Preserve the approved file dialect for admitted work, bound the optional metadata of nested writes and retire the native model runtime before reporting shutdown complete.
- Check old and new storage readers and real writer recovery on isolated copies; validate the exact public packages and model routes.

## Impact
Pakka Agent, WebUI model host, public dependency cohort, patch builder and release consumers. No existing host is upgraded by building or testing this candidate.
