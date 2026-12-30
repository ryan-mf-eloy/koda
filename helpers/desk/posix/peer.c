#include "peer.h"

#include "../view.h"

long peer_read(struct peer *p, void *into, size_t len) {
  return socket_read(p->in, into, len, now_ms() + 1);
}
bool peer_write(struct peer *p, const void *from, size_t len, int64_t deadline) {
  return socket_write(p->out, from, len, deadline);
}
