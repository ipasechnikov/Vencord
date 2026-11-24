/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DATA_DIR } from "@main/utils/constants";
import { IpcEvents } from "@shared/IpcEvents";
import { dialog, ipcMain } from "electron";
import { strFromU8, unzipSync } from "fflate";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { join, posix } from "path";

import PluginNatives from "~pluginNatives";

import { parseGitHubUrl, selectSubpath } from "./github";
import { beginStartup, completeStartup, packagesDir, readPluginPackages } from "./packages";
import { compileSource } from "./sourceCompiler";

if (IS_DISCORD_DESKTOP) {
    process.nextTick(() => {
        const recovering = beginStartup();
        const externalIpcMappings: Record<string, Record<string, string>> = {};
        const seenIds = new Set<string>();
        for (const pkg of readPluginPackages()) {
            if (seenIds.has(pkg.id)) continue;
            seenIds.add(pkg.id);
            if (!pkg.native) continue;
            try {
                if (pkg.name in PluginNatives || Object.hasOwn(externalIpcMappings, pkg.name)) {
                    throw new Error(`Duplicate native plugin name ${pkg.name}`);
                }
                const exports = new Function("nativeRequire", pkg.native)((spec: string) =>
                    spec === "@main/utils/constants" ? { DATA_DIR } : require(spec),
                );
                const mappings: Record<string, string> = {};
                for (const [methodName, method] of Object.entries(exports ?? {})) {
                    if (typeof method !== "function") continue;
                    const key = `VencordPluginNative_${pkg.name}_${methodName}`;
                    ipcMain.handle(key, method as Parameters<typeof ipcMain.handle>[1]);
                    mappings[methodName] = key;
                }
                if (Object.keys(mappings).length) externalIpcMappings[pkg.name] = mappings;
            } catch (error) {
                console.error(`[Plugin Loader] Could not load native helper for ${pkg.id}`, error);
            }
        }

        const [originalMapListener] = ipcMain.listeners(IpcEvents.GET_PLUGIN_IPC_METHOD_MAP) as ((
            event: Electron.IpcMainEvent,
        ) => void)[];
        if (originalMapListener) {
            ipcMain.removeListener(IpcEvents.GET_PLUGIN_IPC_METHOD_MAP, originalMapListener);
            ipcMain.on(IpcEvents.GET_PLUGIN_IPC_METHOD_MAP, event => {
                const holder = Object.defineProperty(Object.create(event), "returnValue", {
                    value: undefined,
                    writable: true,
                    configurable: true,
                });
                originalMapListener(holder);
                event.returnValue = { ...holder.returnValue, ...externalIpcMappings };
            });
        }

        const [originalRendererListener] = ipcMain.listeners(
            IpcEvents.PRELOAD_GET_RENDERER_JS,
        ) as ((event: Electron.IpcMainEvent) => void)[];
        if (originalRendererListener) {
            ipcMain.removeListener(IpcEvents.PRELOAD_GET_RENDERER_JS, originalRendererListener);
            ipcMain.on(IpcEvents.PRELOAD_GET_RENDERER_JS, event => {
                const holder = Object.defineProperty(Object.create(event), "returnValue", {
                    value: undefined,
                    writable: true,
                    configurable: true,
                });
                originalRendererListener(holder);
                const rendererPackages = readPluginPackages().map(
                    ({ native: _native, ...pkg }) => pkg,
                );
                event.returnValue = `window.VencordPluginLoaderRecovery=${recovering};\nwindow.VencordPluginPackages=${JSON.stringify(rendererPackages)};\n${holder.returnValue}`;
            });
        }
    });
}

export function startupComplete() {
    completeStartup();
}

const limit = 8 * 1024 * 1024;
const sourceFile = /\.(?:tsx?|jsx?)$/;

async function download(url: string, limitBytes: number) {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!response.ok || !response.body) throw new Error(`GitHub returned HTTP ${response.status}`);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) return Buffer.concat(chunks, bytes);
            bytes += value.byteLength;
            if (bytes > limitBytes) throw new Error("GitHub download is too large");
            chunks.push(value);
        }
    } finally {
        await reader.cancel();
    }
}

function readSourceZip(bytes: Uint8Array) {
    let expanded = 0;
    let count = 0;
    const entries = unzipSync(bytes, {
        filter: ({ name, originalSize }) => {
            if (++count > 5000) throw new Error("ZIP contains too many files");
            if (!sourceFile.test(name)) return false;
            expanded += originalSize;
            if (expanded > limit) throw new Error("ZIP source is too large");
            return (
                !name.split("/").some(part => part === ".." || part.startsWith(".")) &&
                !name.includes("\\") &&
                !name.includes(":") &&
                !name.startsWith("/")
            );
        },
    });
    return new Map(Object.entries(entries).map(([name, contents]) => [name, strFromU8(contents)]));
}

