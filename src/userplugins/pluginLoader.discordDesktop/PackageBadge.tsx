/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { Paragraph } from "@components/Paragraph";
import { openPluginModal } from "@components/settings/tabs/plugins/PluginModal";
import type { ComponentType } from "react";

import Plugins from "~plugins";

export function PackageIcon() {
    return (
        <svg
            className="vc-icon vc-plugins-info-icon"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            aria-hidden
        >
            <path
                d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm-9 5 9 5 9-5m-9 5v8M7.5 5.5l9 5"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}

export function renderPackageBadge(sourceLabel?: string, OriginalAbout?: ComponentType) {
    return (
        <Flex flexDirection="column" gap="12px">
            <Card defaultPadding>
                <Flex gap="8px" alignItems="center" justifyContent="space-between" flexWrap="wrap">
                    <Flex gap="8px" alignItems="center">
                        <PackageIcon />
                        <Paragraph>{sourceLabel ?? "Managed by Plugin Loader"}</Paragraph>
                    </Flex>
                    <Button
                        size="small"
                        variant="secondary"
                        onClick={() => openPluginModal(Plugins.PluginLoader)}
                    >
                        Manage in Plugin Loader
                    </Button>
                </Flex>
            </Card>
            {OriginalAbout && <OriginalAbout />}
        </Flex>
    );
}
