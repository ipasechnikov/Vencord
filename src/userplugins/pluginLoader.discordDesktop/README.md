# Plugin Loader

Install and manage Vencord plugins without rebuilding Vencord.

Open **Vencord → Plugins → PluginLoader**, choose a ZIP, a local folder, or a GitHub repository URL, review the source, confirm, then restart Discord. Packages are stored as `.vcplugin` files in the `plugin-loader` folder inside Vencord's data directory.

- GitHub installs pin the repository's current commit and record its SHA.
- A repository may hold several plugins. Paste a folder URL such as `https://github.com/owner/repo/tree/main/pluginA` to install one of them; a root URL works only when the repository has a single plugin, otherwise the error lists the folders to choose from.
- ZIP and folder installs use the same source layout, including GitHub's ZIP wrapper directory.
- Sources support an `index.ts` or `index.tsx` entry, local TypeScript modules, an optional `native.ts` or `native/index.ts` helper, and Vencord `@api/*`, `@components/*`, `@utils/*`, and `@webpack/*` imports.
- Plugins with Webpack patches or startup hooks apply after a full restart. Runtime-only plugins toggle without one.
- A native helper runs with the desktop app's privileges. The confirmation dialog calls this out; only install plugins you trust.
- A plugin that throws while loading is disabled, shown with its error, and skipped until fixed or removed.
- Uninstalling removes the package on the next restart and keeps its settings.
- Start Discord with `VENCORD_SKIP_EXTERNAL_PLUGINS=1` to skip package discovery, for example to recover from a broken plugin.

## Recovery

Plugin Loader writes a marker before external plugins run and clears it once startup completes. If Discord exits during that window, the next launch skips external plugins, removes the marker, and shows a notice in the Plugin Loader tab. Restarting Discord then loads them again.

`VENCORD_SKIP_EXTERNAL_PLUGINS=1` always skips external plugins without touching the marker.

## Tests

```sh
pnpm exec tsx --test src/userplugins/pluginLoader.discordDesktop/manifest.test.ts src/userplugins/pluginLoader.discordDesktop/sourceCompiler.test.ts src/userplugins/pluginLoader.discordDesktop/github.test.ts
```
