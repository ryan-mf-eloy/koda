# M5 integration history

The [handoff](../handoff.md) identifies the current boundary. This record distinguishes
the checks observed during integration from the historical runs still available
at recovery. Only a run on the actual candidate can satisfy the exit gate.

## Local merge checks on December 17, 2026

The merge kept both parents. Each row gives the parent before the merge, the
reviewed input and the resulting commit. The full `CI=1 pnpm check` ran on the
combined tree before the commit. The time in UTC is the end of the command.
Each recorded command exited with status 0 on macOS arm64 with Node 24.21.0,
pnpm 10.28.0 and at most eight workers. The counts exclude browser, Electron and
contract runs.

| Result     | Parent     | Input      | End UTC  | Passed | Skipped | Seconds |
| ---------- | ---------- | ---------- | -------- | -----: | ------: | ------: |
| `16a3882c` | `72c0a665` | `05180467` | 13:04:35 |  6,906 |      30 |   281.6 |
| `9b3982ee` | `16a3882c` | `66eda6a4` | 13:12:13 |  6,913 |      30 |   273.7 |
| `56f44530` | `49a3439d` | `7cd72013` | 13:21:20 |  6,920 |      30 |   260.4 |
| `7bbdc83b` | `56f44530` | `efa004a0` | 13:27:56 |  6,923 |      30 |   271.2 |
| `85360b8a` | `7bbdc83b` | `63386808` | 13:36:46 |  6,923 |      31 |   327.1 |
| `53554146` | `6d5b4c1c` | `b0ad2a3f` | 13:46:00 |  6,925 |      31 |   257.4 |
| `d348bfd3` | `53554146` | `0ce25637` | 13:53:16 |  6,925 |      31 |   261.6 |

At recovery a local run at `72c0a665` passed 6,905 tests with 30 skips and one
failure. The local test process inherited a file creation mask of `077` from its log writer. It created
the checkpoint fixture with `0600` instead of the requested `0640`. Restoring
the caller's `022` mask for child commands made all nine focused tests pass. The
restore logic and expected bits stayed unchanged.

## Hosted results

The workflow includes an optional smoke job outside these four columns. A
successful job does not by itself prove an active sandbox. A cancelled job with
no runner provides no test result. The run links retain the individual steps.

