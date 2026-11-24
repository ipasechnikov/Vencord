/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as Api from "@api/index";
import * as ExpandableCard from "@components/ExpandableCard";
import * as Heading from "@components/Heading";
import * as Components from "@components/index";
import * as Util from "@utils/index";
import * as NativeUtil from "@utils/native";
import definePlugin, {
    OptionType,
    Plugin,
    PluginNative,
    ReporterTestable,
    StartAt,
} from "@utils/types";
import * as Webpack from "@webpack";
import * as Common from "@webpack/common";
import { showToast } from "@webpack/common";

import Plugins, { ExcludedPlugins, PluginMeta } from "~plugins";

import { renderPackageBadge } from "./PackageBadge";
import type { RendererPackage } from "./packages";

interface InstalledPackage {
    id: string;
    sourceLabel?: string;
    enabledAtStartup: boolean;
    liveToggle: boolean;
    loadError?: string;
    setEnabled(enabled: boolean): boolean;
}

export const installedPackages = new Map<string, InstalledPackage>();

// Equicord's @webpack/common exposes Forms; map the common pieces onto Vencord equivalents.
const Forms = {
    FormTitle: (props: any) =>
        Common.React.createElement((Components as any).Heading, { tag: "h5", ...props }),
    FormText: (props: any) => Common.React.createElement((Components as any).Paragraph, props),
};

// Keep Common live: several of its exports are assigned asynchronously by webpack waitFor.
const CommonHost = new Proxy(Common, {
    get: (target, prop) => (prop === "Forms" ? Forms : Reflect.get(target, prop)),
    has: (target, prop) => prop === "Forms" || Reflect.has(target, prop),
    ownKeys: target => [...Reflect.ownKeys(target).filter(key => key !== "Forms"), "Forms"],
    getOwnPropertyDescriptor(target, prop) {
        if (prop === "Forms")
            return { value: Forms, enumerable: true, configurable: true, writable: false };
        return Reflect.getOwnPropertyDescriptor(target, prop);
    },
});

function loadPlugin(pkg: RendererPackage, enabledAtStartup: boolean, sourceLabel?: string) {
    const metadata = Plugins[pkg.name];
    const plugin: Plugin = new Function("host", pkg.renderer)({
        Api,
        Components: {
            ...Components,
            ...ExpandableCard,
            ...Heading,
            __esModule: true,
            default: Components.ErrorBoundary,
        },
        Util: { ...Util, ...NativeUtil },
        Webpack: { ...Webpack, Common: CommonHost },
        Types: {
            __esModule: true,
            default: definePlugin,
            OptionType: {
                STRING: OptionType.STRING,
                NUMBER: OptionType.NUMBER,
                BIGINT: OptionType.BIGINT,
                BOOLEAN: OptionType.BOOLEAN,
                SELECT: OptionType.SELECT,
                SLIDER: OptionType.SLIDER,
                COMPONENT: OptionType.COMPONENT,
                CUSTOM: OptionType.CUSTOM,
            },
            StartAt: {
                Init: StartAt.Init,
                DOMContentLoaded: StartAt.DOMContentLoaded,
                WebpackReady: StartAt.WebpackReady,
            },
            ReporterTestable: {
                None: ReporterTestable.None,
                Start: ReporterTestable.Start,
                Patches: ReporterTestable.Patches,
                FluxEvents: ReporterTestable.FluxEvents,
            },
        },
    });
    if (plugin?.name !== pkg.name || plugin.required || plugin.dependencies?.length) {
        throw new Error("Expected a plugin matching the package manifest");
    }
    const needsStartupHooks =
        plugin.commands?.length ||
        plugin.onBeforeMessageEdit ||
        plugin.onBeforeMessageSend ||
        plugin.onMessageClick ||
        plugin.chatBarButton ||
        plugin.renderMemberListDecorator ||
        plugin.renderMessageAccessory ||
        plugin.renderMessageDecoration ||
        plugin.messagePopoverButton ||
        plugin.userProfileBadge;
    const requiresRestart =
        Api.PluginManager.pluginRequiresRestart(plugin) ||
        (!enabledAtStartup && !!needsStartupHooks);
    const OriginalAbout = plugin.settingsAboutComponent;
    const validAuthors = Array.isArray(plugin.authors) ? plugin.authors.filter(Boolean) : [];
    return Object.assign(plugin, {
        ...metadata,
        authors: pkg.authors.length || !validAuthors.length ? metadata.authors : validAuthors,
        requiresRestart,
        settingsAboutComponent: () => renderPackageBadge(sourceLabel, OriginalAbout),
    });
}

function setExternalPluginEnabled(name: string, enabled: boolean) {
    const settings = Api.Settings.Settings.plugins[name];
    const external = installedPackages.get(name)!;
    if (settings.enabled === enabled) return true;

    try {
        if (external.loadError) throw new Error(external.loadError);
        const plugin = Plugins[name];
        external.liveToggle = !Api.PluginManager.pluginRequiresRestart(plugin);
        if (!external.liveToggle) {
            settings.enabled = enabled;
            return true;
        }
        const success = enabled
            ? Api.PluginManager.startPlugin(plugin)
            : !plugin.started || Api.PluginManager.stopPlugin(plugin);
        if (!success) throw new Error("Plugin lifecycle callback failed");
        settings.enabled = enabled;
        return true;
    } catch (error) {
        external.loadError = String(error);
        console.error(`[Plugin Loader] Could not toggle ${name}`, error);
        showToast({
            text: `Could not ${enabled ? "enable" : "disable"} ${name}`,
            variant: "critical",
            position: "bottom",
        });
        return false;
    }
}

