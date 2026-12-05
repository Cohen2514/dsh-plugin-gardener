# Plugin Gardener · 插件园丁

> Remember why each plugin is installed, discover new ones for your actual work, and prune what no longer earns its place.

Plugin Gardener is a DSH plugin for **plugin relationship memory**. It does not try to be another plugin search box. It keeps a small local passport for every plugin in your profile, and gives you a place to record why it is there, when it was last useful, and whether it is a trial, a project tool, a theme, or infrastructure. It uses that memory in two slow loops:

| Loop | Cadence | Question |
| --- | --- | --- |
| **Radar** | every 2 weeks | Which 5 new plugins are actually worth a look for *my* work, plus one wildcard outside it? |
| **Curator** | monthly | Which installed plugins are mainstays, which are quiet-but-valuable, and which are ready to disable? |

The output is evidence, not a scoreboard: real tool-call counts, sessions, last use, size, declared permissions, and a one-line reason. It never installs or uninstalls anything on its own.

## Why this exists

Plugin collections drift. A plugin arrives for one task, stays for a year, and nobody remembers whether it earned its place. Meanwhile the marketplace adds thousands of entries, and "popular" is not the same as "useful for you".

Most tools answer *what is new*. Plugin Gardener also answers:

- Why did I install this?
- Is it a trial that failed, a seasonal tool, or a project dependency?
- Did I use it once and forget it, or is it quietly doing UI work with zero tool calls?
- What should I try next that is adjacent to my work — and what is the one wildcard worth trying?

## What it does

The plugin exposes one tool, `plugin_gardener`, with a small set of actions:

| Action | What it returns |
| --- | --- |
| `survey` | Monthly hygiene report: mainstay / keep / keep-infra / keep-experience / keep-project / watch-new / disable / remove, with evidence and a diff against the previous survey. |
| `discover` | Up to 5 picks: 3 practical, 1 adjacent, 1 wildcard. Each has a why, a risk note, an install command, and a repo link. |
| `digest` | A one-screen summary combining the current survey and discovery. |
| `intent` | Record why a plugin was installed: `trial`, `workflow`, `theme`, `dependency`, `curiosity`, `project`, `season`. |
| `feedback` | `seen`, `not_interested`, `later`, `installed` — so the next cycle does not repeat itself. |
| `passport` | The one-plugin relationship card: role, evidence, intent, risk, decision. |
| `preferences` | Set interests and work areas used by discovery. |
| `setup` | Returns the two schedule prompts and RRULEs. It does **not** create tasks automatically. |
| `help` | Usage. |

### Try it

```text
plugin_gardener action="survey" days=30
plugin_gardener action="discover" days=14 limit=5
plugin_gardener action="intent" package="dsh-media-desk" kind="workflow" note="image generation"
plugin_gardener action="passport" package="billion-context"
plugin_gardener action="preferences" interests=["docs","workflow","memory","ui"] workAreas=["office docs","org charts","travel"]
```

Reports are written to:

```text
~/.dsh/plugin-gardener/reports/latest.md
~/.dsh/plugin-gardener/reports/YYYY-MM-DD-survey.md
~/.dsh/plugin-gardener/reports/YYYY-MM-DD-discover.md
```

State (intents, feedback, seen, last recommendations) is a small JSON file in the same directory. There is no database and no background process.

## Install

After the plugin is listed in the community catalog, install it from **Plugins → Discover** or:

```bash
dsh plugin --profile desktop add dsh-plugin-gardener
```

From a local checkout, use an absolute path:

```bash
dsh plugin --profile desktop add file:/absolute/path/to/dsh-plugin-gardener
```

Then refresh the page and start a new session so the `plugin_gardener` tool appears. The plugin is host-only in `0.1.x`; there is no custom page yet. The report is Markdown and reads well in chat.

## How discovery works

Discovery is deliberately cheap and local:

