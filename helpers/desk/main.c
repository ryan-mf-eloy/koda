/*
 * koda-desk stdio
 * koda-desk listen <socket> <token file>
 *
 * Moves the pointer and presses the keys of a person who is logged in at this computer, for an
 * agent of Koda that works on it (L23 §5.11). With `stdio` it serves whoever started it, which is
 * SSH for a host without a Core. With `listen` it serves the Core of the host over a socket that
 * only this user can open, and only to a peer that knows the token of this start.
 *
 * DISPLAY and XAUTHORITY name the session. Every key and button goes up when the peer goes.
 */
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#include "../common/selftest.h"
#include "desk.h"

enum { WRONG_USE = 64, NO_DISPLAY = 69, NO_SOCKET_MADE = 73 };
enum { TOKEN_MIN = 32, TOKEN_MAX = 128, TOKEN_MS = 2000, ALONE_MS = 60000 };

volatile sig_atomic_t desk_ended = 0;
static void end(int signal_number) {
  (void)signal_number;
  desk_ended = 1;
}

static bool watch_signals(void) {
  struct sigaction one;
  memset(&one, 0, sizeof one);
  one.sa_handler = end;
  static const int SIGNALS[] = {SIGHUP, SIGINT, SIGTERM};
  for (size_t i = 0; i < 3; i++)
    if (sigaction(SIGNALS[i], &one, NULL) != 0) return false;
  return true;
}

/* A display for each peer, so that a server that restarted is found again. */
static int serve_peer(int in, int out) {
  struct desk d;
  memset(&d, 0, sizeof d);
  d.in = in;
  d.out = out;
  d.injected_at = d.person_at = -1;
  const char *display = getenv("DISPLAY");
  const char *authority = getenv("XAUTHORITY");
  char own[4096];
  const char *home = getenv("HOME");
  if (authority == NULL && home != NULL &&
      snprintf(own, sizeof own, "%s/.Xauthority", home) < (int)sizeof own)
    authority = own;
  int code = 0;
  if (display != NULL && x11_open(&d.x, display, authority)) {
    desk_say(&d, "{\"event\":\"ready\",\"protocol\":1}\n");
    serve(&d);
  } else {
    desk_say(&d, "{\"event\":\"no-display\",\"protocol\":1}\n");
    code = NO_DISPLAY;
  }
  x11_close(&d.x);
  return code;
}

static int listen_at(const char *path) {
  struct sockaddr_un at;
  struct stat s;
  size_t len = strlen(path);
  memset(&at, 0, sizeof at);
  if (path[0] != '/' || len >= sizeof at.sun_path) return -1;
  at.sun_family = AF_UNIX;
  memcpy(at.sun_path, path, len);
  /* What another start left behind. Anything that is no socket of this user stays. */
  if (lstat(path, &s) == 0 && (!S_ISSOCK(s.st_mode) || s.st_uid != getuid() || unlink(path) != 0))
    return -1;
  int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
  if (fd == -1) return -1;
  mode_t before = umask(0177);
  bool good = bind(fd, (const struct sockaddr *)&at, sizeof at) == 0 && listen(fd, 4) == 0;
  (void)umask(before);
  if (good) return fd;
  (void)close(fd);
  return -1;
}

/* The first line of a peer is the token, and nothing is answered to another one. */
static bool admitted(int fd, const struct bytes *token) {
  struct ucred peer;
  socklen_t size = sizeof peer;
  unsigned char said[TOKEN_MAX + 1];
  size_t have = 0;
  int64_t deadline = now_ms() + TOKEN_MS;
  bool good = getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &size) == 0 && peer.uid == getuid();
  while (good && have < token->len + 1) {
    long got = socket_read(fd, said + have, token->len + 1 - have, deadline);
    if (got <= 0) good = false;
    else have += (size_t)got;
  }
  good = good && said[token->len] == '\n' && same_bytes(said, token->data, token->len);
  wipe(said, sizeof said);
  return good;
}

static int serve_socket(const char *path, const char *token_path) {
  struct bytes token = {0};
  pid_t parent = getppid();
  bool good = read_private_file(token_path, &token, TOKEN_MAX) && token.len >= TOKEN_MIN;
  int listener = -1;
  /* The Core that started it is the only one that knows the token. */
  if (good && prctl(PR_SET_PDEATHSIG, SIGTERM) == 0 && getppid() == parent)
    listener = listen_at(path);
  if (listener == -1) {
    bytes_free(&token);
    return good ? NO_SOCKET_MADE : WRONG_USE;
  }
  int64_t since = now_ms();
  while (!desk_ended && now_ms() - since < ALONE_MS) {
    struct pollfd p = {listener, POLLIN, 0};
    if (poll(&p, 1, 1000) <= 0) continue;
    int peer = accept4(listener, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
    if (peer == -1) continue;
    if (admitted(peer, &token)) {
      (void)serve_peer(peer, peer);
      since = now_ms();
    }
    (void)close(peer);
  }
  (void)unlink(path);
  (void)close(listener);
  bytes_free(&token);
  return 0;
}

static bool no_wait(int fd) {
  int flags = fcntl(fd, F_GETFL);
  return flags != -1 && fcntl(fd, F_SETFL, flags | O_NONBLOCK) != -1;
}

int helper(int count, char **args) {
  if (count == 2 && strcmp(args[1], "selftest") == 0) return selftest("koda-desk", "");
  if (!platform_start() || !watch_signals()) return WRONG_USE;
  if (count >= 2 && count <= 4 && strcmp(args[1], "stdio") == 0) {
    /* The Core of a host gives no program these two names in its environment. */
    if (count > 2 && setenv("DISPLAY", args[2], 1) != 0) return WRONG_USE;
    if (count > 2 && unsetenv("XAUTHORITY") != 0) return WRONG_USE;
    if (count > 3 && setenv("XAUTHORITY", args[3], 1) != 0) return WRONG_USE;
    return no_wait(STDIN_FILENO) ? serve_peer(STDIN_FILENO, STDOUT_FILENO) : WRONG_USE;
  }
  if (count == 4 && strcmp(args[1], "listen") == 0) return serve_socket(args[2], args[3]);
  return WRONG_USE;
}
