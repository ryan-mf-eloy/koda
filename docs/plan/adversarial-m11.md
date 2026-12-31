# M11 adversarial review

The last review reads the whole product and not only what M11 added, one reader for each trust
boundary, none of whom had written the code. The decision numbers refer to the
[decision log](../spec/logic/RECONCILIATION.md) ("M11: adversarial round 1"). Each
correction began with a failing test, unless the table says otherwise.

## Round 1, 11A: what installs and replaces Koda

No blocker, three majors and one minor.

| ID            | Failure before correction                                                                                                                                                          | Correction and case                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 11A-1 · major | The checks of a pull request from a fork cloned the branch of the same name from this repository, so they were green on code that nobody had changed, or failed at the first step. | `dc01c993` · R5714 · [`ci-workflow.test.ts`](../../test/lint/ci-workflow.test.ts)                                                              |
| 11A-2 · major | After an update without a migration, "Go back" offered the version of two updates ago with its data.                                                                               | `c70078d2` · R5710 · [`pre-update.test.ts`](../../src/core/db/pre-update.test.ts)                                                              |
| 11A-3 · major | A Koda from the `deb` that another AppImage had started wrote that program into its login entry.                                                                                   | `81c1ab36` · R5711 · [`electron.test.ts`](../../src/main/login-item/electron.test.ts), [`parts.test.ts`](../../src/main/updates/parts.test.ts) |
| 11A-4 · minor | A person who stayed after "Restart to update" had the new AppImage in place and an error at the next press.                                                                        | `3676d0bd` · R5712 · [`leave.test.ts`](../../src/main/leave.test.ts)                                                                           |

What stays as it is: a version that is ready goes in although its release was stopped afterwards; there
is one feed for each system; the date of a feed is the one of the draft.

## Round 1, 11F: what the text promises and nobody built

Three majors and eight minors, found by reading each chapter against the tree. 11F ran no test, so each
correction brought its own.

| ID             | Failure before correction                                                                                                                               | Correction and case                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11F-1 · major  | A Secure Form on a paired phone had its fields, so the secret crossed the link before the Core refused it.                                              | `db5f09b7` · R5676 · [`FormBlock.test.tsx`](../../src/renderer/src/features/chat/components/blocks/form/FormBlock.test.tsx), [`commands.test.ts`](../../src/renderer/src/services/data/commands.test.ts) |
| 11F-2 · major  | A task whose run was in the queue, on hold, paused or interrupted said "Stopped until you answer".                                                      | `78352e20` · R5677 · [`waiting.test.tsx`](../../src/renderer/src/features/tasks/components/waiting.test.tsx), [`m7-task-runs.test.ts`](../../src/core/api/compose/m7-task-runs.test.ts)                  |
| 11F-3 · major  | The limit of a chain of agents showed the word `chain_limit`.                                                                                           | `78352e20` · R5677 · [`waiting.test.tsx`](../../src/renderer/src/features/tasks/components/waiting.test.tsx)                                                                                             |
| 11F-4 · minor  | The mock refused an MCP package without a version, which the Core takes and pins.                                                                       | `b8d0d219` · R5679                                                                                                                                                                                       |
| 11F-5 · minor  | A skipped step had no reason in its details.                                                                                                            | `b8d0d219` · R5679 · [`step.test.ts`](../../src/core/tools/pipeline/step.test.ts)                                                                                                                        |
| 11F-6 · minor  | An export of a conversation asked nothing and did not say what a transcript can hold.                                                                   | `9178866c` · [`ChatLive.test.tsx`](../../src/renderer/src/features/chat/components/ChatLive.test.tsx)                                                                                                    |
| 11F-7 · minor  | The settings did not say that only keys and secrets are encrypted on the disk.                                                                          | `da9e6506` · [`PrivacySection.test.tsx`](../../src/renderer/src/features/settings/sections/PrivacySection.test.tsx)                                                                                      |
| 11F-8 · minor  | L24b named a code for a CLI that is not on a host, and the product gives another one.                                                                   | `b8d0d219` · R5679, text only                                                                                                                                                                            |
| 11F-9 · minor  | Seven events of the catalogue had no writer. One of them was the mention of the person, with a group, a setting and a notification that nothing filled. | `c78c2c22`, `b8d0d219` · R5678 · [`m11-mentions.test.ts`](../../src/core/api/compose/m11-mentions.test.ts), [`mentions.test.ts`](../../src/core/inbox/mentions.test.ts)                                  |
| 11F-10 · minor | Seven codes of the catalogue were raised by nothing.                                                                                                    | `b8d0d219` · R5679 · [`errors.test.ts`](../../src/contracts/errors.test.ts)                                                                                                                              |
| 11F-11 · minor | L11 put the warning about pinned memories that do not fit into the wrong screen.                                                                        | `b8d0d219`, text only                                                                                                                                                                                    |

What the reader did not do: a promise in prose without a key, a code or a number was looked at only in
samples, so the number of such gaps is not known.
