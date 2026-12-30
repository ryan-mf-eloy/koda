#include <stdlib.h>
#include <string.h>

#include "desk.h"

enum { KEY_DOWN = 2, KEY_UP = 3, BUTTON_DOWN = 4, BUTTON_UP = 5, MOTION = 6 };
/* A program sees a press before its end, and a new key some time after it was changed. */
enum { STEP_MS = 10, SETTLE_MS = 100, DRAG_STEPS = 12, DRAG_MS = 8, ARRIVE_TRIES = 10 };
enum { NEAR = 2, OWN_MS = 100, NOTCHES_MAX = 100 };
enum { SHIFT = 0xffe1, ENTER = 0xff0d, TAB = 0xff09, CHORD_MAX = 6 };

static const char *const BUTTONS[] = {"left", "middle", "right"};
static const uint32_t HELD[] = {0xffe1, 0xffe2, 0xffe3, 0xffe4, 0xffe9, 0xffea, 0xffeb, 0xffec, 0xfe03};

static void fake(struct desk *d, uint8_t kind, uint8_t detail, int32_t x, int32_t y) {
  struct request r;
  request_start(&r, d->x.xtest, 2);
  put8(&r, kind);
  put8(&r, detail);
  put16(&r, 0);
  put32(&r, 0);
  put32(&r, kind == MOTION ? d->x.root : 0);
  put32(&r, 0);
  put32(&r, 0);
  put16(&r, (uint32_t)x);
  put16(&r, (uint32_t)y);
  put32(&r, 0);
  put32(&r, 0);
  (void)x11_send(&d->x, &r);
  (void)x11_sync(&d->x);
  d->injected_at = now_ms();
}

bool pointer_now(struct desk *d, int32_t *x, int32_t *y) {
  struct request r;
  struct bytes answer = {0};
  request_start(&r, 38, 0); /* QueryPointer */
  put32(&r, d->x.root);
  bool good = x11_ask(&d->x, &r, &answer);
  if (good) {
    *x = (int16_t)get16(answer.data + 16);
    *y = (int16_t)get16(answer.data + 18);
  }
  bytes_free(&answer);
  return good;
}

void person_look(struct desk *d) {
  struct request r;
  struct bytes answer = {0};
  if (d->x.saver == 0) return;
  request_start(&r, d->x.saver, 1); /* ScreenSaverQueryInfo */
  put32(&r, d->x.root);
  if (x11_ask(&d->x, &r, &answer)) {
    int64_t at = now_ms() - (int64_t)get32(answer.data + 16);
    if (at > d->injected_at + OWN_MS && at > d->person_at) d->person_at = at;
  }
  bytes_free(&answer);
}

static enum outcome go_to(struct desk *d, int32_t x, int32_t y) {
  int32_t now_x = 0;
  int32_t now_y = 0;
  if (sign_has(&d->sign, x, y)) return SELF;
  fake(d, MOTION, 0, x, y);
  for (int i = 0; i < ARRIVE_TRIES; i++) {
    if (!pointer_now(d, &now_x, &now_y)) return FAILED;
    if (abs(now_x - x) <= NEAR && abs(now_y - y) <= NEAR) return DONE;
    if (!desk_wait(d, STEP_MS)) return FAILED;
  }
  /* The person moves it, or there is no such place. A click would land on what nobody chose. */
  return FAILED;
}

static bool number(struct span object, const char *name, int64_t *out) {
  struct span value;
  return json_member(object, name, &value) == JSON_FOUND && json_integer(value, out);
}

static bool place(struct span line, const char *name, int32_t *x, int32_t *y) {
  struct span at;
  int64_t a;
  int64_t b;
  if (json_member(line, name, &at) != JSON_FOUND || !number(at, "x", &a) || !number(at, "y", &b) ||
      a < INT16_MIN || a > INT16_MAX || b < INT16_MIN || b > INT16_MAX)
    return false;
  *x = (int32_t)a;
  *y = (int32_t)b;
  return true;
}

