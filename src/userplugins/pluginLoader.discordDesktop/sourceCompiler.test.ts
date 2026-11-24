/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { compileSource, resolveHostImport } from "./sourceCompiler";

const plugin = `import definePlugin from "@utils/types";
import { value } from "./util";
export default definePlugin({ name: "TestPlugin", description: "Test plugin", value });`;

const util = 'export const value = "ok";';

function files(entries: Record<string, string>) {
    return new Map(Object.entries(entries));
}

function evaluate(pkg: ReturnType<typeof compileSource>) {
    const definePlugin = (definition: any) => definition;
    const host = {
        Api: {},
        Components: {},
        Util: {},
        Webpack: { Common: { React: { createElement: () => null } } },
        Types: { __esModule: true, default: definePlugin, OptionType: {} },
    };
    return new Function("host", pkg.renderer)(host);
}

test("resolveHostImport maps Vencord modules", () => {
    assert.equal(resolveHostImport("@api"), "Api");
    assert.equal(resolveHostImport("@api/Settings"), "Api.Settings");
    assert.equal(resolveHostImport("@api/Unknown"), undefined);
    assert.equal(resolveHostImport("@components/Card"), "Components");
    assert.equal(resolveHostImport("@utils/types"), "Types");
    assert.equal(resolveHostImport("@utils/Logger"), "Util");
    assert.equal(resolveHostImport("@shared/debounce"), "Util");
    assert.equal(resolveHostImport("@webpack/common"), "Webpack.Common");
    assert.equal(resolveHostImport("@webpack/patcher"), "Webpack");
    assert.equal(resolveHostImport("react"), "Webpack.Common.React");
    assert.equal(resolveHostImport("left-pad"), undefined);
});

test("compiles the entry with relative imports and host modules", () => {
    const pkg = compileSource(files({ "index.ts": plugin, "util.ts": util }), "local");
    assert.equal(pkg.name, "TestPlugin");
    assert.equal(pkg.description, "Test plugin");
    assert.equal(pkg.version, "local");
    assert.equal(pkg.native, undefined);

    const definition = evaluate(pkg);
    assert.equal(definition.name, "TestPlugin");
    assert.equal(definition.value, "ok");
});

test("rejects unsupported imports and dynamic require", () => {
    assert.throws(
        () =>
            compileSource(
                files({
                    "index.ts": plugin.replace('"./util"', '"left-pad"'),
                    "util.ts": util,
                }),
                "local",
            ),
        /Unsupported import left-pad/,
    );

    assert.throws(
        () =>
            compileSource(
                files({
                    "index.ts": `import definePlugin from "@utils/types";
const name = "./util";
require(name);
export default definePlugin({ name: "TestPlugin", description: "Test plugin" });`,
                    "util.ts": util,
                }),
                "local",
            ),
        /Dynamic require is unsupported/,
    );
});

test("rejects a source without a single entry", () => {
    assert.throws(
        () => compileSource(files({ "a/index.ts": plugin, "b/index.ts": plugin }), "local"),
        /Found multiple plugins: a, b/,
    );
});

test("compiles native helpers with delegated require", () => {
    const pkg = compileSource(
        files({
            "index.ts": `import definePlugin from "@utils/types";
export default definePlugin({ name: "TestPlugin", description: "Test plugin" });`,
            "native.ts": `export function resolve() {
    const spec = "/tmp/addon.node";
    return require(spec);
}`,
        }),
        "local",
    );

    assert.ok(pkg.native);
    const exports = new Function("nativeRequire", pkg.native!)((spec: string) => ({ spec }));
    assert.deepEqual(exports.resolve(), { spec: "/tmp/addon.node" });
});
