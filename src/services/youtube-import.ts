import { randomUUID } from "node:crypto"
import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/unstable/http"
import {
  type AuthenticationError,
  type OpenAIError,
  StorageError,
  ValidationError,
  type YouTubeError,
} from "../domain/errors.js"
import type { PreparedVideo } from "../domain/video.js"
import { AppPaths, initializeAppPaths } from "./app-paths.js"
import { EmbeddingClient } from "./embedding-client.js"
import { type UpsertResult, VideoLibrary } from "./video-library.js"
import {
  type YouTubeClient,
  type YouTubeResolution,
  type YouTubeVideoMetadata,
  YouTubeClient as YouTubeClientService,
} from "./youtube-client.js"

const ImportManifestVideo = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  channelId: Schema.String,
  channelTitle: Schema.String,
  publishedAt: Schema.String,
  durationSeconds: Schema.Int,
  thumbnails: Schema.Array(
    Schema.Struct({
      url: Schema.String,
      width: Schema.optionalKey(Schema.Finite),
      height: Schema.optionalKey(Schema.Finite),
    }),
  ),
  localThumbnailPath: Schema.String,
  statistics: Schema.Struct({
    viewCount: Schema.String,
    commentCount: Schema.optionalKey(Schema.String),
  }),
})

const ImportManifest = Schema.Struct({
  version: Schema.Literal(1),
  batchId: Schema.String,
  createdAt: Schema.String,
  videos: Schema.Array(ImportManifestVideo),
})

const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(ImportManifest))

export interface ImportDescription {
  readonly id: string
  readonly thumbnailDescription: string
}

export interface PreparedImport {
  readonly batchId: string | null
  readonly videos: ReadonlyArray<typeof ImportManifestVideo.Type>
  readonly excluded: YouTubeResolution["excluded"]
}

export interface CommittedImport extends UpsertResult {
  readonly batchId: string
}

type ImportError = AuthenticationError | OpenAIError | StorageError | ValidationError | YouTubeError

export interface YouTubeImportShape {
  readonly prepare: (
    sources: ReadonlyArray<string>,
    maxVideosPerSource?: number,
  ) => Effect.Effect<PreparedImport, ImportError>
  readonly commit: (
    batchId: string,
    videos: ReadonlyArray<ImportDescription>,
  ) => Effect.Effect<CommittedImport, ImportError>
}

export class YouTubeImport extends Context.Service<YouTubeImport, YouTubeImportShape>()(
  "creative-agent/YouTubeImport",
) {}

const storageFailure = (operation: string, _cause?: unknown) =>
  new StorageError({
    operation,
    message: `Could not ${operation}`,
  })

const validateBatchId = (batchId: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)
    ? Effect.succeed(batchId)
    : Effect.fail(new ValidationError({ message: "Invalid import batch id" }))

const bestThumbnail = (video: YouTubeVideoMetadata) =>
  [...video.thumbnails].sort(
    (left, right) =>
      (right.width ?? 0) * (right.height ?? 0) - (left.width ?? 0) * (left.height ?? 0),
  )[0]

const chunk = <A>(values: ReadonlyArray<A>, size: number) => {
  const chunks: Array<ReadonlyArray<A>> = []
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size))
  }
  return chunks
}

