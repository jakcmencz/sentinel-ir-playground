// Bundles the playground into public/ (the GitLab Pages artifact).
import { build } from "esbuild";
import { cp, mkdir, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, "public");
const irDir = path.dirname(require.resolve("sentinel-ir/package.json"));
// web-tree-sitter's "exports" hides package.json; its CJS entry sits in the package root.
const wtsDir = path.dirname(require.resolve("web-tree-sitter", { paths: [irDir] }));
const irVersion = require("sentinel-ir/package.json").version;
const empty = path.join(root, "scripts", "shims", "empty.js");

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, "wasm"), { recursive: true });
await mkdir(path.join(out, "licenses"), { recursive: true });

for (const entry of ["app.js", "worker.js"]) await build({
    entryPoints: [path.join(root, "src", entry)],
    outfile: path.join(out, entry),
    bundle: true,
    minify: true,
    platform: "browser",
    format: "iife",
    target: ["es2020"],
    logLevel: "warning",
    // fs/module are used only when web-tree-sitter runs under Node.
    alias: {
        path: path.join(root, "scripts", "shims", "path.js"),
        fs: empty,
        "fs/promises": empty,
        module: empty
    },
    // sentinel-ir loads grammars from path.join(__dirname, "..", "wasm", f);
    // "." makes that the page-relative "wasm/f", so any Pages subpath works.
    define: {
        __dirname: JSON.stringify("."),
        SENTINEL_IR_VERSION: JSON.stringify(irVersion)
    }
});

for (const file of ["index.html", "style.css"]) {
    await cp(path.join(root, "src", file), path.join(out, file));
}
await cp(path.join(wtsDir, "tree-sitter.wasm"), path.join(out, "tree-sitter.wasm"));
for (const file of ["tree-sitter-javascript.wasm", "tree-sitter-typescript.wasm", "tree-sitter-tsx.wasm", "tree-sitter-python.wasm", "tree-sitter-rust.wasm"]) {
    await cp(path.join(irDir, "wasm", file), path.join(out, "wasm", file));
}
const licenses = {
    "sentinel-ir-LICENSE.txt": path.join(irDir, "LICENSE"),
    "sentinel-ir-NOTICE.txt": path.join(irDir, "NOTICE"),
    "tree-sitter-typescript-LICENSE.txt": path.join(irDir, "wasm", "LICENSE-tree-sitter-typescript"),
    "tree-sitter-python-LICENSE.txt": path.join(irDir, "wasm", "LICENSE-tree-sitter-python"),
    "tree-sitter-rust-LICENSE.txt": path.join(irDir, "wasm", "LICENSE-tree-sitter-rust"),
    "web-tree-sitter-LICENSE.txt": path.join(wtsDir, "LICENSE"),
    "playground-LICENSE.txt": path.join(root, "LICENSE"),
    "playground-NOTICE.txt": path.join(root, "NOTICE")
};
for (const [name, from] of Object.entries(licenses)) {
    await cp(from, path.join(out, "licenses", name));
}
const html = await readFile(path.join(out, "index.html"), "utf8");
await writeFile(path.join(out, "index.html"), html.replaceAll("{{SENTINEL_IR_VERSION}}", irVersion));
// GitLab Pages sends file.br / file.gz when the browser accepts them; the
// grammars shrink about tenfold, which is most of a first visit on a phone.
// Not readdir({ recursive }): Dirent.parentPath is missing before Node 20.12.
async function compressed(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) await compressed(file);
        else if (/\.(html|js|css|wasm)$/.test(entry.name)) await compress(file);
    }
}
async function compress(file) {
    const body = await readFile(file);
    await writeFile(file + ".gz", gzipSync(body, { level: 9 }));
    await writeFile(file + ".br", brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
}
await compressed(out);
console.log(`built public/ with sentinel-ir ${irVersion}`);
