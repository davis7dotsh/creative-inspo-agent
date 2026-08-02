#!/usr/bin/env node

import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod/v4"
import { toPublicError } from "../output.js"
import type { VideoFilters } from "../services/video-library.js"
import {
  commitYouTubeImport,
  getLibraryStatus,
  getLibraryVideos,
  listLibraryVideos,
  prepareYouTubeImport,
  searchLibrary,
  searchYouTube,
} from "./programs.js"
import { makeMcpRuntime } from "./runtime.js"

const filtersSchema = z
  .object({
    channel: z.string().min(1).optional(),
    publishedAfter: z.string().min(1).optional(),
    publishedBefore: z.string().min(1).optional(),
    minDurationSeconds: z.number().int().nonnegative().optional(),
    maxDurationSeconds: z.number().int().nonnegative().optional(),
    minViewCount: z.number().int().nonnegative().optional(),
    maxViewCount: z.number().int().nonnegative().optional(),
  })
  .strict()

const toVideoFilters = (input: z.infer<typeof filtersSchema>): VideoFilters => ({
  ...(input.channel === undefined ? {} : { channel: input.channel }),
  ...(input.publishedAfter === undefined ? {} : { publishedAfter: input.publishedAfter }),
  ...(input.publishedBefore === undefined ? {} : { publishedBefore: input.publishedBefore }),
  ...(input.minDurationSeconds === undefined
    ? {}
    : { minDurationSeconds: input.minDurationSeconds }),
  ...(input.maxDurationSeconds === undefined
    ? {}
    : { maxDurationSeconds: input.maxDurationSeconds }),
  ...(input.minViewCount === undefined ? {} : { minViewCount: input.minViewCount }),
  ...(input.maxViewCount === undefined ? {} : { maxViewCount: input.maxViewCount }),
})

const asToolSuccess = (data: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: data,
})

const asToolFailure = (error: unknown): CallToolResult => {
  const safe = { ok: false as const, error: toPublicError(error) }
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(safe) }],
    structuredContent: safe,
  }
}

const runTool = async <A extends Record<string, unknown>>(run: () => Promise<A>) => {
  try {
    return asToolSuccess(await run())
  } catch (error) {
    return asToolFailure(error)
  }
}

export const createCreativeAgentMcpServer = (sqliteVecPath: string) => {
  const runtime = makeMcpRuntime(sqliteVecPath)
  const server = new McpServer({ name: "creative-inspo-agent", version: "0.1.0" })

  server.registerTool(
    "get_library_status",
    {
      title: "Get library status",
      description:
        "Check local library size, storage location, and whether OpenAI and YouTube API keys are configured. Never returns the keys.",
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () => runTool(() => runtime.runPromise(getLibraryStatus)),
  )

  server.registerTool(
    "search_library",
    {
      title: "Search inspiration library",
      description:
        "Search saved YouTube inspiration by keyword or semantic similarity across titles and thumbnail descriptions.",
      inputSchema: z
        .object({
          query: z.string().min(1),
          mode: z.enum(["keyword", "semantic"]).default("semantic"),
          signal: z.enum(["title", "thumbnailDescription"]).default("title"),
          limit: z.number().int().min(1).max(200).optional(),
          filters: filtersSchema.optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) =>
      runTool(async () => ({
        results: await runtime.runPromise(
          searchLibrary({
            query: input.query,
            mode: input.mode,
            signal: input.signal,
            ...(input.limit === undefined ? {} : { limit: input.limit }),
            ...(input.filters === undefined ? {} : { filters: toVideoFilters(input.filters) }),
          }),
        ),
      })),
  )

  server.registerTool(
    "list_library_videos",
    {
      title: "List library videos",
      description: "List a page of saved inspiration videos, newest library updates first.",
      inputSchema: z
        .object({
          limit: z.number().int().min(1).max(200).default(50),
          offset: z.number().int().nonnegative().default(0),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ limit, offset }) =>
      runTool(async () => ({
        videos: await runtime.runPromise(listLibraryVideos(limit, offset)),
        limit,
        offset,
      })),
  )

  server.registerTool(
    "get_library_videos",
    {
      title: "Get library videos",
      description: "Get full local metadata for one or more saved YouTube video ids.",
      inputSchema: z.object({ ids: z.array(z.string().min(1)).min(1).max(200) }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ ids }) => runTool(async () => ({ videos: await runtime.runPromise(getLibraryVideos(ids)) })),
  )

  server.registerTool(
    "search_youtube",
    {
      title: "Search YouTube",
      description:
        "Search public YouTube videos using the locally saved YouTube Data API key. This does not import results.",
      inputSchema: z
        .object({
          query: z.string().min(1),
          maxResults: z.number().int().min(1).max(50).default(10),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    ({ query, maxResults }) =>
      runTool(async () => ({
        videos: await runtime.runPromise(searchYouTube(query, maxResults)),
      })),
  )

  server.registerTool(
    "prepare_youtube_import",
    {
      title: "Prepare YouTube import",
      description:
        "Resolve video, playlist, or channel sources through the YouTube Data API; exclude videos under 180 seconds; and stage thumbnails for visual description. Does not change the library.",
      inputSchema: z
        .object({
          sources: z.array(z.string().min(1)).min(1).max(20),
          maxVideosPerSource: z.number().int().min(1).max(200).default(50),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ({ sources, maxVideosPerSource }) =>
      runTool(async () => ({
        ...(await runtime.runPromise(prepareYouTubeImport(sources, maxVideosPerSource))),
      })),
  )

  server.registerTool(
    "commit_youtube_import",
    {
      title: "Commit YouTube import",
      description:
        "Embed a fully described prepared batch and atomically insert or update it in the local library. Requires exactly one factual thumbnail description per prepared video.",
      inputSchema: z
        .object({
          batchId: z.uuid(),
          videos: z
            .array(
              z
                .object({
                  id: z.string().min(1),
                  thumbnailDescription: z.string().min(1),
                })
                .strict(),
            )
            .max(4_000),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ({ batchId, videos }) =>
      runTool(async () => ({
        ...(await runtime.runPromise(commitYouTubeImport(batchId, videos))),
      })),
  )

  return { server, runtime }
}

export const runCreativeAgentMcpServer = async () => {
  const unsupported = process.argv.slice(2).filter((argument) => argument !== "--stdio")
  if (unsupported.length > 0) {
    throw new Error(`Unsupported MCP server arguments: ${unsupported.join(" ")}`)
  }
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new Error(
      `Creative Agent plugin runtime currently supports macOS arm64; received ${process.platform}-${process.arch}`,
    )
  }
  const sqliteVecPath = fileURLToPath(new URL("./native/vec0.dylib", import.meta.url))
  const { server, runtime } = createCreativeAgentMcpServer(sqliteVecPath)
  const transport = new StdioServerTransport()
  process.once("SIGINT", () => {
    void server
      .close()
      .finally(() => runtime.dispose())
      .finally(() => process.exit(0))
  })
  await server.connect(transport)
}

const entrypoint = process.argv[1]
if (
  entrypoint !== undefined &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entrypoint)
) {
  runCreativeAgentMcpServer().catch((error: unknown) => {
    console.error(toPublicError(error).message)
    process.exit(1)
  })
}