const makeYouTubeImport = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const paths = yield* AppPaths
  const youtube = yield* YouTubeClientService
  const http = yield* HttpClient.HttpClient
  const embeddings = yield* EmbeddingClient
  const library = yield* VideoLibrary
  yield* initializeAppPaths

  const downloadThumbnail = Effect.fn("YouTubeImport.downloadThumbnail")(function* (
    video: YouTubeVideoMetadata,
    directory: string,
  ) {
    const thumbnail = bestThumbnail(video)
    if (thumbnail === undefined) {
      return yield* new ValidationError({
        message: `YouTube video ${video.id} does not have a usable thumbnail`,
      })
    }
    const response = yield* http.execute(HttpClientRequest.get(thumbnail.url)).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.mapError((cause) => storageFailure(`download thumbnail for ${video.id}`, cause)),
    )
    const bytes = yield* response.arrayBuffer.pipe(
      Effect.mapError((cause) => storageFailure(`read thumbnail for ${video.id}`, cause)),
    )
    const extension = (() => {
      const candidate = path.extname(new URL(thumbnail.url).pathname).toLowerCase()
      return /^\.[a-z0-9]{1,5}$/.test(candidate) ? candidate : ".jpg"
    })()
    const localThumbnailPath = path.join(directory, `${video.id}${extension}`)
    yield* fs
      .writeFile(localThumbnailPath, new Uint8Array(bytes))
      .pipe(Effect.mapError((cause) => storageFailure(`stage thumbnail for ${video.id}`, cause)))
    return localThumbnailPath
  })

  const prepare = Effect.fn("YouTubeImport.prepare")(function* (
    sources: ReadonlyArray<string>,
    maxVideosPerSource?: number,
  ) {
    const resolved = yield* youtube.resolveSources(sources, maxVideosPerSource)
    if (resolved.videos.length === 0) {
      return { batchId: null, videos: [], excluded: resolved.excluded }
    }
    const batchId = randomUUID()
    const directory = path.join(paths.stagingDirectory, `import-${batchId}`)
    yield* fs
      .makeDirectory(directory, { recursive: false })
      .pipe(Effect.mapError((cause) => storageFailure("create import staging directory", cause)))

    const stage = Effect.gen(function* () {
      const videos = yield* Effect.forEach(
        resolved.videos,
        (video) =>
          downloadThumbnail(video, directory).pipe(
            Effect.map((localThumbnailPath) => ({ ...video, localThumbnailPath })),
          ),
        { concurrency: 6 },
      )
      const manifest = {
        version: 1 as const,
        batchId,
        createdAt: new Date().toISOString(),
        videos,
      }
      yield* fs
        .writeFileString(
          path.join(directory, "manifest.json"),
          `${JSON.stringify(manifest, null, 2)}\n`,
          {
            mode: 0o600,
          },
        )
        .pipe(Effect.mapError((cause) => storageFailure("write import manifest", cause)))
      return { batchId, videos, excluded: resolved.excluded }
    })

    return yield* stage.pipe(
      Effect.onError(() =>
        fs.remove(directory, { recursive: true, force: true }).pipe(Effect.ignore),
      ),
    )
  })

  const commit = Effect.fn("YouTubeImport.commit")(function* (
    batchId: string,
    descriptions: ReadonlyArray<ImportDescription>,
  ) {
    yield* validateBatchId(batchId)
    const directory = path.join(paths.stagingDirectory, `import-${batchId}`)
    const contents = yield* fs
      .readFileString(path.join(directory, "manifest.json"))
      .pipe(Effect.mapError((cause) => storageFailure("read import manifest", cause)))
    const manifest = yield* decodeManifest(contents).pipe(
      Effect.mapError((cause) => storageFailure("decode import manifest", cause)),
    )
    if (manifest.batchId !== batchId) {
      return yield* new ValidationError({ message: "Import batch id does not match its manifest" })
    }

    const descriptionIds = descriptions.map(({ id }) => id)
    if (new Set(descriptionIds).size !== descriptionIds.length) {
      return yield* new ValidationError({ message: "Thumbnail descriptions must have unique ids" })
    }
    const expectedIds = manifest.videos.map(({ id }) => id)
    if (
      expectedIds.length !== descriptionIds.length ||
      expectedIds.some((id) => !descriptionIds.includes(id))
    ) {
      return yield* new ValidationError({
        message: "Provide one thumbnail description for every prepared video and no others",
      })
    }
    if (descriptions.some(({ thumbnailDescription }) => thumbnailDescription.trim().length === 0)) {
      return yield* new ValidationError({ message: "Thumbnail descriptions cannot be empty" })
    }

    const descriptionsById = new Map(
      descriptions.map(({ id, thumbnailDescription }) => [id, thumbnailDescription.trim()]),
    )
    const vectorPages = yield* Effect.forEach(chunk(manifest.videos, 1_024), (page) =>
      embeddings.embed(
        page.flatMap((video) => [video.title, descriptionsById.get(video.id) ?? ""]),
      ),
    )
    const vectors = vectorPages.flat()
    const prepared = yield* Effect.forEach(manifest.videos, (video, index) => {
      const thumbnailDescription = descriptionsById.get(video.id)
      const titleEmbedding = vectors[index * 2]
      const thumbnailDescriptionEmbedding = vectors[index * 2 + 1]
      if (
        thumbnailDescription === undefined ||
        titleEmbedding === undefined ||
        thumbnailDescriptionEmbedding === undefined
      ) {
        return Effect.fail(
          new ValidationError({ message: `Prepared data was incomplete for video ${video.id}` }),
        )
      }
      return Effect.succeed({
        ...video,
        thumbnailDescription,
        titleEmbedding,
        thumbnailDescriptionEmbedding,
      } satisfies PreparedVideo)
    })

    const result = yield* library.upsertPreparedBatch({ videos: prepared })
    yield* fs
      .remove(directory, { recursive: true, force: true })
      .pipe(Effect.mapError((cause) => storageFailure("remove committed import staging", cause)))
    return { batchId, ...result }
  })

  return YouTubeImport.of({ prepare, commit })
})

export const YouTubeImportLive = Layer.effect(YouTubeImport, makeYouTubeImport)

export type YouTubeImportDependencies =
  | AppPaths
  | EmbeddingClient
  | FileSystem.FileSystem
  | HttpClient.HttpClient
  | Path.Path
  | VideoLibrary
  | YouTubeClient
