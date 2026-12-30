#include <errno.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>

#include "desk.h"

enum { TELL_MS = 30000, AWAKE_MS = 1000 };
static const char *const OUTCOMES[] = {
    [FAILED] = "computer.driver_failed",
    [SELF] = "computer.self_target",
    [UNSUPPORTED] = "computer.unsupported",
};

static void tell(struct desk *d, const void *from, size_t len) {
  if (!d->gone && !socket_write(d->out, from, len, now_ms() + TELL_MS)) d->gone = true;
}
void desk_say(struct desk *d, const char *text) { tell(d, text, strlen(text)); }

bool desk_may_go_on(const struct desk *d) {
  return !d->gone && !d->stopped && !desk_ended && !d->x.lost && d->releases == 0;
}

static size_t line_end(const struct desk *d, size_t from) {
  const unsigned char *at = from < d->heard.len ? d->heard.data + from : NULL;
  const unsigned char *end = at == NULL ? NULL : memchr(at, '\n', d->heard.len - from);
  return end == NULL ? 0 : (size_t)(end - d->heard.data) + 1;
}

static bool is_release(struct span line) {
  struct span op;
  return json_valid(line) && json_member(line, "op", &op) == JSON_FOUND && json_is(op, "releaseAll");
}

/* A release does not wait behind a long text. */
static void look_ahead(struct desk *d) {
  size_t end;
  while ((end = line_end(d, d->scanned)) > 0) {
    struct span line = {(const char *)d->heard.data + d->scanned, end - d->scanned - 1};
    if (is_release(line)) d->releases++;
    d->scanned = end;
  }
}

static void hear(struct desk *d) {
  unsigned char part[4096];
  long got = socket_read(d->in, part, sizeof part, now_ms() + 1);
  if (got <= 0 || !bytes_add(&d->heard, part, (size_t)got, 2 * LINE_MAX_BYTES)) d->gone = true;
  wipe(part, sizeof part);
  look_ahead(d);
}

static void news(struct desk *d) {
  x11_events(&d->x);
  if (d->x.lost) return;
  sign_care(&d->x, &d->sign);
  if (d->x.stop_pressed) {
    d->x.stop_pressed = false;
    /* What runs ends by itself. Everything goes up before the peer hears of it. */
    if (!d->stopped) {
      d->stopped = true;
      release_all(d);
      desk_say(d, "{\"event\":\"stopped\"}\n");
    }
  }
  if (d->x.displays_changed) {
    d->x.displays_changed = false;
    desk_say(d, "{\"event\":\"displays\"}\n");
  }
}

/* One look at the display and the peer, after at most `ms`. */
static void look(struct desk *d, int64_t ms) {
  struct pollfd set[2] = {{d->x.s, POLLIN, 0}, {d->in, POLLIN, 0}};
  int n = poll(set, 2, ms > AWAKE_MS ? AWAKE_MS : ms < 0 ? 0 : (int)ms);
  if (n < 0 && errno != EINTR) d->gone = true;
  if (n > 0 && set[1].revents != 0) hear(d);
  news(d);
}

bool desk_wait(struct desk *d, int64_t ms) {
  int64_t until = now_ms() + ms;
  do look(d, until - now_ms());
  while (desk_may_go_on(d) && now_ms() < until);
  return desk_may_go_on(d);
}

static void answer(struct desk *d, int64_t id, const char *value) {
  char text[256];
  (void)snprintf(text, sizeof text, "{\"id\":%lld,\"ok\":true,\"value\":%s}\n", (long long)id, value);
  desk_say(d, text);
}

static void refuse(struct desk *d, int64_t id, enum outcome why) {
  char text[128];
  (void)snprintf(text, sizeof text, "{\"id\":%lld,\"ok\":false,\"code\":\"%s\"}\n", (long long)id,
                 OUTCOMES[why]);
  desk_say(d, text);
}

static void displays(struct desk *d, int64_t id) {
  struct screen all[SCREENS_MAX];
  struct bytes text = {0};
  char one[256];
  size_t count = screens_now(&d->x, all);
  (void)snprintf(one, sizeof one, "{\"id\":%lld,\"ok\":true,\"value\":[", (long long)id);
  bool good = count > 0 && bytes_text(&text, one, LINE_MAX_BYTES);
  for (size_t i = 0; good && i < count; i++) {
    const struct screen *s = &all[i];
    (void)snprintf(one, sizeof one,
                   "%s{\"name\":\"%s\",\"primary\":%s,\"x\":%d,\"y\":%d,\"width\":%u,\"height\":%u}",
                   i > 0 ? "," : "", s->name, s->primary ? "true" : "false", (int)s->x, (int)s->y,
                   (unsigned)s->width, (unsigned)s->height);
    good = bytes_text(&text, one, LINE_MAX_BYTES);
  }
  if (good && bytes_text(&text, "]}\n", LINE_MAX_BYTES)) tell(d, text.data, text.len);
  else refuse(d, id, FAILED);
  bytes_free(&text);
}

