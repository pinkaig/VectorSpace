# @vectorspace/play-session

Play's scene manager: which room the visitor is in, and the change from one room to the next (leave → load → start). Playing never writes to the project.

- Version: 0.1.0 (see CHANGELOG.md)
- Code: `src/`; `playSession.test.ts` sits beside the file it tests.
- Owner: Sherman Goh Wee Hao.
- Depends on `@vectorspace/project` only. It must not import `@vectorspace/interaction`: the app turns `roomStarted` into interaction's `enterRoom` + `sceneStart` and `leaveRoom` into `exitRoom` (both through `src/viewport/playRun.ts`).

## How it works
Pure functions, each returning the next session plus commands for the app to carry out:

| Function | When | Commands |
|---|---|---|
| `start(session, project, sceneId, parts)` | Play, Restart | `leaveRoom`? `loadRoom` |
| `goTo(session, project, sceneId, parts)` | A door in Play | `leaveRoom` `loadRoom` |
| `partReady(session, sceneId, part)` | A media loader finished | `roomStarted` once nothing is left |
| `partFailed(session, sceneId, part, reason)` | A media loader failed | `showLoadError` |
| `stop(session)` | End of Play | `leaveRoom` |

Phases: `idle → loading → running`. Leaving has no phase of its own; it is the `leaveRoom` command before `loadRoom`.

Guards (each has a test): no double start, nothing for a room already left, nothing for a failed load, stop works from every phase.

## Never in here
Rules (interaction), loading files (media loaders), UI, writing to the project.
