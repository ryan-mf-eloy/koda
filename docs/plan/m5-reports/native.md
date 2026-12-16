# Native connector composition and evidence

Import `createNativeConnectors`, `NativeConnectors`, `NativeDeps` and
`NativeContext` from `src/core/integrations/native`. Inject the catalogue,
guarded transport, clock and an on-demand CLI reader. One operation binds one
account and original method index. Authorize the current user, method, account,
region, origin and scope before calling. Only forward the reviewed origin of
a self-hosted forge. Replace credentials through Accounts and call `close()`
on shutdown. A CLI method resolves the token for the selected hostname every
time. Pass Bitbucket email in `fields.email` and the Trello key in
`fields.apiKey` for a user registration. The caller compares the probed ID
before persisting an API credential. Missing reported permissions confer no
access. The caller also owns Google sibling-grant warnings before revocation.

## Vendor sources

The public documentation review of December 16, 2026 supplemented the checked-in
vendor notes. It establishes request shapes only. No account grant was used.

- GitHub requests follow the installed Octokit REST endpoint table. GitLab
  uses the installed Gitbeaker resources with a guarded requester, including
  [merge requests](https://docs.gitlab.com/api/merge_requests/).
- [Bitbucket pull requests](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pullrequests/)
  document the workspace and repository path.
- [Vercel user](https://vercel.com/docs/rest-api/reference/endpoints/user/get-the-user)
  and [create deployment](https://vercel.com/docs/rest-api/reference/endpoints/deployments/create-a-new-deployment)
  document the user and deployment ID paths. See the Vercel evidence for listing.
- Intercom [admin identity](https://developers.intercom.com/docs/references/rest-api/api.intercom.io/admins/identifyadmin)
  and [admin replies](https://developers.intercom.com/docs/references/2.17/rest-api/api.intercom.io/models/admin_reply_conversation_request)
  document the admin and the comment or note payload. Use the regional host.
- Trello [authorization](https://developer.atlassian.com/cloud/trello/guides/rest-api/authorization/),
  [members](https://developer.atlassian.com/cloud/trello/rest/api-group-members/)
  and [cards](https://developer.atlassian.com/cloud/trello/rest/api-group-cards/)
  document header credentials, board lookup and card creation.
- [Dropbox SDK routes](https://raw.githubusercontent.com/dropbox/dropbox-sdk-js/main/lib/routes.js)
  include current account, file metadata and upload. The account probe needs
  `account_info.read` in addition to the file read permissions.
- Drive [account fields](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get)
  and [file creation](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/create)
  complement the listing, export and changes references in the Drive evidence.
- [GitHub REST authentication](https://docs.github.com/en/rest/authentication/authenticating-to-the-rest-api)
  documents the SSO header. [GitLab users](https://docs.gitlab.com/api/users/)
  include the blocked account state. A generic 403 establishes neither condition.