/* The screen that `display` names. */
static bool chosen(struct desk *d, struct span line, struct screen *out) {
  struct screen all[SCREENS_MAX];
  struct span name;
  if (json_member(line, "display", &name) != JSON_FOUND) return false;
  for (size_t i = 0, count = screens_now(&d->x, all); i < count; i++)
    if (json_is(name, all[i].name)) {
      *out = all[i];
      return true;
    }
  return false;
}

/* The picture follows the line that gives its length. */
static void capture(struct desk *d, struct span line, int64_t id) {
  struct screen s;
  struct bytes file = {0};
  char value[64];
  if (chosen(d, line, &s) && screen_picture(&d->x, &s, &file)) {
    (void)snprintf(value, sizeof value, "{\"bytes\":%zu}", file.len);
    answer(d, id, value);
    tell(d, file.data, file.len);
  } else {
    refuse(d, id, d->x.plain_pixels ? FAILED : UNSUPPORTED);
  }
  bytes_free(&file);
}

static void show(struct desk *d, struct span line, int64_t id) {
  struct screen s;
  struct span agent;
  struct span locale;
  struct bytes name = {0};
  bool good = chosen(d, line, &s) && json_member(line, "agent", &agent) == JSON_FOUND &&
              json_is_string(agent) && json_text(agent, &name, 2048) &&
              json_member(line, "locale", &locale) == JSON_FOUND &&
              sign_show(&d->x, &d->sign, &s, (const char *)name.data, json_is(locale, "pt-BR"));
  bytes_free(&name);
  if (good) answer(d, id, "null");
  else refuse(d, id, FAILED);
}

/* How long ago it was. The clock of the peer can be another one. */
static void ago(char *out, size_t room, int64_t at) {
  if (at < 0) (void)snprintf(out, room, "null");
  else (void)snprintf(out, room, "%lld", (long long)(now_ms() - at));
}

static void state(struct desk *d, int64_t id, bool all) {
  char value[160];
  char own[24];
  char person[24];
  char at[48] = "null";
  int32_t x;
  int32_t y;
  person_look(d);
  if (pointer_now(d, &x, &y)) (void)snprintf(at, sizeof at, "{\"x\":%d,\"y\":%d}", (int)x, (int)y);
  ago(own, sizeof own, d->injected_at);
  ago(person, sizeof person, d->person_at);
  (void)snprintf(value, sizeof value, "{\"cursor\":%s,\"injectedAgoMs\":%s,\"personAgoMs\":%s}", at,
                 own, person);
  answer(d, id, all ? value : at);
}

static void handle(struct desk *d, struct span line) {
  struct span name;
  struct span op;
  int64_t id;
  if (!json_valid(line) || json_member(line, "id", &name) != JSON_FOUND ||
      !json_integer(name, &id) || id < 1 || json_member(line, "op", &op) != JSON_FOUND) {
    /* Whoever says this is not Koda, or not this version of it. */
    d->gone = true;
    return;
  }
  if (json_is(op, "releaseAll")) {
    release_all(d);
    if (d->releases > 0) d->releases--;
    answer(d, id, "null");
  } else if (json_is(op, "open")) {
    d->stopped = false;
    release_all(d);
    if (d->x.xtest == 0) refuse(d, id, UNSUPPORTED);
    else answer(d, id, "{}");
  } else if (json_is(op, "displays")) {
    displays(d, id);
  } else if (json_is(op, "capture")) {
    capture(d, line, id);
  } else if (json_is(op, "show")) {
    show(d, line, id);
  } else if (json_is(op, "say")) {
    if (json_member(line, "action", &name) == JSON_FOUND) sign_say(&d->x, &d->sign, name);
    answer(d, id, "null");
  } else if (json_is(op, "hide")) {
    sign_hide(&d->x, &d->sign);
    answer(d, id, "null");
  } else if (json_is(op, "cursor")) {
    state(d, id, false);
  } else if (json_is(op, "activity")) {
    state(d, id, true);
  } else if (json_is(op, "selfTest")) {
    answer(d, id, pointer_test(d) ? "true" : "false");
  } else {
    enum outcome done = d->x.xtest == 0 ? UNSUPPORTED : !desk_may_go_on(d) ? FAILED : act(d, line, op);
    if (done == DONE) answer(d, id, "null");
    else refuse(d, id, done);
  }
}

void serve(struct desk *d) {
  screens_watch(&d->x);
  /* An answer of the display can have come together with an event. */
  news(d);
  look_ahead(d);
  while (!d->gone && !desk_ended && !d->x.lost) {
    size_t end = line_end(d, 0);
    if (end == 0) {
      if (d->heard.len > LINE_MAX_BYTES) break;
      look(d, AWAKE_MS);
      continue;
    }
    struct bytes line = {0};
    if (!bytes_add(&line, d->heard.data, end - 1, 2 * LINE_MAX_BYTES)) break;
    bytes_drop(&d->heard, end);
    d->scanned -= end;
    handle(d, (struct span){(const char *)line.data, line.len});
    bytes_free(&line);
  }
  release_all(d);
  sign_hide(&d->x, &d->sign);
  bytes_free(&d->heard);
}
