#!/usr/bin/env node

import { chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { arch, platform } from "node:process"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { getLoadablePath } from "sqlite-vec"

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const outputDirectory = resolve(repositoryRoot, "mcp")

if (platform !== "darwin" || arch !== "arm64") {
  throw new Error(
    `Creative Agent plugin packaging currently supports macOS arm64; received ${platform}-${arch}`,
  )
}

await mkdir(resolve(outputDirectory, "native"), { recursive: true })
await build({
  entryPoints: {
    server: resolve(repositoryRoot, "src/mcp/server.ts"),
    setup: resolve(repositoryRoot, "src/mcp/setup.ts"),
  },
  outdir: outputDirectory,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
  sourcemap: false,
  minify: true,
  legalComments: "none",
  logLevel: "info",
})

const bundlePaths = [resolve(outputDirectory, "server.mjs"), resolve(outputDirectory, "setup.mjs")]
await Promise.all(
  bundlePaths.map(async (bundlePath) => {
    const contents = await readFile(bundlePath, "utf8")
    await writeFile(bundlePath, contents.replace(/^[\t ]+$/gm, ""))
  }),
)

const nativeTarget = resolve(outputDirectory, "native/vec0.dylib")
await copyFile(getLoadablePath(), nativeTarget)
await Promise.all([
  ...bundlePaths.map((bundlePath) => chmod(bundlePath, 0o755)),
  chmod(nativeTarget, 0o755),
])
