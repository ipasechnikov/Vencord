/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { posix } from "path";
import ts from "typescript";

import type { RendererPackage } from "./manifest";

const apiExports = new Set([
    "Badges",
    "ChatButtons",
    "Commands",
    "ContextMenu",
    "DataStore",
    "MemberListDecorators",
    "MessageAccessories",
    "MessageDecorations",
    "MessageEvents",
    "MessagePopover",
    "MessageUpdater",
    "Notices",
    "Notifications",
    "PluginManager",
    "ServerList",
    "Settings",
    "Styles",
    "Themes",
    "UserSettings",
]);

export function resolveHostImport(spec: string): string | undefined {
    if (spec === "@api" || spec === "@api/index") return "Api";
    if (spec.startsWith("@api/")) {
        const sub = spec.slice("@api/".length);
        return apiExports.has(sub) ? `Api.${sub}` : undefined;
    }
    if (spec === "@components" || spec.startsWith("@components/")) return "Components";
    if (spec === "@utils/types") return "Types";
    if (
        spec === "@utils" ||
        spec.startsWith("@utils/") ||
        spec === "@shared/debounce" ||
        spec === "@shared/onceDefined"
    )
        return "Util";
    if (spec === "@webpack/common") return "Webpack.Common";
    if (spec === "@webpack" || spec === "@webpack/index" || spec === "@webpack/patcher")
        return "Webpack";
    if (spec === "react") return "Webpack.Common.React";
}

export function compileSource(files: Map<string, string>, version: string): RendererPackage {
    const entries = [...files.keys()]
        .filter(
            name =>
                /(?:^|\/)index\.tsx?$/.test(name) && !/(?:^|\/)native\/index\.tsx?$/.test(name),
        )
        .sort((a, b) => a.split("/").length - b.split("/").length);
    const entry = entries[0];
    if (!entry) throw new Error("Select source with a plugin index.ts or index.tsx entry");
    if (entry.split("/").length === entries[1]?.split("/").length) {
        const depth = entry.split("/").length;
        const candidates = entries
            .filter(candidate => candidate.split("/").length === depth)
            .map(candidate => posix.basename(posix.dirname(candidate)));
        throw new Error(
            `Found multiple plugins: ${candidates.join(", ")}. Use a subfolder URL such as /tree/<branch>/<folder>`,
        );
    }
    const root = posix.dirname(entry);
    const nativeEntry = [posix.join(root, "native.ts"), posix.join(root, "native/index.ts")].find(
        name => files.has(name),
    );

    const syntax = ts.createSourceFile(entry, files.get(entry)!, ts.ScriptTarget.Latest, true);
    const exported = syntax.statements.find(ts.isExportAssignment)?.expression;
    const definition =
        exported && ts.isCallExpression(exported) ? exported.arguments[0] : undefined;
    if (!definition || !ts.isObjectLiteralExpression(definition))
        throw new Error("Expected export default definePlugin({...})");
    function field(key: string) {
        const property =
            definition &&
            ts.isObjectLiteralExpression(definition) &&
            definition.properties.find(
                p => ts.isPropertyAssignment(p) && p.name.getText(syntax) === key,
            );
        return property &&
            ts.isPropertyAssignment(property) &&
            ts.isStringLiteralLike(property.initializer)
            ? property.initializer.text
            : "";
    }
    const name = field("name");
    const description = field("description");
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name) || !description)
        throw new Error("Plugin name and description must be string literals");

    function bundle(entryFile: string, isNative: boolean) {
        const modules = new Map<string, string>();
        function compile(file: string) {
            if (modules.has(file)) return;
            const output = ts.transpileModule(files.get(file)!, {
                fileName: file,
                reportDiagnostics: true,
                compilerOptions: {
                    target: ts.ScriptTarget.ES2022,
                    module: ts.ModuleKind.CommonJS,
                    jsx: ts.JsxEmit.React,
                    jsxFactory: "host.Webpack.Common.React.createElement",
                    jsxFragmentFactory: "host.Webpack.Common.React.Fragment",
                    esModuleInterop: true,
                },
            });
            const error = output.diagnostics?.find(
                d => d.category === ts.DiagnosticCategory.Error,
            );
            if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
            const dependencies: Record<string, string> = Object.create(null);
            modules.set(file, "");
            const emitted = ts.createSourceFile(
                file + ".js",
                output.outputText,
                ts.ScriptTarget.Latest,
                true,
                ts.ScriptKind.JS,
            );
            function visit(node: ts.Node) {
                if (
                    ts.isCallExpression(node) &&
                    ts.isIdentifier(node.expression) &&
                    node.expression.text === "require"
                ) {
                    const arg = node.arguments[0];
                    if (!arg || !ts.isStringLiteral(arg)) {
                        if (!isNative) throw new Error("Dynamic require is unsupported");
                    } else {
                        const spec = arg.text;
                        const hostTarget = !isNative ? resolveHostImport(spec) : undefined;
                        if (hostTarget) {
                            dependencies[spec] = hostTarget;
                        } else if (spec.startsWith(".")) {
                            const base = posix.join(posix.dirname(file), spec);
                            const target = [
                                base,
                                base + ".ts",
                                base + ".tsx",
                                base + "/index.ts",
                                base + "/index.tsx",
                            ].find(
                                path =>
                                    (root === "." || path.startsWith(root + "/")) &&
                                    files.has(path),
                            );
                            if (!target) throw new Error(`Missing source module ${spec}`);
                            dependencies[spec] = target;
                            compile(target);
                        } else if (!isNative) {
                            throw new Error(`Unsupported import ${spec}`);
                        }
                    }
                }
                ts.forEachChild(node, visit);
            }
            visit(emitted);
            modules.set(
                file,
                `[function(module, exports, require) {\n${output.outputText}\n}, ${JSON.stringify(dependencies)}]`,
            );
        }
        compile(entryFile);

        return `
            const modules = new Map([${[...modules].map(([file, compiled]) => `[${JSON.stringify(file)}, ${compiled}]`).join(",")}]);
            const cache = new Map();
            function load(file) {
                if (cache.has(file)) return cache.get(file).exports;
                const [run, deps] = modules.get(file);
                const module = { exports: {} };
                cache.set(file, module);
                run(module, module.exports, spec => {
                    if (Object.hasOwn(deps, spec)) {
                        const target = deps[spec];
                        return modules.has(target) ? load(target) : target.split(".").reduce((obj, key) => obj[key], host);
                    }
                    ${isNative ? "return nativeRequire(spec);" : 'throw new Error("Unsupported import " + spec);'}
                });
                return module.exports;
            }
            return load(${JSON.stringify(entryFile)})${isNative ? "" : ".default"};`;
    }

    return {
        formatVersion: 1,
        id: `source.${name.toLowerCase()}`,
        version,
        name,
        description,
        authors: [],
        renderer: bundle(entry, false),
        native: nativeEntry ? bundle(nativeEntry, true) : undefined,
    };
}
