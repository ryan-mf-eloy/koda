/* One session: the display, the peer that says what to do, and what went into the display. */
#ifndef KODA_DESK_DESK_H
#define KODA_DESK_DESK_H

#include <signal.h>

#include "../common/json.h"
#include "keys.h"
#include "sign.h"

enum { LINE_MAX_BYTES = 64 * 1024 };

struct desk {
  struct x11 x;
  struct keys keys;
  struct sign sign;
  int in;
  int out;
  /** What the peer said and nobody has done yet. */
  struct bytes heard;
  /** The part of it that was looked through for a release. */
  size_t scanned;
  /** Releases that wait in there. Whatever runs now ends for them. */
  unsigned releases;
  /** The peer has gone, or a signal ends the program. */
  bool gone;
  /** Somebody pressed Stop. Nothing goes into the display before the next `open`. */
  bool stopped;
  /** When the last event of Koda went in, and the last one of somebody else. -1: never. */
  int64_t injected_at;
  int64_t person_at;
};

/** Set by the signals that end the program. */
extern volatile sig_atomic_t desk_ended;

/** What an action answers. */
enum outcome { DONE, FAILED, SELF, UNSUPPORTED };

/** Lets time pass and hears the display and the peer meanwhile. False: whatever runs has to end. */
bool desk_wait(struct desk *d, int64_t ms);
bool desk_may_go_on(const struct desk *d);
/** One line for the peer. */
void desk_say(struct desk *d, const char *text);

bool pointer_now(struct desk *d, int32_t *x, int32_t *y);
/** Whether somebody else used the mouse or the keyboard since the last look. */
void person_look(struct desk *d);
/** `line` is a request of `DriverRequestSchema` whose places are whole pixels. */
enum outcome act(struct desk *d, struct span line, struct span op);
/** Every button and every key that holds goes up, also one that another program pressed. */
void release_all(struct desk *d);
bool pointer_test(struct desk *d);

/** Serves one peer until it goes. */
void serve(struct desk *d);

#endif
