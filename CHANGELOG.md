# Changelog

## 0.1.2

- Use the stored evidence string when rendering serialized reports, so the gardener does not describe itself as a heavily used plugin.

## 0.1.1

- Disabled theme/UI plugins are no longer classified as removable just because they have no tool calls.
- The gardener no longer counts its own tool call as usage.

## 0.1.0

- First host-only release.
- `plugin_gardener` tool with `survey`, `discover`, `digest`, `intent`, `feedback`, `passport`, `preferences`, `setup`, and `help`.
- Local plugin passport under `~/.dsh/plugin-gardener`.
- Monthly hygiene buckets, tool-call evidence, multi-frame zstd session reading, and a diff against the previous survey.
- Biweekly discovery with 3 practical + 1 adjacent + 1 wildcard, quality gates, risk filters, and a "why not" list.
- Community catalog gzip cache with a 7-day TTL and a graceful fallback.
- Chinese and English UI metadata; no custom page yet.
