#include "tree.h"

#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#include "../common/platform.h"

#ifdef __linux__
#include <sys/prctl.h>

/* The fields after the name, which can hold spaces and parentheses: state, parent, group, … */
static bool facts(const char *pid, char *text, size_t size, const char **fields) {
  char path[64];
  int len = snprintf(path, sizeof path, "/proc/%s/stat", pid);
  if (len < 0 || (size_t)len >= sizeof path) return false;
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd == -1) return false;
  ssize_t got = read(fd, text, size - 1);
  (void)close(fd);
  if (got <= 0) return false;
  text[got] = '\0';
  const char *name = strrchr(text, ')');
  if (name == NULL || name[1] != ' ') return false;
  *fields = name + 2;
  return true;
}

void tree_adopt(void) { (void)prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0); }

bool tree_started(pid_t pid, int64_t *at) {
  char name[32];
  char text[4096];
  const char *field;
  (void)snprintf(name, sizeof name, "%ld", (long)pid);
  if (!facts(name, text, sizeof text, &field)) return false;
  /* The state is field 3 and the start is field 22. */
  for (int i = 3; i < 22; i++) {
    field = strchr(field, ' ');
    if (field == NULL) return false;
    field++;
  }
  *at = strtoll(field, NULL, 10);
  return isdigit((unsigned char)*field) != 0;
}

/* Kills each process whose parent is this one. A child of a killed one comes here next. */
static void kill_children(void) {
  DIR *all = opendir("/proc");
  struct dirent *entry;
  char text[4096];
  const char *field;
  while (all != NULL && (entry = readdir(all)) != NULL) {
    if (!isdigit((unsigned char)entry->d_name[0]) || !facts(entry->d_name, text, sizeof text, &field))
      continue;
    if (field[0] != 'Z' && strtol(field + 2, NULL, 10) == (long)getpid())
      (void)kill((pid_t)strtol(entry->d_name, NULL, 10), SIGKILL);
  }
  if (all != NULL) (void)closedir(all);
}
#else
#include <sys/sysctl.h>

void tree_adopt(void) {}

bool tree_started(pid_t pid, int64_t *at) {
  int name[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
  struct kinfo_proc info;
  size_t size = sizeof info;
  if (sysctl(name, 4, &info, &size, NULL, 0) != 0 || size == 0) return false;
  *at = (int64_t)info.kp_proc.p_starttime.tv_sec;
  return true;
}

static void kill_children(void) {}
#endif

void tree_end(pid_t leader) {
  int64_t deadline = now_ms() + 2000;
  (void)kill(-leader, SIGKILL);
  (void)kill(leader, SIGKILL);
  kill_children();
  /* The leader first, so the last thing with its number is gone when the others are counted. */
  while (waitpid(leader, NULL, 0) == -1 && errno == EINTR) {
  }
  while (now_ms() < deadline) {
    pid_t done = waitpid(-1, NULL, WNOHANG);
    if (done == -1 && errno == ECHILD) return;
    if (done > 0) continue;
    kill_children();
    (void)usleep(5000);
  }
}
