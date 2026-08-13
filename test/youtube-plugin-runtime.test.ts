import { NodeServices } from "@effect/platform-node"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { Effect, FileSystem, Layer, Redacted } from "effect"
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/unstable/http"
import { describe, expect, it } from "vitest"
import { NotFoundError } from "../src/domain/errors.js"
import { AppPaths } from "../src/services/app-paths.js"
import { AuthStore } from "../src/services/auth-store.js"
import { EmbeddingClient } from "../src/services/embedding-client.js"
import { type VideoLibraryShape, VideoLibrary } from "../src/services/video-library.js"
import {
  makeYouTubeClientLayer,
  type YouTubeClientShape,
  YouTubeClient,
  YouTubeClientLive,
} from "../src/services/youtube-client.js"
import { YouTubeImport, YouTubeImportLive } from "../src/services/youtube-import.js"
import { createCreativeAgentMcpServer } from "../src/mcp/server.js"

const authLayer = AuthStore.layerFrom({
  login: () => Effect.succeed({ authenticated: true }),
  logout: Effect.succeed({ authenticated: false }),
  status: Effect.succeed({ authenticated: true }),
  apiKey: Effect.succeed(Redacted.make("openai-secret", { label: "OPENAI_API_KEY" })),
  loginYouTube: () => Effect.succeed({ authenticated: true }),
  logoutYouTube: Effect.succeed({ authenticated: false }),
  youtubeStatus: Effect.succeed({ authenticated: true }),
  youtubeApiKey: Effect.succeed(Redacted.make("youtube-secret", { label: "YOUTUBE_API_KEY" })),
  credentialStatus: Effect.succeed({
    openai: { authenticated: true },
    youtube: { authenticated: true },
  }),
})

const jsonResponse = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

const makeYouTubeHttp = () => {
  const requests: Array<URL> = []
  const client = HttpClient.make((request: HttpClientRequest.HttpClientRequest) => {
    const url = new URL(request.url)
    requests.push(url)
    const ids = url.searchParams.get("id")?.split(",") ?? []
    if (url.pathname.endsWith("/search")) {
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          jsonResponse({
            items: [{ id: { videoId: "short-video" } }, { id: { videoId: "normal-video" } }],
          }),
        ),
      )
    }
    if (url.pathname.endsWith("/playlistItems")) {
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          jsonResponse({
            items: ["short-one", "short-two", "short-three", "normal-one"].map((videoId) => ({
              contentDetails: { videoId },
            })),
          }),
        ),
      )
    }
    if (url.pathname.endsWith("/videos")) {
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          jsonResponse({
            items: ids.map((id) => ({
              id,
              snippet: {
                title: `Title ${id}`,
                channelId: "channel-id",
                channelTitle: "Channel",
                publishedAt: "2026-01-01T00:00:00.000Z",
                thumbnails: {
                  high: { url: `https://example.com/${id}.jpg`, width: 480, height: 360 },
                },
              },
              contentDetails: { duration: id.startsWith("short") ? "PT59S" : "PT4M" },
              statistics: { viewCount: "100" },
            })),
          }),
        ),
      )
    }
    return Effect.succeed(HttpClientResponse.fromWeb(request, jsonResponse({ items: [] })))
  })
  return { requests, layer: Layer.succeed(HttpClient.HttpClient)(client) }
}

describe("YouTubeClient", () => {
  it("filters Shorts from search and fills an eligible playlist quota when practical", async () => {
    const http = makeYouTubeHttp()
    const layer = YouTubeClientLive.pipe(Layer.provide(Layer.merge(authLayer, http.layer)))
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const youtube = yield* YouTubeClient
        const search = yield* youtube.search("camera", 2)
        const playlist = yield* youtube.resolveSources(
          ["https://www.youtube.com/playlist?list=PL-example"],
          1,
        )
        return { search, playlist }
      }).pipe(Effect.provide(layer)),
    )

    expect(result.search.map(({ id }) => id)).toEqual(["normal-video"])
    expect(result.playlist.videos.map(({ id }) => id)).toEqual(["normal-one"])
    expect(result.playlist.excluded).toHaveLength(3)
    expect(http.requests.every((url) => url.searchParams.get("key") === "youtube-secret")).toBe(
      true,
    )
    expect(JSON.stringify(result)).not.toContain("youtube-secret")
  })
})

const unusedLibraryMethods: Omit<VideoLibraryShape, "upsertPreparedBatch"> = {
  searchSemantic: () => Effect.succeed([]),
  searchKeyword: () => Effect.succeed([]),
  list: () => Effect.succeed([]),
  show: (id) => Effect.fail(new NotFoundError({ resource: "video", id })),
  delete: () => Effect.void,
  deleteMany: () => Effect.void,
  replaceEmbeddings: () => Effect.void,
  upsertPreparedChannels: () => Effect.succeed({ total: 0, inserted: 0, updated: 0 }),
  listChannels: Effect.succeed([]),
  showChannel: (id) => Effect.fail(new NotFoundError({ resource: "channel", id })),
}

