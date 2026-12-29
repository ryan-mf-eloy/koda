/* Copies and moves of whole folders. A link is copied as a link and never followed. */
#ifndef KODA_TREE_H
#define KODA_TREE_H

#include "place.h"

/** `to` may not exist. `count` says how many entries were made. False with the last error set. */
bool tree_copy(const wchar_t *from, const wchar_t *to, int64_t *count);
/** Removes a file, a link or a folder with all in it. */
bool tree_remove(const wchar_t *path);
/** Renames on one volume. Across two it copies, checks and only then removes. */
bool tree_move(const wchar_t *from, const wchar_t *to, int64_t *count);

#endif
