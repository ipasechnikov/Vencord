/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DATA_DIR } from "@main/utils/constants";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

import { parsePackage, RendererPackage } from "./manifest";

export type { RendererPackage } from "./manifest";

export const packagesDir = join(DATA_DIR, "plugin-loader");
const markerPath = join(packagesDir, ".startup-in-progress");

let recovering = false;

/**
 * Marks external plugin startup as in progress. Returns true when the previous
 * startup never finished, in which case external plugins are skipped this launch.
 */
export function beginStartup(): boolean {
    try {
        if (existsSync(markerPath)) {
            recovering = true;
            return true;
        }
        mkdirSync(packagesDir, { recursive: true });
        writeFileSync(markerPath, String(Date.now()));
    } catch (error) {
        console.error("[Plugin Loader] Could not write the startup marker", error);
    }
    return false;
}

export function completeStartup() {
    try {
        rmSync(markerPath, { force: true });
    } catch (error) {
        console.error("[Plugin Loader] Could not clear the startup marker", error);
    }
}

export function readPluginPackages(ignoreRecovery = false): RendererPackage[] {
    if (!ignoreRecovery && (recovering || process.env.VENCORD_SKIP_EXTERNAL_PLUGINS === "1"))
        return [];

    const packages: RendererPackage[] = [];
    try {
        for (const file of readdirSync(packagesDir, { withFileTypes: true }).sort((a, b) =>
            a.name.localeCompare(b.name),
        )) {
            if (!file.isFile() || !file.name.endsWith(".vcplugin")) continue;
            try {
                packages.push({
                    ...parsePackage(JSON.parse(readFileSync(join(packagesDir, file.name), "utf8"))),
                    fileName: file.name,
                });
            } catch (error) {
                console.error(`[Plugin Loader] Could not read ${file.name}`, error);
            }
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT")
            console.error("[Plugin Loader] Could not read the package directory", error);
    }
    return packages;
}