const makeImportTestLayer = (
  root: string,
  youtube: YouTubeClientShape,
  embed: (inputs: ReadonlyArray<string>) => Effect.Effect<
    ReadonlyArray<{
      readonly model: string
      readonly dimensions: number
      readonly values: ReadonlyArray<number>
    }>
  >,
  upsert: VideoLibraryShape["upsertPreparedBatch"],
) => {
  const appPathsLayer = AppPaths.layerFor(root).pipe(Layer.provide(NodeServices.layer))
  const local = Layer.merge(NodeServices.layer, appPathsLayer)
  const http = HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response(new Uint8Array([1, 2, 3])))),
  )
  const dependencies = Layer.mergeAll(
    local,
    Layer.succeed(HttpClient.HttpClient)(http),
    makeYouTubeClientLayer(youtube),
    EmbeddingClient.layerFrom({ embed }),
    Layer.succeed(VideoLibrary)({ upsertPreparedBatch: upsert, ...unusedLibraryMethods }),
  )
  const importer = YouTubeImportLive.pipe(Layer.provide(dependencies))
  return Layer.merge(dependencies, importer)
}

describe("YouTubeImport", () => {
  it("does not leave a staging batch when no videos are eligible", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "creative-agent-empty-import-" })
        const layer = makeImportTestLayer(
          root,
          {
            search: () => Effect.succeed([]),
            resolveSources: () =>
              Effect.succeed({
                videos: [],
                excluded: [
                  { id: "short", title: "Short", durationSeconds: 30, reason: "under 180 seconds" },
                ],
              }),
          },
          () => Effect.succeed([]),
          () => Effect.succeed({ total: 0, inserted: 0, updated: 0 }),
        )
        const prepared = yield* Effect.gen(function* () {
          const importer = yield* YouTubeImport
          return yield* importer.prepare(["short"])
        }).pipe(Effect.provide(layer))
        return {
          prepared,
          stagingEntries: yield* fs.readDirectory(`${root}/staging`),
        }
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    )

    expect(result.prepared).toMatchObject({ batchId: null, videos: [] })
    expect(result.stagingEntries).toEqual([])
  })

  it("chunks embeddings but performs one atomic library upsert for large commits", async () => {
    const calls: Array<number> = []
    const upserts: Array<number> = []
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "creative-agent-large-import-" })
        const batchId = "123e4567-e89b-42d3-a456-426614174000"
        const directory = `${root}/staging/import-${batchId}`
        yield* fs.makeDirectory(directory, { recursive: true })
        const videos = Array.from({ length: 1_025 }, (_, index) => ({
          id: `video-${index}`,
          title: `Video ${index}`,
          channelId: "channel",
          channelTitle: "Channel",
          publishedAt: "2026-01-01T00:00:00.000Z",
          durationSeconds: 240,
          thumbnails: [{ url: `https://example.com/${index}.jpg` }],
          localThumbnailPath: `${directory}/${index}.jpg`,
          statistics: { viewCount: "100" },
        }))
        yield* fs.writeFileString(
          `${directory}/manifest.json`,
          JSON.stringify({ version: 1, batchId, createdAt: new Date().toISOString(), videos }),
        )
        const vector = Array<number>(1_536).fill(0)
        const layer = makeImportTestLayer(
          root,
          {
            search: () => Effect.succeed([]),
            resolveSources: () => Effect.succeed({ videos: [], excluded: [] }),
          },
          (inputs) => {
            calls.push(inputs.length)
            return Effect.succeed(
              inputs.map(() => ({
                model: "text-embedding-3-large",
                dimensions: 1_536,
                values: vector,
              })),
            )
          },
          (batch) => {
            upserts.push(batch.videos.length)
            return Effect.succeed({
              total: batch.videos.length,
              inserted: batch.videos.length,
              updated: 0,
            })
          },
        )
        return yield* Effect.gen(function* () {
          const importer = yield* YouTubeImport
          return yield* importer.commit(
            batchId,
            videos.map(({ id }) => ({ id, thumbnailDescription: `Thumbnail ${id}` })),
          )
        }).pipe(Effect.provide(layer))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    )

    expect(calls).toEqual([2_048, 2])
    expect(upserts).toEqual([1_025])
    expect(result).toMatchObject({ total: 1_025, inserted: 1_025, updated: 0 })
  })
})

describe("Creative Agent MCP server", () => {
  it("advertises the complete local tool surface with safe annotations", async () => {
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const { server, runtime } = createCreativeAgentMcpServer("/unused/vec0.dylib")
    const client = new Client({ name: "creative-agent-test", version: "1.0.0" })
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const result = await client.listTools()
      expect(result.tools.map(({ name }) => name)).toEqual([
        "get_library_status",
        "search_library",
        "list_library_videos",
        "get_library_videos",
        "search_youtube",
        "prepare_youtube_import",
        "commit_youtube_import",
      ])
      const openWorldTools = result.tools
        .filter(({ annotations }) => annotations?.openWorldHint)
        .map(({ name }) => name)
      expect(openWorldTools).toEqual([
        "search_library",
        "search_youtube",
        "prepare_youtube_import",
        "commit_youtube_import",
      ])
      expect(
        result.tools
          .filter(({ annotations }) => annotations?.destructiveHint)
          .map(({ name }) => name),
      ).toEqual(["commit_youtube_import"])
    } finally {
      await client.close()
      await server.close()
      await runtime.dispose()
    }
  })
})