| Commit     | Run                                                                          | Ubuntu    | macOS     | Windows   | Contract |
| ---------- | ---------------------------------------------------------------------------- | --------- | --------- | --------- | -------- |
| `6141c3bf` | [49882080383](https://github.com/ryan-mf-eloy/koda/actions/runs/49882080383) | failure   | success   | success   | success  |
| `fcd1c02b` | [49888435218](https://github.com/ryan-mf-eloy/koda/actions/runs/49888435218) | cancelled | success   | cancelled | failure  |
| `10a87bf4` | [49892768906](https://github.com/ryan-mf-eloy/koda/actions/runs/49892768906) | success   | cancelled | success   | success  |
| `1b84ad01` | [49897391778](https://github.com/ryan-mf-eloy/koda/actions/runs/49897391778) | success   | cancelled | success   | success  |
| `de088981` | [49903328552](https://github.com/ryan-mf-eloy/koda/actions/runs/49903328552) | failure   | cancelled | failure   | success  |
| `7da5e9dd` | [49912685543](https://github.com/ryan-mf-eloy/koda/actions/runs/49912685543) | success   | success   | success   | success  |
| `bce9779b` | [49921595971](https://github.com/ryan-mf-eloy/koda/actions/runs/49921595971) | failure   | success   | success   | success  |
| `4a84912d` | [49927210596](https://github.com/ryan-mf-eloy/koda/actions/runs/49927210596) | success   | failure   | success   | success  |
| `311a657e` | [49931682173](https://github.com/ryan-mf-eloy/koda/actions/runs/49931682173) | success   | success   | failure   | success  |
| `c7f748ea` | [49937325956](https://github.com/ryan-mf-eloy/koda/actions/runs/49937325956) | success   | success   | failure   | success  |
| `b21229ba` | [49942840210](https://github.com/ryan-mf-eloy/koda/actions/runs/49942840210) | success   | cancelled | success   | success  |
| `58c369ef` | [49955225049](https://github.com/ryan-mf-eloy/koda/actions/runs/49955225049) | success   | success   | failure   | failure  |
| `65b30167` | [49979387620](https://github.com/ryan-mf-eloy/koda/actions/runs/49979387620) | success   | success   | success   | success  |
| `72c0a665` | [49992047711](https://github.com/ryan-mf-eloy/koda/actions/runs/49992047711) | success   | success   | failure   | success  |
| `16a3882c` | [50059500839](https://github.com/ryan-mf-eloy/koda/actions/runs/50059500839) | success   | cancelled | failure   | success  |

### Earlier failures

The following are the failing suites in the recovered job logs. A suite name
identifies the observed failure and does not attribute its cause to the change
that triggered the run. The four original macOS allocation failures ran no steps.

| Commit     | Job                                                                                                | Observation                     |
| ---------- | -------------------------------------------------------------------------------------------------- | ------------------------------- |
| `6141c3bf` | [job 153720092074](https://github.com/ryan-mf-eloy/koda/actions/runs/49882080383/job/153720092074) | `SrcdocFrame.test.tsx`          |
| `fcd1c02b` | [job 153742567559](https://github.com/ryan-mf-eloy/koda/actions/runs/49888435218/job/153742567559) | `m3-coverage.contract.ts`       |
| `10a87bf4` | [job 153758099626](https://github.com/ryan-mf-eloy/koda/actions/runs/49892768906/job/153758099626) | No macOS runner                 |
| `1b84ad01` | [job 153774456609](https://github.com/ryan-mf-eloy/koda/actions/runs/49897391778/job/153774456609) | No macOS runner                 |
| `de088981` | [job 153796217682](https://github.com/ryan-mf-eloy/koda/actions/runs/49903328552/job/153796217682) | `platform.test.ts`              |
| `de088981` | [job 153796217435](https://github.com/ryan-mf-eloy/koda/actions/runs/49903328552/job/153796217435) | No macOS runner                 |
| `de088981` | [job 153796217373](https://github.com/ryan-mf-eloy/koda/actions/runs/49903328552/job/153796217373) | `platform.test.ts`              |
| `bce9779b` | [job 153861388118](https://github.com/ryan-mf-eloy/koda/actions/runs/49921595971/job/153861388118) | `mcp-management.spec.ts`        |
| `4a84912d` | [job 153881077962](https://github.com/ryan-mf-eloy/koda/actions/runs/49927210596/job/153881077962) | `sandbox.posix.test.ts`         |
| `311a657e` | [job 153896591250](https://github.com/ryan-mf-eloy/koda/actions/runs/49931682173/job/153896591250) | `KnowledgeSelection.test.tsx`   |
| `c7f748ea` | [job 153916073823](https://github.com/ryan-mf-eloy/koda/actions/runs/49937325956/job/153916073823) | `runner.test.ts`                |
| `b21229ba` | [job 153935008532](https://github.com/ryan-mf-eloy/koda/actions/runs/49942840210/job/153935008532) | No macOS runner                 |
| `58c369ef` | [job 153976648519](https://github.com/ryan-mf-eloy/koda/actions/runs/49955225049/job/153976648519) | `m5-elicitation-client.test.ts` |
| `58c369ef` | [job 153976647998](https://github.com/ryan-mf-eloy/koda/actions/runs/49955225049/job/153976647998) | `m1-shapes.contract.ts`         |
| `72c0a665` | [job 154097797531](https://github.com/ryan-mf-eloy/koda/actions/runs/49992047711/job/154097797531) | `runner-adversarial.test.ts`    |

The [contract and Windows results](../adversarial-m5-round1.md#hosted-evidence-at-the-original-boundary)
at `58c369ef` have controlled reproductions. The Windows run at `72c0a665` found
an earlier turn still running in the dwell case. R2220 checks the first committed
decision and completes cancellation before retrying. The [test](../../../src/core/api/compose/runner-adversarial.test.ts)
uses the actual decision and run state. The deadline did not change.

### Concurrent timeouts on December 17

At `16a3882c` the [Windows job](https://github.com/ryan-mf-eloy/koda/actions/runs/50059500839/job/154326293788)
passed all 27 runner scenarios, including the corrected dwell test. Three
other tests failed. Compare the durations in seconds from the same job on
[the earlier green commit](https://github.com/ryan-mf-eloy/koda/actions/runs/49979387620/job/154056546623)
and [the first recovery commit](https://github.com/ryan-mf-eloy/koda/actions/runs/49992047711/job/154097797531).

| Case                     | `65b30167` | `72c0a665` | `16a3882c` |
| ------------------------ | ---------: | ---------: | ---------: |
| L09 AC 28, local shell   |      1.765 |      3.675 |     40.290 |
| L02 AC 36, pending reset |      2.388 |      5.929 |     45.167 |
| L02 AC 11, archive       |      1.694 |      2.746 |     34.425 |

The three test files did not change between these runs. Storage reached the
30-second test deadline. The shell case timed out waiting for a decision.
For each file, subtract the reported suite duration from the timestamp on
the summary line and add each preceding case duration. Assign all remaining
suite time before or after the case to estimate a range. The three intervals
then overlap between 13:12:57 and 13:13:28 UTC. The job logged nothing from
13:12:51 to 13:14:03 UTC. Parallel execution and buffered logs limit this
estimate. It suggests a shared delay without establishing a runner or product
cause. No test was omitted and no deadline was extended.

In each suite the next case was its slowest passing case. Even the invalid
export destination, which returns before the archive work, took 13.489 s.
The runner suite had finished at 13:11:23 UTC. The tests use separate
profiles. The shell case already had an open Core and was still waiting for
the decision before launching any command. A run on macOS arm64 at
`53554146` executed all four suites together. All 93 cases passed. The
three cases above took 355, 549 and 390 ms respectively. This local
comparison cannot certify the Windows runner.

## Historical local evidence

There are 50 first-parent merges between `3a4da74e` and `72c0a665`. The original
local result files were unavailable at recovery. Of those merges, 12 coincide
with a hosted snapshot above. Two further snapshots were single-parent commits.
The [slice reports](./) retain earlier focused results. None of these sources
reconstructs an individual local pass for every historical merge. The commands
below identify the full set.

```sh
git log --reverse --first-parent --merges --format='%h %p %s' 3a4da74e..72c0a665
git log --reverse --first-parent --format='%h %s' 72c0a665..HEAD
```
