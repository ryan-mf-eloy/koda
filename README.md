# Koda

Koda is an open source desktop app for working with a team of AI agents: chat with them, give them
tasks, schedule automations, review their code and watch what they cost — all in one calm window.

> **Status:** early. The interface is complete and runs on mock data. Agent execution, providers and
> integrations are the next phase.

## Screenshots

|                                                                                     |                                                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ![Channel chat](docs/screenshots/chat-channel-dark.png)                             | ![Rich chat blocks](docs/screenshots/chat-rich-dark.png)                                   |
| ![Tasks board, light theme](docs/screenshots/tasks-light.png)                       | ![Pull request](docs/screenshots/code-pull-dark.png)                                       |
| ![New agent: model and reasoning effort](docs/screenshots/agent-new-brain-dark.png) | ![Automation with agent and skill mentions](docs/screenshots/automation-mentions-dark.png) |

More in [`docs/screenshots/`](docs/screenshots).

## Run it

```bash
pnpm install
pnpm dev:web   # in the browser
pnpm dev       # as a desktop app
```

Requires Node 22+ and pnpm 10+.

## Develop

```bash
pnpm check        # typecheck, lint, unit tests
pnpm e2e          # end-to-end smoke tests
pnpm screenshots  # capture every screen for visual review
```

Start with [CONTRIBUTING.md](./CONTRIBUTING.md) for the project rules, then [docs/](./docs) for the product spec,
design system and architecture.

## License

MIT

Bundled third-party artwork: AI provider and model logos from
[@lobehub/icons-static-svg](https://github.com/lobehub/lobe-icons) (MIT) and integration logos from
[simple-icons](https://github.com/simple-icons/simple-icons) (CC0-1.0); the Slack mark comes from
simple-icons and [devicon](https://github.com/devicons/devicon) (MIT). Product names and logos are
trademarks of their respective owners, used only to identify the services Koda connects to.