1. Load the community catalog (gzip cache, 7-day TTL; a failed refresh falls back to the last snapshot).
2. Collapse sub-packages that share one repository, so a suite does not occupy five slots.
3. Exclude installed plugins, `not_interested`, recently snoozed, and recently recommended entries.
4. Score each candidate:
   - **quality** — downloads and stars carry most of the weight; a README and a repo are worth little on their own.
   - **relevance** — category matches your interests, description matches your work areas.
   - **freshness** — new to the catalog this cycle.
   - **risk** — declared capabilities and red lines; `credentials + network` is excluded by default.
5. Pick 3 proven practical plugins, 1 adjacent category, and 1 wildcard from `fun`, `theme`, `ui`, or `voice`.
6. If fewer than 5 pass the quality bar, return fewer. It does not fill the quota with weak picks.

The algorithm does not call an LLM. The agent can explain the result in natural language, but the ranking is deterministic and reproducible.

## How curation works

`survey` reads:

- the active profile's `package.json` and `cordis.patch.yml`;
- installed package metadata and disk size;
- **tool-call names and timestamps** from `session.v4.jsonl.zstd` files;
- the catalog's declared capabilities and red lines.

It does **not** read message bodies, prompts, tool arguments, or file contents. A zero-call plugin is not automatically "unused": themes, UI panels, skills, seasonal tools, and project-bound tools can be quiet and still valuable. The report says which bucket it is in and how confident that judgment is.

Default rules:

- **mainstay** — at least 5 calls or 3 sessions in the window; protected.
- **keep** — at least 1 call; or used within 30 days; or tagged `project` / `season`.
- **keep-infra** — `dshmarket`, `billion-context`, `dsh-context`; zero calls is normal.
- **keep-experience** — UI/theme/fun/notify/voice/docs plugins; a human decides.
- **watch-new** — installed within 14 days, or a trial within 30 days.
- **disable** — no calls in the window, not special, not recently used. Disable first; wait 30 days; then consider uninstall.
- **remove** — already disabled and no calls in 90 days.
- **disabled-used** — disabled but had calls in the last 90 days; keep it visible.

## Schedule

`setup` returns ready-to-use prompts. Create the tasks yourself (or ask the agent to create them with `schedule_create`):

- **Radar** — every Monday 09:00, every two weeks: `plugin_gardener action="discover" days=14 limit=5`.
- **Curator** — the 1st of each month 09:00: `plugin_gardener action="survey" days=30`.

DSH schedules are durable, but the Host must be running to deliver. A missed occurrence collapses to the most recent one; the plugin does not promise exact-time delivery.

## Privacy and safety

- All state and reports live under `~/.dsh/plugin-gardener`.
- The plugin reads local profile metadata and local session **event metadata** only.
- The only network request is the community catalog `https://awesome-dsh-plugin.com/plugins.json` (or your override).
- Nothing is uploaded. There is no telemetry.
- The plugin is read-only with respect to plugins: it never enables, disables, installs, or uninstalls. Install and uninstall remain human actions.
- Capabilities are declared metadata, not a sandbox. A red line is a warning to read, not a verdict.

## Development

```bash
node --check index.js
node --test test/gardener.test.js
```

The test suite covers catalog normalization, suite dedupe, bucket classification, patch parsing, diffing, and recommendation filters. It does not need a live DSH profile.

Layout:

```text
index.js              Host entry: registers the tool inside ctx.effect
lib/paths.js          ~/.dsh paths and profile resolution
lib/store.js          local state and report files
lib/catalog.js        catalog fetch, gzip cache, normalization, dedupe
lib/audit.js          profile + session audit and bucket classification
lib/recommend.js      fingerprint, scoring, 3+1+1 selection
lib/report.js         Markdown reports
lib/tool.js           plugin_gardener schema + actions
```

## Status

`0.1.x` is the host-only MVP. The next layer is a Plugins-page tab for browsing the radar, the trial shelf, and the monthly cleanup — using the same state and reports, not a second data pipeline.

## License

MIT.
