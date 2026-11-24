/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { CogWheel, DeleteIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { AddonCard } from "@components/settings/AddonCard";
import { openPluginModal } from "@components/settings/tabs/plugins/PluginModal";
import { relaunch } from "@utils/native";
import { PluginNative } from "@utils/types";
import { Select, TextInput, Tooltip, useReducer, useState } from "@webpack/common";

import Plugins from "~plugins";

import { PackageIcon } from "./PackageBadge";
import { installedPackages, recoveryMode } from "./register";

const sources = [
    { label: "ZIP file", value: "zip" },
    { label: "Local folder", value: "folder" },
    { label: "GitHub repository", value: "github" },
] as const;

type PendingInstall = NonNullable<Awaited<ReturnType<typeof import("./native").installSource>>>;
const pendingInstalls = new Map<string, PendingInstall>();
const pendingUninstalls = new Set<string>();

function UninstallButton({
    name,
    disabled,
    onClick,
}: {
    name: string;
    disabled: boolean;
    onClick: () => void;
}) {
    const label = `Uninstall ${name}`;
    return (
        <Tooltip text={label}>
            {props => (
                <button
                    {...props}
                    type="button"
                    className="vc-plugins-info-button vc-plugin-loader-uninstall"
                    aria-label={label}
                    disabled={disabled}
                    onClick={onClick}
                >
                    <DeleteIcon aria-hidden />
                </button>
            )}
        </Tooltip>
    );
}

function RestartNotice({ message }: { message: string }) {
    return (
        <Card variant="warning" defaultPadding>
            <Flex gap="8px" alignItems="center" justifyContent="space-between" flexWrap="wrap">
                <Paragraph>{message}</Paragraph>
                <Button size="small" onClick={relaunch}>
                    Restart
                </Button>
            </Flex>
        </Card>
    );
}

export function PluginLoaderTab() {
    const settings = useSettings();
    const [, refresh] = useReducer(value => value + 1, 0);
    const entries = [...installedPackages];
    const [url, setUrl] = useState("");
    const [kind, setKind] = useState<(typeof sources)[number]["value"]>("zip");
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState("");
    const native = VencordNative.pluginHelpers.PluginLoader as PluginNative<
        typeof import("./native")
    >;

    async function install(kind: "zip" | "folder" | "github") {
        setBusy(true);
        setStatus("");
        try {
            const installed = await native.installSource(kind, url.trim());
            if (installed) {
                pendingUninstalls.delete(installed.name);
                pendingInstalls.set(installed.name, installed);
            }
        } catch (error) {
            setStatus(String(error));
        } finally {
            setBusy(false);
        }
    }

    async function uninstall(name: string) {
        setBusy(true);
        setStatus("");
        try {
            if (await native.uninstallSource(name)) {
                pendingInstalls.delete(name);
                if (installedPackages.has(name)) pendingUninstalls.add(name);
            }
        } catch (error) {
            setStatus(String(error));
        } finally {
            setBusy(false);
        }
    }

    return (
        <div>
            {recoveryMode && (
                <Card variant="warning" defaultPadding>
                    <Flex
                        gap="8px"
                        alignItems="center"
                        justifyContent="space-between"
                        flexWrap="wrap"
                        style={{ marginBottom: 16 }}
                    >
                        <Paragraph>
                            External plugins were skipped because the previous startup did not
                            finish. Restart Discord to retry.
                        </Paragraph>
                        <Button size="small" onClick={relaunch}>
                            Restart
                        </Button>
                    </Flex>
                </Card>
            )}
            {native && (
                <Flex flexDirection="column" gap="8px" style={{ marginBottom: 16 }}>
                    <Heading tag="h3">Install a plugin</Heading>
                    <Paragraph>
                        Choose a ZIP or folder containing Vencord plugin source, or paste a GitHub
                        repository URL. Review the source before confirming. The plugin appears
                        below right away and loads after Discord restarts.
                    </Paragraph>
                    <Paragraph>Install from</Paragraph>
                    <Flex alignItems="center" flexWrap="wrap" gap="8px">
                        <div role="group" aria-label="Plugin source" style={{ flex: "1 1 180px" }}>
                            <Select
                                options={[...sources]}
                                isSelected={value => value === kind}
                                serialize={value => value}
                                select={setKind}
                                isDisabled={busy}
                            />
                        </div>
                        <Button
                            size="small"
                            disabled={busy || (kind === "github" && !url.trim())}
                            onClick={() => install(kind)}
                        >
                            {kind === "github"
                                ? "Install plugin"
                                : kind === "zip"
                                  ? "Choose ZIP…"
                                  : "Choose folder…"}
                        </Button>
                    </Flex>
                    {kind === "github" && (
                        <TextInput
                            aria-label="GitHub repository URL"
                            value={url}
                            onChange={setUrl}
                            placeholder="https://github.com/owner/repository"
                            disabled={busy}
                        />
                    )}
                    {(busy || status) && (
                        <div role="status">{busy ? "Preparing plugin…" : status}</div>
                    )}
                </Flex>
            )}
            <Flex flexDirection="column" gap="8px">
                <Heading tag="h3">Installed plugins</Heading>
                {entries.length === 0 && pendingInstalls.size === 0 && (
                    <Paragraph>No plugins installed through Plugin Loader.</Paragraph>
                )}
                {[...pendingInstalls.values()]
                    .filter(({ name }) => !installedPackages.has(name))
                    .map(({ name, description, replaced }) => (
                        <AddonCard
                            key={name}
                            name={name}
                            description={description}
                            enabled={Boolean(settings.plugins[name]?.enabled)}
                            setEnabled={value => {
                                settings.plugins[name] = {
                                    ...settings.plugins[name],
                                    enabled: value,
                                };
                                refresh();
                            }}
                            infoButton={
                                native && (
                                    <UninstallButton
                                        name={name}
                                        disabled={busy}
                                        onClick={() => uninstall(name)}
                                    />
                                )
                            }
                            footer={
                                <RestartNotice
                                    message={
                                        replaced
                                            ? "Restart Discord to apply this update."
                                            : "Restart Discord to load this plugin."
                                    }
                                />
                            }
                        />
                    ))}
                {entries.map(
                    ([
                        name,
                        { id, sourceLabel, enabledAtStartup, liveToggle, loadError, setEnabled },
                    ]) => {
                        const { enabled } = settings.plugins[name];
                        const uninstallPending = pendingUninstalls.has(name);

                        return (
                            <AddonCard
                                key={id}
                                name={name}
                                description={Plugins[name].description}
                                enabled={enabled}
                                setEnabled={value => {
                                    setEnabled(value);
                                    refresh();
                                }}
                                infoButton={
                                    <>
                                        {native && !uninstallPending && (
                                            <UninstallButton
                                                name={name}
                                                disabled={busy}
                                                onClick={() => uninstall(name)}
                                            />
                                        )}
                                        <Tooltip text={`Open ${name} settings`}>
                                            {props => (
                                                <button
                                                    {...props}
                                                    type="button"
                                                    aria-label={`Open ${name} settings`}
                                                    className="vc-plugins-info-button"
                                                    onClick={() => openPluginModal(Plugins[name])}
                                                >
                                                    <CogWheel
                                                        className="vc-plugins-info-icon"
                                                        aria-hidden
                                                    />
                                                </button>
                                            )}
                                        </Tooltip>
                                    </>
                                }
                                footer={
                                    <Flex flexDirection="column" gap="8px">
                                        {sourceLabel && (
                                            <Flex gap="6px" alignItems="center">
                                                <PackageIcon />
                                                <Paragraph>{sourceLabel}</Paragraph>
                                            </Flex>
                                        )}
                                        {loadError && (
                                            <Paragraph>Startup failed. {loadError}</Paragraph>
                                        )}
                                        {uninstallPending ? (
                                            <RestartNotice message="Restart Discord to finish uninstalling this plugin." />
                                        ) : (
                                            (pendingInstalls.has(name) ||
                                                (!liveToggle && enabled !== enabledAtStartup)) && (
                                                <RestartNotice
                                                    message={
                                                        pendingInstalls.has(name)
                                                            ? "Restart Discord to apply this update."
                                                            : "Restart Discord to apply this change."
                                                    }
                                                />
                                            )
                                        )}
                                    </Flex>
                                }
                            />
                        );
                    },
                )}
            </Flex>
        </div>
    );
}
