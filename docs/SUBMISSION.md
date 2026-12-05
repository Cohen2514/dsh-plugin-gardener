# Publishing Plugin Gardener

> The marketplace app (`dshmarket`) is a client, not the catalog. Community listings live in the `awesome-dsh-plugin` repository. The catalog is rebuilt from it, and the marketplace picks it up automatically.

## 1. Prepare the repository

1. Replace every `Cohen2514` in `package.json` (`repository`, `homepage`, `bugs`) with your GitHub account. The repository URL must point back to the listing repo.
2. Create a public GitHub repository named `dsh-plugin-gardener`.
3. Push this directory as the repository root.
4. Add the `dsh-plugin` topic to the repository.
5. Wait at least one day after creating the repository — this is a hard listing requirement.
6. Make sure `package.json` has `dsh.bundle.patch` (it does). A package with only `dsh.client` is rejected.

Optional but recommended: publish to npm as `dsh-plugin-gardener`. The package name is currently free. A published package makes one-click install work; a GitHub-only listing still works, but users install from the repository.

```bash
npm publish --access public
```

## 2. Add the listing file

Fork `https://github.com/awesome-dsh-plugin/awesome-dsh-plugin` and add exactly one file:

```text
data/plugins/Cohen2514__dsh-plugin-gardener.yml
```

Example (replace `Cohen2514`):

```yaml
url: https://github.com/Cohen2514/dsh-plugin-gardener
name: Cohen2514/dsh-plugin-gardener
category: market
description:
  en: Remember why each DSH plugin is installed, discover five new ones for your actual work every two weeks, and prune what no longer earns its place.
  zh: 记住每个插件为什么被安装，每两周为你的实际工作发现五个新插件，并修剪不再值得保留的部分。
icon: https://raw.githubusercontent.com/Cohen2514/dsh-plugin-gardener/main/icon.png
```

Notes:

- `description.en` must be one line and end with a period.
- `icon` must be a GitHub-hosted `png`, `jpg`, `jpeg`, or `webp`; SVG is not accepted for the listing icon. The repository itself can keep `icon.svg`.
- `tarball` is optional. If you publish a GitHub Release, you can point to its `.tgz`.
- Do not add more than three listings in one PR.
- The description must match the code. Do not claim a UI, AI ranking, or automatic cleanup that `0.1.x` does not have.

## 3. Open the PR

Use a title like:

```text
Add Plugin Gardener: plugin relationship memory for DSH
```

In the PR body, state:

- what the plugin does (two loops: biweekly discovery, monthly hygiene);
- what is local and what is networked;
- that it never installs or uninstalls;
- that it is host-only in `0.1.x`;
- the DSH versions tested (`0.2.2-rc.5`).

The catalog maintainers usually merge within a day or two, and the marketplace picks up the change automatically. If the listing does not appear, refresh the marketplace index or wait for the next catalog build.

## 4. After listing

- Test a clean install from **Plugins → Discover** on a fresh profile.
- Keep the README and `docs/DETAIL.md` aligned with the shipped behavior.
- If you add a UI page, add 1–8 screenshots under `screenshots.json` in the repository root:

```json
[
  "screenshots/radar.png",
  "screenshots/passport.png"
]
```

- Bump `version`, update `CHANGELOG.md`, and publish a new npm version for fixes.

## 5. Before you submit — checklist

- [ ] `package.json` has no `Cohen2514` placeholders.
- [ ] `dsh.bundle.patch` exists and points to a valid file.
- [ ] `node --check index.js` passes.
- [ ] `npm test` passes.
- [ ] `icon.png` is ≤256 KiB and square.
- [ ] Repository has the `dsh-plugin` topic.
- [ ] Repository is at least one day old.
- [ ] Listing description is one line, accurate, and ends with a period.
- [ ] The plugin does not auto-install or auto-uninstall.
- [ ] The README states the `0.1.x` host-only limitation.
