/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType, StartAt } from "@utils/types";

import { PluginLoaderTab } from "./PluginLoader";
import { registerPluginPackages } from "./register";

const settings = definePluginSettings({
    loader: {
        type: OptionType.COMPONENT,
        component: PluginLoaderTab,
    },
});

export default definePlugin({
    name: "PluginLoader",
    description: "Load and manage external plugin packages.",
    authors: [{ name: "Ilia Pasechnikov", id: 0n }],
    enabledByDefault: true,
    requiresRestart: true,
    settings,
    startAt: StartAt.Init,
    start: registerPluginPackages,
});
