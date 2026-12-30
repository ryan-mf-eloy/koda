/*
 * The sign that says who works on this computer, with its Stop (L23 §5.11). It lies over every
 * window. Only its Stop takes a click, so the rest of it hides a strip of the screen and no more.
 */
#ifndef KODA_DESK_SIGN_H
#define KODA_DESK_SIGN_H

#include "screen.h"

enum { SIGN_TEXT = 96 };

struct sign {
  uint32_t window;
  uint32_t stop;
  uint32_t pen;
  uint32_t font;
  /** The Stop on the display, or the whole sign when the server cannot let clicks through. */
  struct screen target;
  char text[SIGN_TEXT];
  const char *stop_text;
  uint16_t letter;
  int16_t ascent;
  uint16_t text_width;
  int64_t raised_at;
};

/** Shows the sign, or gives it another text. False: it is not on the screen. */
bool sign_show(struct x11 *x, struct sign *s, const struct screen *at, const char *agent,
               bool portuguese);
void sign_hide(struct x11 *x, struct sign *s);
/** Paints it again and brings it to the front, when the server said that it needs this. */
void sign_care(struct x11 *x, struct sign *s);
bool sign_has(const struct sign *s, int32_t x, int32_t y);

#endif
