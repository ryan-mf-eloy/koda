# Integration evidence review, 2026-12-16

The [M5 index](../../testing/verify-log.md#m5) maps the 71 marker lines at
`3a4da74e` to their current locations. A verified result covers only its stated
observation. Each vendor record links primary documentation and names remaining
questions. Regional observations apply to the named site only. The capture does
not attest the client location, account region or a self-hosted deployment.

## Catalogue

The [catalogue](../../../resources/catalogue/integrations.json) has 40 cards,
39 dated account records and one Webhooks destination. The [snapshot](discovery.json)
contains 92 unauthenticated HTTPS GET responses across vendors, guides and packages.
80 returned 200, five returned 404, three returned 401 and one each returned
301, 307, 400 and 405. Redirects were not followed. The
[discovery notes](discovery.md#six-required-paths) identify the actual resources
and issuers. Replaying a recorded failure can be a successful comparison.

- [GitHub](github.md) and [GitLab](gitlab.md) rejected unsigned identity requests.
  The GitHub root identifies its user route. GitLab.com advertises device flow.
  The report evaluates the native token option. Neither result demonstrates CLI
  reuse, a project registration, device consent or actual token acceptance.
- [Linear](linear.md), [Notion](notion.md) and [Sentry](sentry.md) have matching
  resource and issuer metadata, registration endpoints, S256 and public token
  authentication. [Hugging Face](hugging-face.md) advertises the Bearer header.
  No tools, identity or effective scope were observed under a grant.
- The [report](../../../scripts/check-integrations-report.ts) compares fields
  and proposes a method index or failure. The [drift cases](../../../test/fixtures/integration-catalogue/check.test.ts)
  inject changed responses. The offline command cannot establish L16 AC 14's
  actual weekly run, issue publication or release switch. M5 needs deployment
  authorization and run evidence. M11 must repeat the network check before
  release. The project metadata domain and app registrations remain external.

### Public recheck on December 17, 2026

At 12:48 UTC the live command found one unreachable record among 39. Dropbox
discovery returned a global IPv6 address before a global IPv4 address. The IPv6
route failed with `EHOSTUNREACH` on the macOS arm64 runner. An IPv4-first control
returned HTTP 200 with the same projected fields as the snapshot. R2241 keeps
the original host and address checks under one deadline and permits a second
family only on a missing route.

At 12:53 UTC `pnpm check:integrations --live` returned zero differences across
39 records. All six required public paths matched. GitHub and GitLab selected
token index 2, Linear, Notion and Sentry selected MCP OAuth index 0, and Hugging
Face selected token index 0. This run used public HTTPS, no credentials and no
redirects. It establishes no account acceptance, weekly schedule or publication.

At 13:04 UTC the live release command completed in 23.9 s with no differences
across the 39 account records. It wrote a separate review candidate. Among
the 40 entries, 17 had a supported method index and 23 remained unverified.
The six required paths matched the earlier run. Apart from verification fields
the candidate matched the bundled data, including the original method order.
The checked-in bundle remained unchanged. An offline attempt to generate a
release candidate exited with code 2 and wrote no file.

```sh
pnpm check:integrations --release --live --candidate="$candidate"
```

Set `candidate` to an unused path outside the source tree. Review any change
before adopting it. The [release tests](../../../src/core/api/compose/m5-release.test.ts)
use fixtures to exercise a reviewed selection. A live probe cannot establish
whether an authenticated operation will succeed. Deployment, scheduling,
issue creation and signed release inclusion still need separate evidence.

At 13:31 UTC a manual invocation of
`pnpm check:integrations --weekly --live` completed in 24.1 s. It compared
the same 39 records and selected the same six required method indexes without
drift. No issue was proposed. This checks the weekly mode with live metadata,
independently of a scheduler.

## Knowledge reads

The documented pairs are [Notion](notion.md) `notion-search` and `notion-fetch`,
and [Confluence](confluence.md) `searchConfluence` and `getConfluenceContent`
on the [v2 tool list](https://support.atlassian.com/atlassian-ai-gateway/docs/supported-tools/). M5 checks the authorized listing per account. Content
traversal and REST fallback need the corresponding workspace and permissions.

M6 must exercise each native read against a controlled account. Preserve the
last complete snapshot on incomplete enumeration or a failed download.

| Source                   | Cursor and identity                                                                  | Check before publishing                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| [Drive](google-drive.md) | Initial page token, changes.list and newStartPageToken. Compare file id and version. | Docs exports are ZIP archives. CSV covers only the first sheet. Export limit is 10 MB.                               |
| [Dropbox](dropbox.md)    | list_folder and continue until has_more is false. Track cursor and path/revision.    | Handle tombstones without a revision and reset on 409. Check the separate long-poll host.                            |
| [Graph](microsoft.md)    | Follow nextLink to deltaLink. Key by drive and item. Restart on 410.                 | Validate the separate download destination without forwarding Graph credentials. Verify SharePoint pages separately. |

## Task sync

[Linear](linear.md) documents `list_issues` and `get_issue`. Its published schema
allows a comment id. [Jira](jira.md) documents `searchJiraIssuesUsingJql` and
`getJiraIssue` and accepts properties at comment creation. M7 needs authorized
tool schemas, issue history and comment access. Simulate a lost create response,
read back the UUID or `koda.outbox` property and confirm one upstream comment
after recovery before claiming idempotence.

## Events

M7 owns actual intake and adapter tests. Missing quotas, retention, history
fields, retry schedules and receiver counts in each linked record are unknown.
They depend on the plan, installed app, API version or controlled deliveries.
No signature from a vendor account was collected.

- Recomputed the **21 synthetic digests** below with the exact UTF-8 inputs and
  32 zero bytes specified in the individual records. All matched. HMAC-SHA1
  applies to [Intercom](intercom.md), [Trello](trello.md) and [Vercel](vercel.md).
  The remaining 18 use HMAC-SHA256. Compare base64 for Trello, GitLab, HubSpot
  and Shopify, hex otherwise, after separating the documented header framing.
  These checks do not validate vendor header selection or freshness.
- [GitHub](github.md), [GitLab](gitlab.md), [Bitbucket](bitbucket.md),
  [Linear](linear.md), [Jira](jira.md), [Notion](notion.md), [ClickUp](clickup.md),
  [Sentry](sentry.md), [Slack](slack.md), [Stripe](stripe.md), [Airtable](airtable.md),
  [Asana](asana.md), [HubSpot](hubspot.md), [PagerDuty](pagerduty.md),
  [Shopify](shopify.md), [Zoom](zoom.md), [Dropbox](dropbox.md) and
  [WhatsApp](whatsapp.md) each describe the covered bytes. GitLab's signed
  example differs from legacy token equality. Jira OAuth hooks differ from
  shared-secret hooks. Slack and Stripe sign timestamps. GitHub signs only
  the body. The 30/90-day delivery reservations are Koda policy.
- Treat MCP-to-API reuse for Linear, Jira, Notion, Sentry and ClickUp as
  unproven. A token accepted by an MCP resource provides no evidence of a
  second audience. Validate event access independently. Check Linear change
  history and Jira changelog IDs before deriving field transitions.
- Recovery varies. GitHub has no automatic retry, Stripe retains events for
  30 days and WhatsApp retries for up to seven days without an L18 poll path.
  [Gmail](gmail.md) Pub/Sub retention differs from
  [mailbox history](https://developers.google.com/workspace/gmail/api/guides/sync),
  which can last less than a week. An expired history cursor requires full sync on 404. [Calendar](google-calendar.md)
  and [Drive](google-drive.md) channel tokens do not sign the body. [YouTube](youtube.md)
  uses an uploads playlist. [Postgres](postgres.md) loses notifications while offline.
- [Cloudflare](cloudflare.md), [Datadog](datadog.md), [Hugging Face](hugging-face.md),
  [Supabase](supabase.md) and [Zapier](zapier.md) custom headers alone cannot
  prove a signed L18 preset. Verify dynamic signing before relying on it.
- Quotas differ by resource. GitHub allows 20 hooks per repository event.
  Airtable limits an OAuth integration to two per base. Neither establishes a
  free slot. M7 and M10 need a desktop and host to test independent delivery
  and cleanup. [Telegram](telegram.md) polling excludes a simultaneous webhook.
  [Discord](discord.md) uses Gateway resume. Test attachment limits and
  sender pairing for both and WhatsApp under M7. A second poller must not
  consume the desktop's updates.

## Host grants

No record establishes all three requirements for automated family revocation.
M10 needs a controlled desktop and host, the same client and user, and an
issuer permitting concurrent grants. Rotate the host refresh token, revoke
using its initial token and verify both that the current host family stops
working and that desktop refresh succeeds. An HTTP success alone is insufficient.
[Google](google-drive.md) warns of project-wide effects. [Linear](linear.md)
warns an old token may fail to revoke. [Dropbox](dropbox.md) documents an
access-token operation. Keep manual revocation or copy rotation distinct from
endpoint proof under [ADR 0088](../../adr/0088-host-grant-custody.md).

## Local metadata generation

The [operator command](../../../scripts/oauth-client.ts) in `607cbcc0`
returned exit status 2 with no project URL or with an unexpected argument.
The [fixture](../../../test/fixtures/oauth-client.test.ts) checks absence,
invalid configuration, exact redirects, host changes and refusal to overwrite.
A linked checkout first returned success without running the command. Resolving
the entry path made that control reject the unexpected argument as required.

A separate local test used a reserved test origin in an isolated copy. One
invocation produced exactly three loopback redirects. A second returned
status 1 and the file digest stayed the same. The project constant is still
unset. Deployment, issuer acceptance and sign-in with real accounts remain
external checks.

## Manual accounts

[M25](../../testing/manual-checklist.md) remains unrun. M11 needs approved
Google, Dropbox, Trello, Zoom, Shopify development store, Vercel, Bitbucket,
Discord bot and WhatsApp test accounts plus an isolated Postgres TLS endpoint.
Record a read, a reversible write, cleanup and the observed effect of disconnect
for each. An installation guide or local credential deletion cannot confirm
vendor revocation.
