# Zoom setup

Register a general app with PKCE or choose a Server-to-Server app and enter account ID, client ID and secret. Limit access to meeting and recording reads. Use a separate webhook verification secret.

[Vendor instructions](https://developers.zoom.us/docs/integrations/oauth/) · [Evidence and open checks](../zoom.md)

Review the connection methods in order. `oauth-pkce`, `byo-oauth`, `client-credentials`.

Register the supported loopback callbacks exactly. Confirm vendor support before entering credentials.

- `http://127.0.0.1:47613/oauth/callback`
- `http://127.0.0.1:47614/oauth/callback`
- `http://127.0.0.1:47615/oauth/callback`

## Permissions to review

- Read data (read). `meeting:read:list_meetings`, `cloud_recording:read:list_user_recordings`
- Make changes (write). `meeting:write:meeting`, `meeting:update:meeting`

[manual] Confirm identity, granted permissions and actual tools on a controlled account. Check disconnect and rotation separately. No authenticated smoke is recorded here.
