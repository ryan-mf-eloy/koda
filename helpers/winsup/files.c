#include "files.h"

#include <stdlib.h>
#include <string.h>

#include "pipe.h"
#include "tree.h"

/* It needs the headers above. */
#include <aclapi.h>

static int done(int64_t count) {
  struct bytes out = {0};
  say(&out, "{\"count\":");
  say_number(&out, count);
  say(&out, "}");
  return answer(&out);
}

static int answer_real_path(const struct request *r) {
  wchar_t *path = want_place(r, "path");
  if (path == NULL) return refuse("path", 0);
  wchar_t *real = real_path(path);
  free(path);
  if (real == NULL) return refuse_last();
  struct bytes out = {0};
  say(&out, "{\"path\":");
  say_text(&out, shown(real));
  say(&out, "}");
  free(real);
  return answer(&out);
}

static const char *kind_of(const BY_HANDLE_FILE_INFORMATION *info, DWORD tag, bool link) {
  if (link) return "symlink";
  /* A tag that stands for another name is no file and no folder, whatever the attributes say. */
  if (tag != 0 && IsReparseTagNameSurrogate(tag)) return "other";
  if ((info->dwFileAttributes & FILE_ATTRIBUTE_DEVICE) != 0) return "other";
  return (info->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0 ? "dir" : "file";
}

static int answer_lstat(const struct request *r) {
  BY_HANDLE_FILE_INFORMATION info;
  FILE_ATTRIBUTE_TAG_INFO tagged = {0, 0};
  struct link link = {NULL, false, false};
  wchar_t *path = want_place(r, "path");
  if (path == NULL) return refuse("path", 0);
  HANDLE file = open_itself(path, FILE_READ_ATTRIBUTES);
  free(path);
  if (file == INVALID_HANDLE_VALUE) return refuse_last();
  bool good = GetFileInformationByHandle(file, &info) != 0;
  DWORD tag = 0;
  if (good && (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0) {
    good = GetFileInformationByHandleEx(file, FileAttributeTagInfo, &tagged, sizeof tagged) != 0;
    tag = tagged.ReparseTag;
  }
  bool is_link = good && tag != 0 && link_read(file, &link);
  DWORD code = GetLastError();
  (void)CloseHandle(file);
  SetLastError(code);
  if (!good) return refuse_last();
  int64_t size = (int64_t)(((uint64_t)info.nFileSizeHigh << 32) | info.nFileSizeLow);
  int64_t changed = (int64_t)(((uint64_t)info.ftLastWriteTime.dwHighDateTime << 32) | info.ftLastWriteTime.dwLowDateTime);
  struct bytes out = {0};
  say(&out, "{\"kind\":\"");
  say(&out, kind_of(&info, tag, is_link));
  say(&out, "\",\"size\":");
  say_number(&out, size);
  say(&out, ",\"mtimeMs\":");
  say_number(&out, changed / 10000 - 11644473600000LL);
  say(&out, ",\"links\":");
  say_number(&out, info.nNumberOfLinks);
  /* Text, because JavaScript holds no 64-bit number exactly. */
  say(&out, ",\"id\":\"");
  say_number(&out, info.dwVolumeSerialNumber);
  say(&out, ":");
  say_number(&out, info.nFileIndexHigh);
  say(&out, ":");
  say_number(&out, info.nFileIndexLow);
  say(&out, "\",\"tag\":");
  say_number(&out, tag);
  say(&out, ",\"target\":");
  say_text(&out, link.target == NULL || link.relative ? link.target : shown(link.target));
  say(&out, "}");
  free(link.target);
  return answer(&out);
}

static int answer_two(const struct request *r, bool (*act)(const wchar_t *from, const wchar_t *to, int64_t *count)) {
  int64_t count = 1;
  wchar_t *from = want_place(r, "from");
  wchar_t *to = want_place(r, "to");
  int code = 1;
  if (from == NULL || to == NULL) code = refuse("path", 0);
  else code = act(from, to, &count) ? done(count) : refuse_last();
  free(from);
  free(to);
  return code;
}

static bool replace(const wchar_t *from, const wchar_t *to, int64_t *count) {
  *count = 1;
  return MoveFileExW(from, to, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
}

static int answer_symlink(const struct request *r) {
  bool folder;
  wchar_t *path = want_place(r, "path");
  wchar_t *target = want_text(r, "target");
  int code = 1;
  if (path == NULL || target == NULL || *target == 0 || !want_flag(r, "dir", &folder)) code = refuse("path", 0);
  else code = link_make(path, target, folder) ? done(1) : refuse_last();
  free(path);
  free(target);
  return code;
}

/* Only this user and the system enter the folder, and it takes nothing from the one above. */
static bool secure(const wchar_t *path) {
  FILE_ATTRIBUTE_TAG_INFO info;
  BOOL has;
  BOOL by_default;
  PACL list = NULL;
  PSECURITY_DESCRIPTOR us = only_us();
  if (us == NULL) return false;
  SECURITY_ATTRIBUTES made = {sizeof made, us, FALSE};
  bool good = CreateDirectoryW(path, &made) || GetLastError() == ERROR_ALREADY_EXISTS;
  HANDLE file = good ? open_itself(path, READ_CONTROL | WRITE_DAC | FILE_READ_ATTRIBUTES) : INVALID_HANDLE_VALUE;
  good = file != INVALID_HANDLE_VALUE && GetSecurityDescriptorDacl(us, &has, &list, &by_default) && has &&
         GetFileInformationByHandleEx(file, FileAttributeTagInfo, &info, sizeof info);
  if (good && ((info.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) == 0 ||
               (info.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0)) {
    SetLastError(ERROR_DIRECTORY);
    good = false;
  }
  if (good) {
    DWORD code = SetSecurityInfo(file, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                                 NULL, NULL, list, NULL);
    SetLastError(code);
    good = code == ERROR_SUCCESS;
  }
  DWORD code = GetLastError();
  if (file != INVALID_HANDLE_VALUE) (void)CloseHandle(file);
  (void)LocalFree(us);
  SetLastError(code);
  return good;
}

static int answer_secure(const struct request *r) {
  wchar_t *path = want_place(r, "path");
  if (path == NULL) return refuse("path", 0);
  int code = secure(path) ? done(1) : refuse_last();
  free(path);
  return code;
}

static int one(const struct request *r) {
  struct span op;
  if (json_member(r->root, "op", &op) != JSON_FOUND) return refuse("request", 0);
  if (json_is(op, "realpath")) return answer_real_path(r);
  if (json_is(op, "lstat")) return answer_lstat(r);
  if (json_is(op, "rename")) return answer_two(r, replace);
  if (json_is(op, "move")) return answer_two(r, tree_move);
  if (json_is(op, "copy")) return answer_two(r, tree_copy);
  if (json_is(op, "symlink")) return answer_symlink(r);
  if (json_is(op, "secure-dir")) return answer_secure(r);
  return refuse("request", 0);
}

int files(void) {
  struct request r;
  while (request_read(&r, GetStdHandle(STD_INPUT_HANDLE))) {
    (void)one(&r);
    request_free(&r);
  }
  return 0;
}