async function readFolder(directory: string) {
    const files = new Map<string, string>();
    let bytes = 0;
    let count = 0;
    async function visit(prefix: string) {
        for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
            if (++count > 5000) throw new Error("Folder contains too many files");
            if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
            const name = posix.join(prefix, entry.name);
            if (entry.isDirectory()) await visit(name);
            if (!entry.isFile() || !sourceFile.test(name)) continue;
            bytes += (await stat(join(directory, name))).size;
            if (bytes > limit) throw new Error("Folder source is too large");
            files.set(name, await readFile(join(directory, name), "utf8"));
        }
    }
    await visit("");
    return files;
}

function validateInstallerSender(event: Electron.IpcMainInvokeEvent) {
    if (
        event.senderFrame !== event.sender.mainFrame ||
        new URL(event.senderFrame.url).origin !== "https://discord.com"
    )
        throw new Error("Plugin installation is available only from the Discord settings window");
}

export async function uninstallSource(event: Electron.IpcMainInvokeEvent, name: string) {
    validateInstallerSender(event);
    const pkg = readPluginPackages(true).find(pkg => pkg.name === name);
    if (!pkg?.fileName) throw new Error("The plugin package could not be found");

    const { response } = await dialog.showMessageBox({
        type: "warning",
        buttons: ["Cancel", "Uninstall"],
        defaultId: 0,
        cancelId: 0,
        message: `Uninstall ${pkg.name}?`,
        detail: "Discord will remove the plugin at the next restart. Its settings will be kept.",
    });
    if (response !== 1) return false;

    await rm(join(packagesDir, pkg.fileName));
    return true;
}

export async function installSource(
    event: Electron.IpcMainInvokeEvent,
    kind: string,
    input: string,
) {
    validateInstallerSender(event);

    let source: string;
    let version = "local";
    let files: Map<string, string>;
    if (kind === "github") {
        const target = parseGitHubUrl(input);
        const commit = JSON.parse(
            (
                await download(
                    `https://api.github.com/repos/${target.repo}/commits/${encodeURIComponent(target.ref ?? "HEAD")}`,
                    1024 * 1024,
                )
            ).toString(),
        );
        if (typeof commit.sha !== "string" || !/^[a-f0-9]{40}$/.test(commit.sha))
            throw new Error("GitHub did not return a commit");
        version = commit.sha;
        source = `https://github.com/${target.repo}/tree/${version}${target.subpath ? `/${target.subpath}` : ""}`;
        files = readSourceZip(
            await download(`https://codeload.github.com/${target.repo}/zip/${version}`, limit),
        );
        if (target.subpath) files = selectSubpath(files, target.subpath);
    } else if (kind === "zip" || kind === "folder") {
        const selection = await dialog.showOpenDialog({
            properties: [kind === "zip" ? "openFile" : "openDirectory"],
            filters: kind === "zip" ? [{ name: "ZIP archives", extensions: ["zip"] }] : undefined,
        });
        if (selection.canceled) return;
        [source] = selection.filePaths;
        if (kind === "zip" && (await stat(source)).size > limit)
            throw new Error("ZIP is too large");
        files = kind === "zip" ? readSourceZip(await readFile(source)) : await readFolder(source);
    } else {
        throw new Error("Unsupported source type");
    }

    const pkg = compileSource(files, version);
    const existing = readPluginPackages(true).find(other => other.name === pkg.name);
    const privilegeWarning = pkg.native
        ? "This plugin includes a native helper that runs with full system privileges in the Discord desktop main process. Only install it if you trust the author and source."
        : "Only install plugins from sources you trust. This plugin can run code inside Discord.";
    const { response } = await dialog.showMessageBox({
        type: "warning",
        buttons: ["Cancel", existing ? "Replace" : "Install"],
        defaultId: 0,
        cancelId: 0,
        message: `${existing ? "Replace" : "Install"} ${pkg.name}?`,
        detail: `${pkg.description}\n\n${source}\n\n${privilegeWarning}`,
    });
    if (response !== 1) return;

    const directory = packagesDir;
    await mkdir(directory, { recursive: true });
    pkg.source = source;
    pkg.sourceKind = kind;
    pkg.id = existing?.id ?? pkg.id;
    const destination = join(directory, existing?.fileName ?? `${pkg.name}.vcplugin`);
    const staged = destination + ".tmp";
    await writeFile(staged, JSON.stringify(pkg), { flag: "wx" });
    try {
        await rename(staged, destination);
    } finally {
        await rm(staged, { force: true });
    }
    return { name: pkg.name, description: pkg.description, replaced: !!existing };
}
