/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { parseGitHubUrl, selectSubpath } from "./github";

test("parses a repository root URL", () => {
    assert.deepEqual(parseGitHubUrl("https://github.com/owner/repo"), { repo: "owner/repo" });
    assert.deepEqual(parseGitHubUrl("https://github.com/owner/repo.git/"), {
        repo: "owner/repo",
    });
});

test("parses a subfolder URL", () => {
    assert.deepEqual(parseGitHubUrl("https://github.com/owner/repo/tree/main/pluginA"), {
        repo: "owner/repo",
        ref: "main",
        subpath: "pluginA",
    });
    assert.deepEqual(parseGitHubUrl("https://github.com/owner/repo/tree/v1/packages/pluginA/"), {
        repo: "owner/repo",
        ref: "v1",
        subpath: "packages/pluginA",
    });
    assert.deepEqual(parseGitHubUrl("https://github.com/owner/repo/tree/main"), {
        repo: "owner/repo",
        ref: "main",
    });
});

test("rejects unsupported URLs", () => {
    assert.throws(() => parseGitHubUrl("not a url"), /Enter a GitHub repository URL/);
    assert.throws(() => parseGitHubUrl("https://gitlab.com/owner/repo"), /GitHub repository/);
    assert.throws(() => parseGitHubUrl("https://github.com/owner/repo/blob/main/index.ts"));
    assert.throws(() => parseGitHubUrl("https://github.com/owner/repo/tree/../pluginA"));
    assert.throws(() => parseGitHubUrl("https://github.com/owner/repo/tree/main/%2E%2E"));
});

test("selectSubpath keeps only the plugin folder and strips nothing", () => {
    const files = new Map([
        ["repo-sha/pluginA/index.ts", "a"],
        ["repo-sha/pluginA/util.ts", "b"],
        ["repo-sha/pluginB/index.ts", "c"],
    ]);

    const selected = selectSubpath(files, "pluginA");
    assert.deepEqual(
        [...selected.keys()],
        ["repo-sha/pluginA/index.ts", "repo-sha/pluginA/util.ts"],
    );
});

test("selectSubpath rejects a missing folder", () => {
    const files = new Map([["repo-sha/pluginA/index.ts", "a"]]);
    assert.throws(() => selectSubpath(files, "pluginB"), /was not found in the repository/);
});
