# Native messaging backend operations

Run the matching API and worker release together after the additive database
migrations succeed. `APP_MODE=api` serves the HTTP API without starting the
background workers. `APP_MODE=worker` starts workers without a public HTTP
listener; `APP_MODE=all` serves both in one process. The supported VPS Compose
stack already separates these roles. See [VPS deployment](DEPLOY_VPS.md).

## Startup and shutdown

Native reply scans use the `native-ai-replies` BullMQ queue. The native worker
registers its scanner every ten seconds. Visual-flow due scans retain their
`flow-dispatch` queue and thirty-second interval. Failed startup registration
retries after thirty seconds; the flow worker also retries a failed initial
database check. Concurrent startup calls share the same attempt. Shutdown
cancels pending startup retries and prevents a delayed registration from
attaching a new worker after stop.

These startup retries register consumers; they do not reset or resend uncertain
message deliveries. Keep the existing durable job and flow history when
restarting or rolling back a worker.

## Platform diagnostics

Super Admin queue diagnostics include `native-ai-replies` and
`comment-automation` in
`GET /api/v1/admin/queues`, using the existing waiting, active, delayed, failed
and completed counts. Authorized platform readers can inspect failed scanner
jobs. Existing platform mutation permissions still govern retries and cleanup.
Business, Agent and Partner accounts cannot access these platform diagnostics.

These are **BullMQ scanner job counts**, not durable message-outbox totals or
proof of provider delivery. An API readiness response alone does not prove that
the separate worker process is running. Check the matching worker process and
its scan activity as well. Inspect an uncertain delivery in the provider's own
conversation before attempting a manual resend.

## Provider acceptance

Presence of a stored key is separate from a working provider connection.
Acceptance requires an available AI provider where applicable, the correct
connected social account, required provider permissions and signed webhook
events. Native assignments remain explicit. A local fixture or an isolated
database test does not establish Meta delivery, production configuration or
deployment. Keep credential checks limited to presence/health information;
never print saved tokens or encryption keys into release evidence.

## Local verification boundary

The guarded local checks registered real consumers and recurring schedulers for
all three queues against isolated Redis. Queues stayed paused during that check;
no dispatch occurred, and their original pause/scheduler state was restored.
The Website HTTP runner supports a direct durable-processor mode and an optional
real recurring-scanner mode. Both passed locally. The latter started only the
native worker, dispatched both Website jobs through BullMQ, then stopped its
worker and restored queue state. Evidence files and remaining live acceptance
requirements are linked in [backend verification](NATIVE_BACKEND_VERIFICATION.md).
