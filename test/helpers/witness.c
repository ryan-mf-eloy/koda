/*
 * What a program of a person sees of `koda-desk`, for its tests on Windows. No Koda has it.
 *
 * witness.exe window <file> <x> <y> <width> <height>   writes each key and each click into the file
 * witness.exe away <ms>                                brings another desktop to the front for a while,
 *                                                      as a locked screen does
 * witness.exe rights <pipe>                            opens a pipe and says who may open it
 */
#include <windows.h>
#include <windowsx.h>
#include <aclapi.h>
#include <sddl.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

static HANDLE file = INVALID_HANDLE_VALUE;

static void note(const char *what, long a, long b) {
  char line[80];
  DWORD put = 0;
  int len = snprintf(line, sizeof line, "%s %ld %ld\n", what, a, b);
  (void)WriteFile(file, line, (DWORD)len, &put, NULL);
}

static LRESULT CALLBACK hear(HWND window, UINT what, WPARAM w, LPARAM l) {
  long x = GET_X_LPARAM(l);
  long y = GET_Y_LPARAM(l);
  switch (what) {
  case WM_CHAR: note("char", (long)w, 0); return 0;
  case WM_KEYDOWN:
  case WM_SYSKEYDOWN: note("key", (long)w, (long)(l >> 16 & 0x1ff)); return 0;
  case WM_LBUTTONDOWN: note("left", x, y); break;
  case WM_LBUTTONDBLCLK: note("twice", x, y); break;
  case WM_LBUTTONUP: note("left-up", x, y); break;
  case WM_RBUTTONDOWN: note("right", x, y); break;
  case WM_RBUTTONUP: note("right-up", x, y); break;
  case WM_MOUSEWHEEL: note("wheel", GET_WHEEL_DELTA_WPARAM(w), 0); return 0;
  case WM_MOUSEHWHEEL: note("across", GET_WHEEL_DELTA_WPARAM(w), 0); return 0;
  case WM_SETFOCUS: note("focus", 0, 0); return 0;
  case WM_DESTROY: PostQuitMessage(0); return 0;
  default: break;
  }
  return DefWindowProcW(window, what, w, l);
}

static int window(wchar_t **args) {
  WNDCLASSW kind = {.style = CS_DBLCLKS, .lpfnWndProc = hear, .lpszClassName = L"KodaWitness"};
  MSG one;
  (void)SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  file = CreateFileW(args[2], FILE_APPEND_DATA, FILE_SHARE_READ, NULL, CREATE_ALWAYS, 0, NULL);
  kind.hbrBackground = (HBRUSH)GetStockObject(WHITE_BRUSH);
  if (file == INVALID_HANDLE_VALUE || RegisterClassW(&kind) == 0) return 1;
  HWND made = CreateWindowExW(WS_EX_TOPMOST, L"KodaWitness", L"witness", WS_POPUP | WS_VISIBLE, _wtoi(args[3]),
                              _wtoi(args[4]), _wtoi(args[5]), _wtoi(args[6]), NULL, NULL, NULL, NULL);
  if (made == NULL) return 1;
  (void)UpdateWindow(made);
  note("ready", 0, 0);
  while (GetMessageW(&one, NULL, 0, 0) > 0) {
    (void)TranslateMessage(&one);
    (void)DispatchMessageW(&one);
  }
  return 0;
}

static int away(DWORD ms) {
  HDESK before = OpenInputDesktop(0, FALSE, DESKTOP_SWITCHDESKTOP);
  HDESK other = CreateDesktopW(L"koda-witness", NULL, NULL, 0, GENERIC_ALL, NULL);
  if (before == NULL || other == NULL || !SwitchDesktop(other)) return 1;
  Sleep(ms);
  return SwitchDesktop(before) ? 0 : 1;
}

static int rights(const wchar_t *name) {
  PSECURITY_DESCRIPTOR about = NULL;
  char *text = NULL;
  DWORD put = 0;
  SECURITY_INFORMATION what = OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION;
  HANDLE pipe = CreateFileW(name, GENERIC_READ | GENERIC_WRITE | READ_CONTROL, 0, NULL, OPEN_EXISTING, 0, NULL);
  if (pipe == INVALID_HANDLE_VALUE ||
      GetSecurityInfo(pipe, SE_KERNEL_OBJECT, what, NULL, NULL, NULL, NULL, &about) != ERROR_SUCCESS ||
      !ConvertSecurityDescriptorToStringSecurityDescriptorA(about, SDDL_REVISION_1, what, &text, NULL))
    return 1;
  (void)WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), text, (DWORD)strlen(text), &put, NULL);
  /* Another program than the one that is waited for says nothing here, and hears nothing. */
  char heard[64];
  DWORD got = 0;
  (void)WriteFile(pipe, "{\"id\":1,\"op\":\"displays\"}\n", 26, &put, NULL);
  bool none = !ReadFile(pipe, heard, sizeof heard, &got, NULL) || got == 0;
  (void)WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), none ? "\nnothing" : "\nheard", none ? 8 : 6, &put, NULL);
  return 0;
}

int wmain(int count, wchar_t **args) {
  if (count == 7 && wcscmp(args[1], L"window") == 0) return window(args);
  if (count == 3 && wcscmp(args[1], L"away") == 0) return away((DWORD)_wtoi(args[2]));
  if (count == 3 && wcscmp(args[1], L"rights") == 0) return rights(args[2]);
  return 64;
}
