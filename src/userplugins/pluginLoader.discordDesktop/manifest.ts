/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface RendererPackage {
    formatVersion: 1;
    id: string;
    version: string;
    name: string;
    description: string;
    authors: { name: string; id: string }[];
    renderer: string;
    native?: string;
    source?: string;
    sourceKind?: "zip" | "folder" | "github";
    fileName?: string;
}

export function parsePackage(value: any): RendererPackage {
    if (
        value?.formatVersion !== 1 ||
        typeof value.id !== "string" ||
        !/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(value.id) ||
        typeof value.version !== "string" ||
        !value.version ||
        typeof value.name !== "string" ||
        !/^[A-Za-z][A-Za-z0-9]*$/.test(value.name) ||
        typeof value.description !== "string" ||
        !Array.isArray(value.authors) ||
        !value.authors.every(
            (author: any) =>
                typeof author?.name === "string" &&
                typeof author.id === "string" &&
                /^\d+$/.test(author.id),
        ) ||
        typeof value.renderer !== "string" ||
        (value.native !== undefined && typeof value.native !== "string")
    ) {
        throw new Error("Expected a version 1 plugin package");
    }
    return value as RendererPackage;
}