static uint8_t button_of(struct span line) {
  struct span name;
  if (json_member(line, "button", &name) != JSON_FOUND) return 0;
  for (uint8_t i = 0; i < 3; i++)
    if (json_is(name, BUTTONS[i])) return (uint8_t)(i + 1);
  return 0;
}

static enum outcome clicks(struct desk *d, uint8_t button, int64_t count) {
  for (int64_t i = 0; i < count; i++) {
    if (!desk_may_go_on(d)) return FAILED;
    fake(d, BUTTON_DOWN, button, 0, 0);
    (void)desk_wait(d, STEP_MS);
    fake(d, BUTTON_UP, button, 0, 0);
    (void)desk_wait(d, STEP_MS);
  }
  return DONE;
}

static enum outcome drag(struct desk *d, int32_t from_x, int32_t from_y, int32_t x, int32_t y) {
  if (sign_has(&d->sign, x, y)) return SELF;
  enum outcome there = go_to(d, from_x, from_y);
  if (there != DONE) return there;
  fake(d, BUTTON_DOWN, 1, 0, 0);
  for (int i = 1; i <= DRAG_STEPS && desk_wait(d, DRAG_MS); i++)
    fake(d, MOTION, 0, from_x + (x - from_x) * i / DRAG_STEPS, from_y + (y - from_y) * i / DRAG_STEPS);
  fake(d, BUTTON_UP, 1, 0, 0);
  return desk_may_go_on(d) ? DONE : FAILED;
}

/* The unit of a scroll is 120 for each notch (R4540). */
static int64_t notches(int64_t distance) {
  int64_t size = (llabs(distance) + 60) / 120;
  return distance == 0 ? 0 : size < 1 ? 1 : size > NOTCHES_MAX ? NOTCHES_MAX : size;
}

static enum outcome press(struct desk *d, struct press key) {
  struct press shift;
  bool with = key.shift && keys_find(&d->keys, SHIFT, &shift);
  if (with) fake(d, KEY_DOWN, shift.key, 0, 0);
  fake(d, KEY_DOWN, key.key, 0, 0);
  fake(d, KEY_UP, key.key, 0, 0);
  if (with) fake(d, KEY_UP, shift.key, 0, 0);
  return d->x.lost ? FAILED : DONE;
}

/* Reads one character of checked UTF-8. */
static uint32_t next_point(const unsigned char **at) {
  uint32_t point = *(*at)++;
  if (point < 0x80) return point;
  unsigned more = point >= 0xf0 ? 3 : point >= 0xe0 ? 2 : 1;
  point &= 0x3fu >> more;
  while (more-- > 0) point = point << 6 | (*(*at)++ & 0x3f);
  return point;
}

static enum outcome type(struct desk *d, struct span line) {
  struct span value;
  struct bytes text = {0};
  int64_t pause;
  enum outcome result = DONE;
  if (json_member(line, "text", &value) != JSON_FOUND || !json_is_string(value) ||
      !number(line, "delayMs", &pause) || pause < 0 || pause > 50 ||
      !json_text(value, &text, LINE_MAX_BYTES)) {
    bytes_free(&text);
    return FAILED;
  }
  const unsigned char *at = text.data;
  for (bool first = true; result == DONE && *at != 0; first = false) {
    struct press key;
    bool fresh = false;
    if (!desk_wait(d, first ? 0 : pause)) result = FAILED;
    if (result != DONE) break;
    uint32_t point = next_point(&at);
    if (point == '\r' && *at == '\n') continue;
    bool line_end = point == '\n' || point == '\r';
    bool known = line_end || point == '\t'
                     ? keys_read(&d->x, &d->keys) && keys_find(&d->keys, line_end ? ENTER : TAB, &key)
                     : keys_character(&d->x, &d->keys, point, &key, &fresh);
    if (!known) result = d->x.lost ? FAILED : UNSUPPORTED;
    else if (fresh && (!x11_sync(&d->x) || !desk_wait(d, SETTLE_MS))) result = FAILED;
    else result = press(d, key);
  }
  bytes_free(&text);
  return result;
}

