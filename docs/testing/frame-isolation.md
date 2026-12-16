# Desktop frame isolation

The Electron suite uses the real Core and the attached renderer client. A second
client mints an artifact URL to check that possession alone cannot mount the page.
A test-only widget supplies the one permitted origin. Production MCP integration
and paired devices are separate checks.

## Release boundary

Run these commands from the repository root with the locked dependencies installed.
The test and release builds use the same output directory. Check the release before
running the Electron suite.

```sh
pnpm build
node --experimental-strip-types scripts/release-bundle.ts
! grep -rql kodaFrameTest out/renderer
! grep -rql ui://koda-frames-test out/main
```

## Linux loopback lab

Use a disposable copy of this revision with its Linux dependencies and Electron
already installed. Run as an ordinary user with user namespaces, bubblewrap, iproute2,
Bash, Node, pnpm, Xvfb and xauth available. The runner builds in the copy and writes
Playwright results there.

```sh
bash e2e/electron/frame-lab.sh
```

The runner creates private user, network, process, IPC and mount namespaces.
It supplies temporary resolver files, a home and a display. The resolver only
answers synthetic questions and never forwards them. Chromium must resolve both
control names through that resolver. The listener on port 443 and a UDP listener
must each receive one control. The TLS fixture accepts the allowed widget request
on a separate port. The app keeps its own proxy configuration and frame policy.
The driver trusts only the fixture certificate for the permitted hostname.

A regular Electron run maps the hint names to `NOTFOUND`. Only the isolated run
uses the recording resolver. These checks count traffic at the fixture endpoints.
They do not capture other traffic or establish process-wide packet totals.

## Redirect check (R476)

The current scenario sends two requests to the allowed TLS endpoint. The first
returns an HTTP 302 to a second listener for the unlisted destination. Require
zero accepts and zero HTTP requests there, even if TLS would fail. Check that
the widget still has its original DOM node and can complete the second request
to the allowed endpoint. The earlier measurements below predate this check.

## Browser behavior on 2026-12-16

[Electron 45.7.0](https://releases.electronjs.org/release/v45.7.0) runs Chromium
156.0.8078.129. On Linux arm64 the original PAC returned `DIRECT` for the allowed
host on the issuing window's session. The child frame's HTTPS request still failed
with `ERR_MANDATORY_PROXY_CONFIGURATION_FAILED` before any TLS connection.
The session was the default session and had no running service workers.
[Electron's session API](https://www.electronjs.org/docs/latest/api/session#sessetproxyconfig)
mentions reusing pooled connections. Closing connections and reinstalling the PAC
did not correct the failure. [Chromium error −131](https://github.com/chromium/chromium/blob/main/net/base/net_error_list.h)
covers several PAC failures. We did not isolate the failing engine stage.

With fixed [Chromium proxy rules](https://chromium.googlesource.com/chromium/src/+/master/net/docs/proxy.md)
and the implicit loopback bypass removed, the allowed request succeeded. The
resolver still observed DNS hint queries from markup and from script. Disabling
Blink DNS prefetch before window creation stopped these queries.

A repeated run caught an intermittent stylesheet failure. In the failing case the
frame had an empty URL when Chromium requested the stylesheet and the expected
URL on the next script request. The lab classified these states in memory without
recording addresses. The fix uses the [frame navigation event](https://www.electronjs.org/docs/latest/api/web-contents#navigation-events)
to wake pending asset checks and repeats authorization. A removed frame cannot
publish a resource.

The Linux lab on Debian 12 arm64 passed both cases with retries disabled.
After the navigation fix the frame isolation case passed eight consecutive runs
with the listeners enabled. The ordinary Electron suite also passed both cases
in the namespace. The Xvfb and Playwright path follows CI. The Ubuntu image was
not exercised. The release guard rejected the marked test build. The results
below refer to one isolation scenario.

| Fixture endpoint     | Positive control                    | Additional events                             |
| -------------------- | ----------------------------------- | --------------------------------------------- |
| DNS on loopback      | Two distinct control names resolved | Zero queries for either hint name             |
| TCP 443              | One accepted connection             | Zero other accepts                            |
| UDP on the STUN port | One datagram                        | Zero other datagrams                          |
| TLS upstream         | One approved HTTPS request          | Zero other requests or additional connections |

The test observes the proxy before mounting the widget, during its lifetime and
after removal. A sibling artifact cannot use that host even while the grant is
active. The second test exercises one native drop, a refused upload replay and a
refused second claim.

On macOS 27.2.1 arm64 the unmarked production build passed the release check and both
fixture searches were empty. The following run passed both cases and delivered
the approved HTTPS request through the unchanged PAC. Resolver mappings confined
fixture destinations to loopback or `NOTFOUND`. DNS and packet counts were
measured only in the Linux lab. Windows was not exercised.

```sh
pnpm e2e:electron --retries=0 e2e/electron/frames.electron.ts
```
