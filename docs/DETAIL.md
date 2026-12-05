# Plugin Gardener · 插件园丁

## The short version

Every plugin you install arrives with a reason. A week later, the reason is gone. A year later, the plugin is still there, and you are afraid to remove it because you cannot remember whether it matters.

Plugin Gardener gives that reason a place to live. It is a small, local **plugin relationship memory** for DeepSeek Harness: record why each plugin was installed, see when it was last useful, mark whether it is a trial, a project tool, a theme, or infrastructure, and decide what to do next.

It runs two slow loops:

- **Radar** — every two weeks, five new plugins worth a look: three practical, one adjacent, one wildcard.
- **Curator** — every month, a hygiene report: mainstays, quiet-but-valuable plugins, trials that failed, and plugins ready to disable.

It is not a marketplace clone, a leaderboard, or an auto-cleaner. It is the memory that makes a plugin collection legible.

## The problem

Plugin discovery is optimized for *more*. A marketplace can show 14,000 entries, sort by stars, and still leave you with the same two questions:

1. Which of these is actually for **my** work?
2. Which of the plugins I already have still earns its place?

The second question is harder, and almost nobody answers it. Tool-call logs are a poor proxy for value: a theme, a sidebar, a skill, or a seasonal travel tool can be quiet for weeks and still be exactly what you want. "Unused" is not one state; it is at least five:

- a trial that has not started yet;
- a trial that failed;
- a tool that is seasonal;
- a tool that is bound to one project;
- infrastructure or UI that never appears in tool calls.

A useful plugin manager has to distinguish them. That requires memory, not another search.

## What Plugin Gardener remembers

For every installed plugin, the passport records:

- **Intent** — `trial`, `workflow`, `theme`, `dependency`, `curiosity`, `project`, `season`.
- **Evidence** — tool-call count in the window, sessions, last use, disk size, declared capabilities.
- **Role** — mainstay, keep, infrastructure, experience, project, watch, disable, remove.
- **Decision history** — seen, not interested, later, installed.
- **Context** — project label, work areas, and interests that shaped the recommendation.

The passport is deliberately small. It is a local JSON file, not a database. You can read it, edit it, back it up, or delete it.

## Radar: five picks, not fifty

The biweekly discovery is a small editorial product, not a feed.

- **3 practical** — proven plugins that match your interests and work areas. Quality is gated by downloads and stars; a README alone is not enough.
- **1 adjacent** — a category next to your usual work, to prevent a filter bubble.
- **1 wildcard** — something from `fun`, `theme`, `ui`, or `voice` that is interesting even if it is not "productive".

Each pick answers:

- Why this one?
- Why now?
- What is the risk?
- How do I install it?
- What did I *not* recommend, and why?

The last question matters. A recommendation engine that only shows winners is impossible to calibrate. Plugin Gardener keeps a short "why not" list: already installed, high-risk permission combination, weak quality signals, snoozed, recently recommended.

If fewer than five candidates pass the quality bar, it returns fewer. It does not fill the quota with weak picks.

## Curator: the monthly trim

The monthly survey is built on the only evidence DSH reliably has: profile manifests, installed package metadata, and `tool/call` events. It does not read message bodies.

The buckets are designed to avoid the classic mistake of deleting something because it was quiet:

| Bucket | Meaning | Default action |
| --- | --- | --- |
| mainstay | ≥5 calls or ≥3 sessions in the window | protect; never recommend removal |
| keep | ≥1 call, or used within 30 days | keep |
| keep-infra | market/context/memory infrastructure | keep; zero calls is normal |
| keep-experience | UI, theme, fun, notify, voice, docs | human judgment |
| keep-project | tagged project-bound | keep while the project is alive |
| watch-new | installed ≤14 days, or a trial ≤30 days | wait |
| disable | quiet and not special | disable first, wait 30 days |
| remove | already disabled, no calls in 90 days | uninstall after a dependency check |
| disabled-used | disabled but used in the last 90 days | look before deleting |

The report includes a diff against the previous survey: added, removed, and bucket changes. A plugin that quietly moved from "keep" to "disable" is exactly the thing a monthly review should surface.

## Why not just use tool-call counts?

Because they are biased against the best plugins.

- A theme has no tools.
- A sidebar has no tools.
- A skill is loaded into the prompt; it may never appear as a tool call.
- A travel plugin is used twice a year.
- A project plugin is used for one month and then correctly goes quiet.

Tool calls prove *use*. They do not prove *non-use*. Plugin Gardener treats the absence of evidence as a reason to ask, not a reason to delete. That is why intent, project/season tags, and the experience/infrastructure buckets exist.

## Privacy

- State and reports: `~/.dsh/plugin-gardener`.
- Profile metadata: the active profile's `package.json` and `cordis.patch.yml`.
- Session data: only `tool/call` event names and timestamps; no message bodies, prompts, arguments, or file contents.
- Network: the community catalog only (`https://awesome-dsh-plugin.com/plugins.json` by default).
- No telemetry, no upload, no account.

The plugin is read-only with respect to plugins. It never installs, enables, disables, or uninstalls. Those remain explicit human actions.

## How it fits DSH

Plugin Gardener is a host-only bundle in `0.1.x`:

- `dsh.bundle.patch` inserts one loader row.
- `apply(ctx)` registers one tool inside `ctx.effect`.
- It uses the public `tools` service, the profile filesystem, and the session event log.
- It does not patch the UI, the prompt, or the agent loop.
- Schedules are optional; `setup` returns prompts and RRULEs, and the user decides whether to create them.

The design deliberately avoids a second scheduler, a second session log, and a custom event type. It reads what DSH already writes, and writes only its own small state.

## Who it is for

- People who install plugins faster than they remove them.
- People who run several long-lived projects and cannot remember which plugin belongs to which.
- People who want a wildcard recommendation without turning their workflow into a slot machine.
- People who want the agent to explain a recommendation, not just produce a list.

## Roadmap

- `0.1.x` — host-only: survey, discover, digest, intent, feedback, passport, preferences, setup.
- `0.2` — a Plugins-page tab: radar cards, trial shelf, monthly cleanup, decision log.
- `0.3` — optional LLM reranking for "why this" narratives; deterministic ranking stays the default.
- Later — project/season inference from workspace metadata (opt-in), and a shareable redacted report.

## Design principles

1. **Relationship over inventory.** A plugin is not a row; it is a decision with a history.
2. **Evidence over vibes.** Every bucket has a reason and a confidence.
3. **Quiet is not dead.** Zero calls is a prompt for judgment, not an verdict.
4. **Fewer, better picks.** Five is a ceiling, not a quota.
5. **Human action at the boundary.** Install and uninstall are never automated.
6. **Local by default.** The smallest possible data surface.

## License

MIT.
