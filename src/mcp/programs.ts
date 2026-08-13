import { Effect } from "effect"
import { ValidationError } from "../domain/errors.js"
import { AppPaths } from "../services/app-paths.js"
import { AuthStore } from "../services/auth-store.js"
import { EmbeddingClient } from "../services/embedding-client.js"
import { type StoredVideo, type VideoFilters, VideoLibrary } from "../services/video-library.js"
import { YouTubeClient } from "../services/youtube-client.js"
import { type ImportDescription, YouTubeImport } from "../services/youtube-import.js"

export interface SearchLibraryRequest {
  readonly query: string
  readonly mode?: "keyword" | "semantic"
  readonly signal?: "title" | "thumbnailDescription"
  readonly limit?: number
  readonly filters?: VideoFilters
}

export const getLibraryStatus = Effect.gen(function* () {
  const paths = yield* AppPaths
  const auth = yield* AuthStore
  const library = yield* VideoLibrary
  let totalVideos = 0
  while (true) {
    const page = yield* library.list({ limit: 200, offset: totalVideos })
    totalVideos += page.length
    if (page.length < 200) {
      break
    }
  }
  return {
    storageRoot: paths.root,
    databaseFile: paths.databaseFile,
    totalVideos,
    credentials: yield* auth.credentialStatus,
  }
})

export const searchLibrary = Effect.fn("Mcp.searchLibrary")(function* (
  request: SearchLibraryRequest,
) {
  const library = yield* VideoLibrary
  if ((request.mode ?? "semantic") === "keyword") {
    return yield* library.searchKeyword({
      query: request.query,
      ...(request.limit === undefined ? {} : { limit: request.limit }),
      ...(request.filters === undefined ? {} : { filters: request.filters }),
    })
  }

  const embeddingClient = yield* EmbeddingClient
  const values = yield* embeddingClient.embed([request.query])
  const embedding = values[0]
  if (embedding === undefined) {
    return yield* new ValidationError({ message: "The semantic query could not be embedded" })
  }
  return yield* library.searchSemantic({
    signal: request.signal ?? "title",
    embedding: embedding.values,
    model: embedding.model,
    ...(request.limit === undefined ? {} : { limit: request.limit }),
    ...(request.filters === undefined ? {} : { filters: request.filters }),
  })
})

export const listLibraryVideos = Effect.fn("Mcp.listLibraryVideos")(function* (
  limit?: number,
  offset?: number,
) {
  const library = yield* VideoLibrary
  return yield* library.list({
    ...(limit === undefined ? {} : { limit }),
    ...(offset === undefined ? {} : { offset }),
  })
})

export const getLibraryVideos = Effect.fn("Mcp.getLibraryVideos")(function* (
  ids: ReadonlyArray<string>,
) {
  if (ids.length === 0 || ids.length > 200 || new Set(ids).size !== ids.length) {
    return yield* new ValidationError({
      message: "Provide between 1 and 200 unique video ids",
    })
  }
  const library = yield* VideoLibrary
  return yield* Effect.forEach(ids, library.show)
})

export const searchYouTube = Effect.fn("Mcp.searchYouTube")(function* (
  query: string,
  maxResults?: number,
) {
  const youtube = yield* YouTubeClient
  return yield* youtube.search(query, maxResults)
})

export const prepareYouTubeImport = Effect.fn("Mcp.prepareYouTubeImport")(function* (
  sources: ReadonlyArray<string>,
  maxVideosPerSource?: number,
) {
  const importer = yield* YouTubeImport
  return yield* importer.prepare(sources, maxVideosPerSource)
})

export const commitYouTubeImport = Effect.fn("Mcp.commitYouTubeImport")(function* (
  batchId: string,
  videos: ReadonlyArray<ImportDescription>,
) {
  const importer = yield* YouTubeImport
  return yield* importer.commit(batchId, videos)
})

export type LibraryVideo = StoredVideo