export let recoveryMode = false;

export function registerPluginPackages() {
    if (!IS_DISCORD_DESKTOP || IS_REPORTER) return;
    const flags = window as typeof window & {
        VencordPluginPackages?: RendererPackage[];
        VencordPluginLoaderRecovery?: boolean;
    };
    recoveryMode = !!flags.VencordPluginLoaderRecovery;
    try {
        registerPackages(flags.VencordPluginPackages ?? []);
    } finally {
        const native = VencordNative.pluginHelpers.PluginLoader as
            | PluginNative<typeof import("./native")>
            | undefined;
        void native?.startupComplete?.();
    }
}

function registerPackages(packages: RendererPackage[]) {
    const ids = new Set<string>();
    const neededApiPlugins = new Set<string>();
    for (const pkg of packages) {
        try {
            if (ids.has(pkg.id)) throw new Error("Duplicate package ID");

            const { name, description } = pkg;
            if (name in Plugins || Object.hasOwn(ExcludedPlugins, name))
                throw new Error("Duplicate plugin name");

            const sourceLabel =
                pkg.sourceKind === "zip"
                    ? "Installed from ZIP"
                    : pkg.sourceKind === "folder"
                      ? "Installed from a local folder"
                      : pkg.sourceKind === "github" || pkg.source?.startsWith("https://github.com/")
                        ? "Installed from GitHub"
                        : undefined;
            const metadata: Plugin = {
                name,
                description,
                authors: pkg.authors.map(author => ({
                    name: author.name,
                    id: BigInt(author.id),
                })),
                enabledByDefault: false,
                started: false,
                settingsAboutComponent: () => renderPackageBadge(sourceLabel),
            };
            Plugins[name] = metadata;
            const settings = Api.Settings.Settings.plugins[name];
            const enabledAtStartup = settings.enabled;
            let loadError: string | undefined;
            try {
                const plugin = loadPlugin(pkg, enabledAtStartup, sourceLabel);
                Plugins[name] = plugin;
                if (plugin.settings) {
                    plugin.settings.pluginName = plugin.name;
                    for (const [key, def] of Object.entries(plugin.settings.def)) {
                        if (def.onChange)
                            Api.Settings.SettingsStore.addChangeListener(
                                `plugins.${plugin.name}.${key}`,
                                def.onChange,
                            );
                    }
                }
                if (enabledAtStartup) {
                    if (plugin.commands?.length) neededApiPlugins.add("CommandsAPI");
                    if (
                        plugin.onBeforeMessageEdit ||
                        plugin.onBeforeMessageSend ||
                        plugin.onMessageClick
                    )
                        neededApiPlugins.add("MessageEventsAPI");
                    if (plugin.chatBarButton) neededApiPlugins.add("ChatInputButtonAPI");
                    if (plugin.renderMemberListDecorator)
                        neededApiPlugins.add("MemberListDecoratorsAPI");
                    if (plugin.renderMessageAccessory)
                        neededApiPlugins.add("MessageAccessoriesAPI");
                    if (plugin.renderMessageDecoration)
                        neededApiPlugins.add("MessageDecorationsAPI");
                    if (plugin.messagePopoverButton) neededApiPlugins.add("MessagePopoverAPI");
                    if (plugin.userProfileBadge) neededApiPlugins.add("BadgeAPI");

                    for (const key of [
                        "onBeforeMessageEdit",
                        "onBeforeMessageSend",
                        "onMessageClick",
                        "renderMemberListDecorator",
                        "renderMessageAccessory",
                        "renderMessageDecoration",
                    ] as const) {
                        plugin[key] &&= plugin[key].bind(plugin) as any;
                    }

                    if (plugin.patches) {
                        for (const patch of plugin.patches) {
                            Api.PluginManager.addPatch(patch, plugin.name);
                        }
                    }
                }
            } catch (error) {
                Plugins[name] = { ...metadata, start: () => false };
                settings.enabled = false;
                loadError = String(error);
                console.error(`[Plugin Loader] Could not load ${pkg.id}`, error);
            }

            const external: InstalledPackage = {
                sourceLabel,
                id: pkg.id,
                liveToggle: !loadError && !Api.PluginManager.pluginRequiresRestart(Plugins[name]),
                enabledAtStartup,
                loadError,
                setEnabled: enabled => setExternalPluginEnabled(name, enabled),
            };
            installedPackages.set(name, external);
            PluginMeta[name] = {
                userPlugin: true,
                folderName: `plugin-loader/${pkg.id}`,
            };
            ids.add(pkg.id);
        } catch (error) {
            console.error(`[Plugin Loader] Could not register ${pkg.id}`, error);
        }
    }

    for (const apiName of neededApiPlugins) {
        const apiPlugin = Plugins[apiName];
        if (!apiPlugin) continue;
        const wasEnabled = Api.PluginManager.isPluginEnabled(apiName);
        apiPlugin.isDependency = true;
        Api.Settings.Settings.plugins[apiName].enabled = true;
        if (!wasEnabled && apiPlugin.patches) {
            for (const patch of apiPlugin.patches) {
                Api.PluginManager.addPatch(patch, apiName);
            }
        }
    }
}