static enum outcome chord(struct desk *d, struct span line) {
  struct span names;
  struct span one;
  struct press down[CHORD_MAX + 1];
  size_t count = 0;
  size_t from = 0;
  if (!keys_read(&d->x, &d->keys) || json_member(line, "chord", &names) != JSON_FOUND) return FAILED;
  while (json_item(names, &from, &one) == JSON_FOUND) {
    struct bytes name = {0};
    bool good = count < CHORD_MAX && json_is_string(one) && json_text(one, &name, 40);
    uint32_t symbol = good ? symbol_named((const char *)name.data) : 0;
    bytes_free(&name);
    if (symbol == 0 || !keys_find(&d->keys, symbol, &down[count])) return UNSUPPORTED;
    count++;
  }
  if (count == 0) return UNSUPPORTED;
  struct press shift;
  if (down[count - 1].shift && keys_find(&d->keys, SHIFT, &shift)) {
    down[count] = down[count - 1];
    down[count - 1] = shift;
    count++;
  }
  size_t held = 0;
  for (; held < count && desk_may_go_on(d); held++) fake(d, KEY_DOWN, down[held].key, 0, 0);
  bool whole = held == count && desk_wait(d, STEP_MS);
  while (held-- > 0) fake(d, KEY_UP, down[held].key, 0, 0);
  return whole && !d->x.lost ? DONE : FAILED;
}

void release_all(struct desk *d) {
  if (d->x.lost || d->x.xtest == 0) return;
  for (uint8_t button = 1; button <= 3; button++) fake(d, BUTTON_UP, button, 0, 0);
  if (!keys_read(&d->x, &d->keys)) return;
  for (size_t i = 0; i < sizeof HELD / sizeof *HELD; i++)
    for (size_t key = 0; key < KEYS; key++)
      if (d->keys.plain[key] == HELD[i]) fake(d, KEY_UP, (uint8_t)key, 0, 0);
}

/* It moves by one and back, because a move by nothing shows nothing (R4543). */
bool pointer_test(struct desk *d) {
  int32_t x;
  int32_t y;
  if (d->x.xtest == 0 || !pointer_now(d, &x, &y)) return false;
  int32_t beside = x > 0 ? x - 1 : x + 1;
  int32_t now_x = x;
  int32_t now_y = y;
  fake(d, MOTION, 0, beside, y);
  bool moved = pointer_now(d, &now_x, &now_y) && now_x == beside;
  fake(d, MOTION, 0, x, y);
  return moved;
}

enum outcome act(struct desk *d, struct span line, struct span op) {
  int32_t x;
  int32_t y;
  int32_t to_x;
  int32_t to_y;
  int64_t count = 1;
  int64_t across;
  person_look(d);
  if (json_is(op, "type")) return type(d, line);
  if (json_is(op, "key")) return chord(d, line);
  if (json_is(op, "move")) return place(line, "to", &x, &y) ? go_to(d, x, y) : FAILED;
  if (json_is(op, "drag"))
    return place(line, "from", &x, &y) && place(line, "to", &to_x, &to_y)
               ? drag(d, x, y, to_x, to_y)
               : FAILED;
  if (!place(line, "at", &x, &y)) return FAILED;
  uint8_t button = button_of(line);
  bool scroll = json_is(op, "scroll");
  bool click = json_is(op, "click");
  bool up = json_is(op, "up");
  if (scroll ? !number(line, "dx", &across) || !number(line, "dy", &count)
             : button == 0 || (click && (!number(line, "count", &count) || count < 1 || count > 3)))
    return FAILED;
  enum outcome there = go_to(d, x, y);
  /* It goes up where the pointer is, also when the place is refused. */
  if (up) fake(d, BUTTON_UP, button, 0, 0);
  if (there != DONE || up) return there;
  if (click) return clicks(d, button, count);
  if (!scroll) {
    fake(d, BUTTON_DOWN, button, 0, 0);
    return DONE;
  }
  enum outcome down = clicks(d, count < 0 ? 4 : 5, notches(count));
  return down == DONE ? clicks(d, across < 0 ? 6 : 7, notches(across)) : down;
}
