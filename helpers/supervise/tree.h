/* The processes that one supervised command has started, and how they end. */
#ifndef KODA_TREE_H
#define KODA_TREE_H

#include <stdbool.h>
#include <stdint.h>
#include <sys/types.h>

/** What was left behind by a parent that is gone becomes a child of this process, where Linux can. */
void tree_adopt(void);
/** Ticks since boot on Linux, seconds since 1970 on macOS, as `ProcInfo.startTime` reads it. */
bool tree_started(pid_t pid, int64_t *at);
/**
 * Kills the group of `leader` and every adopted process, then waits for them. The leader must not
 * have been waited for: its number, which is the number of the group, stays taken until then.
 */
void tree_end(pid_t leader);

#endif
