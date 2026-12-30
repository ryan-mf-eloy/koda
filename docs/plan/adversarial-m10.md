# M10 adversarial review

The handshake was read alone before the packages that build on it: 2 majors and 6 minors, corrected
then. Round 1 read the frozen commit `5cbdbc74` in parts, each by a reader who had not written the
code. The decision numbers refer to the [decision log](../spec/logic/RECONCILIATION.md) ("M10:
adversarial round 1"), and the rules are in [L24](../spec/logic/L24-remote-access.md) and
[L24b](../spec/logic/L24b-remote-hosts-ssh.md). Each correction began with a failing test, unless the
table says otherwise.

## Round 1, 10A: the way in

Three majors and five minors.

| ID            | Failure before correction                                                                                                                        | Correction and case                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10A-1 · major | A paired key was let in through any origin, although whoever served the first one could have read it.                                            | `621877c3` · R5310 · [`devices.test.ts`](../../src/core/remote/devices.test.ts), [`server.test.ts`](../../src/core/remote/server.test.ts)                                               |
| 10A-2 · major | One key opened the room at every relay, so the owner of a relay that was left could attach as this Core at the next one and keep its phones out. | `621877c3` · R5310 · [`server-relay.test.ts`](../../src/core/remote/relay/server-relay.test.ts), [`rooms.test.ts`](../../src/core/remote/rooms.test.ts)                                 |
| 10A-3 · major | A phone started an automation without a yes at the computer: L24 asked for it and L18 did not.                                                   | `a6b051c4` · R5311 · [`m10-parked-calls.test.ts`](../../src/core/api/compose/m10-parked-calls.test.ts), [`m7-routine-runs.test.ts`](../../src/core/api/compose/m7-routine-runs.test.ts) |
| 10A-4 · minor | A relay address with a path was taken, and no phone could pair through it.                                                                       | `621877c3` · R5312 · [`server-relay.test.ts`](../../src/core/remote/relay/server-relay.test.ts)                                                                                         |
| 10A-5 · minor | A clock that was set back held every push for as long.                                                                                           | `621877c3` · R5312 · [`push.test.ts`](../../src/core/remote/push.test.ts)                                                                                                               |
| 10A-6 · minor | A Tailscale Funnel that was turned on later opened the server to the internet, in the mode without limits per address.                           | `621877c3` · R5313 · [`tailscale.test.ts`](../../src/core/remote/tailscale.test.ts), [`server.test.ts`](../../src/core/remote/server.test.ts)                                           |
| 10A-7 · minor | The fourth connection of a phone was refused while three dead ones stayed for up to a minute.                                                    | `621877c3` · R5312 · [`server.test.ts`](../../src/core/remote/server.test.ts)                                                                                                           |
| 10A-8 · minor | The list of what only the owner can show did not name the ways in that need a real provider.                                                     | `621877c3` · [work breakdown](m10-work-breakdown.md) §6, [checklist](../testing/manual-checklist.md)                                                                                    |

What stays as it is: a restored backup compares the id of a passkey and not its public key; a clock
that jumps ahead by more than the lifetime of a device writes `expired` for every device; a paired
device writes two event rows for each reconnect, without a limit of its own.

## Round 1, 10B: hosts without a Core

One major and four minors.

| ID            | Failure before correction                                                                                                                                                                   | Correction and case                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10B-1 · major | One odd pattern turned the search program off for the whole connection, and the other ways read only the `.gitignore` of the root, so a search showed files that a folder keeps out of Git. | `cab205d3` · R5314 · [`ssh-workspace.test.ts`](../../src/core/workspace/ssh/ssh-workspace.test.ts) and the [contract of a workspace](../../src/core/workspace/contract-more.ts) |
| 10B-2 · minor | A control byte in an argument or a variable of a terminal arrived changed, or ended its start.                                                                                              | `0c1ef86a` · R5315 · [`supervisor.ssh.ts`](../../src/core/workspace/ssh/supervisor.ssh.ts), against a real server                                                               |
| 10B-3 · minor | A write that a lost link cut left its new file beside the user's own for good.                                                                                                              | `cab205d3` · R5316 · [`drivers.test.ts`](../../src/core/hosts/drivers.test.ts)                                                                                                  |
| 10B-4 · minor | A copy onto a folder with links could change a file outside of it. Nothing calls it that way today.                                                                                         | `cab205d3` · R5317 · the [contract of a workspace](../../src/core/workspace/contract-more.ts)                                                                                   |
| 10B-5 · minor | The credential bridge wrote its answer with `printf` without the check that it is part of the shell. Read, not reproduced.                                                                  | `cab205d3` · R5318 · [`credential-bridge.test.ts`](../../src/core/workspace/ssh/credential-bridge.test.ts)                                                                      |

## Round 1, 10C: the link and the runs of a host with a Core

Four majors and three minors.

| ID            | Failure before correction                                                                                                   | Correction and case                                                                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10C-1 · major | A host that named the digest of any file of the desktop got it as a file of its own message, and could then read the bytes. | `6be1cfc7` · R5319 · [`m10-mirror-files.test.ts`](../../src/core/api/compose/m10-mirror-files.test.ts), [`mirrored.test.ts`](../../src/core/uploads/mirrored.test.ts) |
| 10C-2 · major | A desktop that did not know a run of its namespace, such as an older copy of it, had the host delete that conversation.     | `1317bb54` · R5320 · [`m10-mirror-lost.test.ts`](../../src/core/api/compose/m10-mirror-lost.test.ts)                                                                  |
| 10C-3 · major | A rewind whose answer was lost left the desktop with the old session, and the next message cut the conversation.            | `1317bb54` · R5321 · [`m10-mirror-lost.test.ts`](../../src/core/api/compose/m10-mirror-lost.test.ts), [`lost.test.ts`](../../src/core/engine/mirror/lost.test.ts)     |
| 10C-4 · major | A run that was on its way when the kill switch was engaged failed, and nobody could go on with it.                          | `1317bb54` · R5322 · [`m10-mirror-lost.test.ts`](../../src/core/api/compose/m10-mirror-lost.test.ts)                                                                  |
| 10C-5 · minor | A word to a run arrived twice when its first answer was lost.                                                               | `1317bb54` · R5323 · [`m10-mirror-lost.test.ts`](../../src/core/api/compose/m10-mirror-lost.test.ts), [`lost.test.ts`](../../src/core/engine/mirror/lost.test.ts)     |
| 10C-6 · minor | A host could say that a phone of the desktop had answered a question.                                                       | `1317bb54` · R5324 · [`m10-mirror-approvals.test.ts`](../../src/core/api/compose/m10-mirror-approvals.test.ts)                                                        |
| 10C-7 · minor | A bundle that was made while the link went away had no screen for good.                                                     | `1317bb54` · R5325 · [`m10-computer-desk.test.ts`](../../src/core/api/compose/m10-computer-desk.test.ts)                                                              |

What stays as it is: a host that crashes between a rewind and its note of the answer ends in a cut
conversation, and the last word without an answer is remembered only until the desktop closes. A
second reader looks at what this one did not reach: values that a person fills in on a host, the
challenge of the link, workers across it, agent programs and MCP servers of a host, the update of its
Core with runs at work, and the secrets in a bundle.
