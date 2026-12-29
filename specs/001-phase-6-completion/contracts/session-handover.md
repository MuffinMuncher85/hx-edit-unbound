# Contract: Live Worker Hardware Handover

The live worker owns the USB session and the persistent library/Floor runtime. The Floor tool needs exclusive access
to the same USB device. The worker therefore exposes a transient hardware-lease state while the tool runs.

## Worker lifetimes

1. **Persistent runtime**: library repository, NAM converter/worker client, Floor service, settings and the message
   queue. It remains available while hardware is leased.
2. **Hardware session**: USB transfer bridge, editor channels, live preset state, slot synchronization and session
   messages. It is closed before a Floor tool runs and recreated after the tool ends.

The persistent runtime must not call a closed editor. Page operations that require the hardware session are rejected
with a clear busy/session notice. `poll` and Floor operations remain available. The page's normal typing, editing,
preset and library operations resume after a fresh session is created.

## Lease states

| State          | Meaning                                                          | Allowed next states        |
| -------------- | ---------------------------------------------------------------- | -------------------------- |
| `held`         | Live hardware session owns the link and is ready.                | `releasing`                |
| `releasing`    | Session has stopped normal work and is closing its link.         | `released`, `failed`       |
| `released`     | Link is closed; a Floor tool may start.                          | `tool-running`, `resuming` |
| `tool-running` | One pinned tool child owns Floor access.                         | `resuming`, `failed`       |
| `resuming`     | A new hardware session is being created and synced.              | `held`, `failed`           |
| `failed`       | Lease or session recreation failed; the error is player-visible. | Retry from idle            |

Only one Floor tool may hold the lease. Starting a Level scan, optimizer job, tools download or session mutation while
the lease is not `held` is rejected. Starting a transfer while one of those jobs is active is rejected before release.

## Release preconditions

- The session has no unsaved preset changes, or the page has obtained an explicit save/discard/cancel decision.
- No Level, optimization, A/B render, training-tools or other hardware job is running.
- The Floor tool path, Python runtime, tool contract, store and record paths validate.
- The page has been told that normal live editing will be unavailable while the lease is held.

## Resume behavior

After success, cancellation, failure or timeout, the worker:

1. Stops or reaps the tool child (if any).
2. Reopens the USB transfer bridge and creates a fresh hardware session.
3. Re-syncs the session and slot view when the Floor answers.
4. Queues or emits fresh page state, library/Floor state and any final message.
5. Returns to `held`; if the Floor is unavailable, it returns `failed` and keeps the application in a diagnosable
   state rather than pretending the old session is live.

While the lease is held, `poll` drains Floor/progress/notice messages from the persistent runtime. After resume,
session messages and boot/state messages may be delivered through the normal poll path. The renderer must not have to
reload the application to regain a session.

## App close and cancellation

- A user cancel stops playback/download work immediately and requests the tool to stop cooperatively.
- Worker close, application quit and forced teardown ensure the child process is terminated; partial records remain
  parseable and are never reported as successful.
- A failed resume must surface an error and leave the lease retryable. It must not hold the USB worker in a stale
  "held" state.

## Compatibility

This is an internal worker boundary, not a public API. Existing `floor` and `lookSave` page actions keep their
meaning; the old Python window and backend handover line are removed from the supported path.
