/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface GitHubSource {
    repo: string;
    ref?: string;
    subpath?: string;
}

const name = /^[\w.-]+$/;

export function parseGitHubUrl(input: string): GitHubSource {
    let url: URL;
    try {
        url = new URL(input.trim());
    } catch {
        throw new Error("Enter a GitHub repository URL");
    }
    if (url.origin !== "https://github.com" || url.username || url.password)
        throw new Error("Enter a GitHub repository URL");

    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length < 2) throw new Error("Enter a GitHub repository URL");

    const [owner, rawRepo, ...rest] = segments;
    const repoName = rawRepo.replace(/\.git$/, "");
    if (!name.test(owner) || !name.test(repoName)) throw new Error("Enter a GitHub repository URL");

    const repo = `${owner}/${repoName}`;
    if (!rest.length) return { repo };

    if (rest[0] !== "tree" || !rest[1] || !name.test(rest[1]))
        throw new Error("Enter a branch, tag, or commit in the URL");

    const subpath = rest.slice(2);
    if (!subpath.length) return { repo, ref: rest[1] };
    if (subpath.some(part => !name.test(part) || part === "." || part === ".."))
        throw new Error("Invalid plugin folder in the URL");

    return { repo, ref: rest[1], subpath: subpath.join("/") };
}

/**
 * Keeps only the files under `subpath` in a GitHub ZIP archive, whose contents
 * are prefixed with a `repository-commit` folder.
 */
export function selectSubpath(files: Map<string, string>, subpath: string): Map<string, string> {
    const first = files.keys().next().value;
    if (!first) return files;

    const prefix = `${first.split("/")[0]}/${subpath}/`;
    const selected = new Map([...files].filter(([file]) => file.startsWith(prefix)));
    if (!selected.size)
        throw new Error(`Plugin folder "${subpath}" was not found in the repository`);
    return selected;
}
