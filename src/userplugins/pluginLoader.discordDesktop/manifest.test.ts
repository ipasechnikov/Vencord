/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { parsePackage } from "./manifest";

const base = {
    formatVersion: 1 as const,
    id: "iliap.test-plugin",
    version: "1",
    name: "Test",
    description: "Test plugin",
    authors: [],
    renderer: "",
};

test("parsePackage accepts a minimal package", () => {
    assert.equal(parsePackage(base).name, "Test");
});

test("parsePackage accepts an optional native helper", () => {
    assert.equal(
        parsePackage({ ...base, native: "module.exports = {};" }).native,
        "module.exports = {};",
    );
});

test("parsePackage rejects invalid fields", () => {
    assert.throws(() => parsePackage({ ...base, formatVersion: 2 }));
    assert.throws(() => parsePackage({ ...base, id: "Invalid" }));
    assert.throws(() => parsePackage({ ...base, name: "1Invalid" }));
    assert.throws(() => parsePackage({ ...base, native: 1 }));
    assert.throws(() => parsePackage({ ...base, authors: [{ name: "A", id: 1 }] }));
    assert.throws(() => parsePackage({ ...base, renderer: null }));
});
