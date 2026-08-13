import { Context, Effect, Layer, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/unstable/http"
import {
  type AuthenticationError,
  type StorageError,
  ValidationError,
  YouTubeError,
} from "../domain/errors.js"
import {
  minimumVideoDurationSeconds,
  type ThumbnailVariant,
  type VideoStatistics,
} from "../domain/video.js"
import { AuthStore } from "./auth-store.js"

const ApiThumbnail = Schema.Struct({
  url: Schema.String,
  width: Schema.optionalKey(Schema.Finite),
  height: Schema.optionalKey(Schema.Finite),
})

const ApiThumbnails = Schema.Struct({
  default: Schema.optionalKey(ApiThumbnail),
  medium: Schema.optionalKey(ApiThumbnail),
  high: Schema.optionalKey(ApiThumbnail),
  standard: Schema.optionalKey(ApiThumbnail),
  maxres: Schema.optionalKey(ApiThumbnail),
})

const ApiSnippet = Schema.Struct({
  title: Schema.String,
  channelId: Schema.String,
  channelTitle: Schema.String,
  publishedAt: Schema.String,
  thumbnails: ApiThumbnails,
})

const VideoListResponse = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      snippet: ApiSnippet,
      contentDetails: Schema.Struct({ duration: Schema.String }),
      statistics: Schema.optionalKey(
        Schema.Struct({
          viewCount: Schema.optionalKey(Schema.String),
          commentCount: Schema.optionalKey(Schema.String),
        }),
      ),
    }),
  ),
})

const SearchListResponse = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.Struct({ videoId: Schema.String }),
    }),
  ),
})

const ChannelListResponse = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      contentDetails: Schema.Struct({
        relatedPlaylists: Schema.Struct({ uploads: Schema.String }),
      }),
    }),
  ),
})

const ChannelSearchResponse = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.Struct({ channelId: Schema.String }),
    }),
  ),
})

const PlaylistItemsResponse = Schema.Struct({
  nextPageToken: Schema.optionalKey(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      contentDetails: Schema.Struct({ videoId: Schema.String }),
    }),
  ),
})

export interface YouTubeVideoMetadata {
  readonly id: string
  readonly title: string
  readonly channelId: string
  readonly channelTitle: string
  readonly publishedAt: string
  readonly durationSeconds: number
  readonly thumbnails: ReadonlyArray<ThumbnailVariant>
  readonly statistics: VideoStatistics
}

export interface YouTubeResolution {
  readonly videos: ReadonlyArray<YouTubeVideoMetadata>
  readonly excluded: ReadonlyArray<{
    readonly id: string
    readonly title: string
    readonly durationSeconds: number
    readonly reason: string
  }>
}

export interface YouTubeClientShape {
  readonly search: (
    query: string,
    maxResults?: number,
  ) => Effect.Effect<
    ReadonlyArray<YouTubeVideoMetadata>,
    AuthenticationError | StorageError | ValidationError | YouTubeError
  >
  readonly resolveSources: (
    sources: ReadonlyArray<string>,
    maxVideosPerSource?: number,
  ) => Effect.Effect<
    YouTubeResolution,
    AuthenticationError | StorageError | ValidationError | YouTubeError
  >
}

export class YouTubeClient extends Context.Service<YouTubeClient, YouTubeClientShape>()(
  "creative-agent/YouTubeClient",
) {}

const youtubeFailure = (operation: string, message: string) =>
  new YouTubeError({ operation, message })

const validateLimit = (value: number | undefined, fallback: number, maximum: number) => {
  const limit = value ?? fallback
  return Number.isSafeInteger(limit) && limit > 0 && limit <= maximum
    ? Effect.succeed(limit)
    : Effect.fail(
        new ValidationError({ message: `limit must be an integer between 1 and ${maximum}` }),
      )
}

const decodeDurationSeconds = (duration: string) =>
  Effect.gen(function* () {
    const match =
      /^P(?:(?<days>\d+)D)?(?:T(?:(?<hours>\d+)H)?(?:(?<minutes>\d+)M)?(?:(?<seconds>\d+)S)?)?$/.exec(
        duration,
      )
    if (match === null) {
      return yield* youtubeFailure("decode video duration", "YouTube returned an invalid duration")
    }
    const days = Number(match.groups?.days ?? 0)
    const hours = Number(match.groups?.hours ?? 0)
    const minutes = Number(match.groups?.minutes ?? 0)
    const seconds = Number(match.groups?.seconds ?? 0)
    const total = days * 86_400 + hours * 3_600 + minutes * 60 + seconds
    if (!Number.isSafeInteger(total)) {
      return yield* youtubeFailure("decode video duration", "YouTube returned an invalid duration")
    }
    return total
  })

const thumbnailValues = (thumbnails: typeof ApiThumbnails.Type) =>
  [
    thumbnails.default,
    thumbnails.medium,
    thumbnails.high,
    thumbnails.standard,
    thumbnails.maxres,
  ].filter((thumbnail): thumbnail is ThumbnailVariant => thumbnail !== undefined)

const chunk = <A>(values: ReadonlyArray<A>, size: number) => {
  const chunks: Array<ReadonlyArray<A>> = []
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size))
  }
  return chunks
}

const makeYouTubeClient = Effect.gen(function* () {
  const auth = yield* AuthStore
  const http = yield* HttpClient.HttpClient

  const requestJson = Effect.fn("YouTubeClient.requestJson")(function* <S extends Schema.Top>(
    operation: string,
    pathname: string,
    parameters: Readonly<Record<string, string>>,
    schema: S,
  ) {
    const key = yield* auth.youtubeApiKey
    const url = new URL(`https://www.googleapis.com/youtube/v3/${pathname}`)
    for (const [name, value] of Object.entries(parameters)) {
      url.searchParams.set(name, value)
    }
    url.searchParams.set("key", Redacted.value(key))

    return yield* http.execute(HttpClientRequest.get(url.toString())).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
      Effect.mapError(() =>
        youtubeFailure(
          operation,
          "The YouTube Data API request failed; check the saved API key and quota",
        ),
      ),
    )
  })

  const getVideos = Effect.fn("YouTubeClient.getVideos")(function* (ids: ReadonlyArray<string>) {
    const pages = yield* Effect.forEach(chunk(ids, 50), (page) =>
      requestJson(
        "get video details",
        "videos",
        {
          part: "snippet,contentDetails,statistics",
          id: page.join(","),
          maxResults: String(page.length),
        },
        VideoListResponse,
      ),
    )
    const items = pages.flatMap((page) => page.items)
    const byId = new Map(items.map((item) => [item.id, item]))

    return yield* Effect.forEach(ids, (id) =>
      Effect.gen(function* () {
        const item = byId.get(id)
        if (item === undefined) {
          return undefined
        }
        const durationSeconds = yield* decodeDurationSeconds(item.contentDetails.duration)
        const commentCount = item.statistics?.commentCount
        const metadata: YouTubeVideoMetadata = {
          id: item.id,
          title: item.snippet.title,
          channelId: item.snippet.channelId,
          channelTitle: item.snippet.channelTitle,
          publishedAt: item.snippet.publishedAt,
          durationSeconds,
          thumbnails: thumbnailValues(item.snippet.thumbnails),
          statistics:
            commentCount === undefined
              ? { viewCount: item.statistics?.viewCount ?? "0" }
              : {
                  viewCount: item.statistics?.viewCount ?? "0",
                  commentCount,
                },
        }
        return metadata
      }),
    ).pipe(
      Effect.map((videos) =>
        videos.filter((video): video is YouTubeVideoMetadata => video !== undefined),
      ),
    )
  })

  const getPlaylistVideoIds = Effect.fn("YouTubeClient.getPlaylistVideoIds")(function* (
    playlistId: string,
    limit: number,
  ) {
    const ids: Array<string> = []
    let pageToken: string | undefined
    while (ids.length < limit) {
      const response = yield* requestJson(
        "list playlist videos",
        "playlistItems",
        {
          part: "contentDetails",
          playlistId,
          maxResults: String(Math.min(50, limit - ids.length)),
          ...(pageToken === undefined ? {} : { pageToken }),
        },
        PlaylistItemsResponse,
      )
      ids.push(...response.items.map((item) => item.contentDetails.videoId))
      pageToken = response.nextPageToken
      if (pageToken === undefined) {
        break
      }
    }
    return ids.slice(0, limit)
  })

  const getChannelUploads = Effect.fn("YouTubeClient.getChannelUploads")(function* (
    selector: Readonly<Record<string, string>>,
    limit: number,
  ) {
    const response = yield* requestJson(
      "resolve channel",
      "channels",
      { part: "contentDetails", ...selector },
      ChannelListResponse,
    )
    const channel = response.items[0]
    if (channel === undefined) {
      return yield* new ValidationError({ message: "YouTube channel was not found" })
    }
    return yield* getPlaylistVideoIds(channel.contentDetails.relatedPlaylists.uploads, limit)
  })

  const resolveChannelSearch = Effect.fn("YouTubeClient.resolveChannelSearch")(function* (
    query: string,
    limit: number,
  ) {
    const response = yield* requestJson(
      "resolve channel URL",
      "search",
      { part: "id", type: "channel", q: query, maxResults: "1" },
      ChannelSearchResponse,
    )
    const channel = response.items[0]
    if (channel === undefined) {
      return yield* new ValidationError({ message: "YouTube channel was not found" })
    }
    return yield* getChannelUploads({ id: channel.id.channelId }, limit)
  })

  const resolveSource = Effect.fn("YouTubeClient.resolveSource")(function* (
    source: string,
    limit: number,
  ) {
    const trimmed = source.trim()
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
      return [trimmed]
    }

    const url = yield* Effect.try({
      try: () => new URL(trimmed),
      catch: () =>
        new ValidationError({
          message: `Unsupported YouTube source: ${source}`,
        }),
    })
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "")
    const segments = url.pathname.split("/").filter((segment) => segment.length > 0)
    if (hostname === "youtu.be") {
      const id = segments[0]
      return id !== undefined && /^[A-Za-z0-9_-]{11}$/.test(id)
        ? [id]
        : yield* new ValidationError({ message: `Invalid YouTube video URL: ${source}` })
    }
    if (hostname !== "youtube.com" && hostname !== "m.youtube.com") {
      return yield* new ValidationError({ message: `Unsupported YouTube source: ${source}` })
    }

    const route = segments[0]
    if (route === "watch") {
      const id = url.searchParams.get("v")
      return id !== null && /^[A-Za-z0-9_-]{11}$/.test(id)
        ? [id]
        : yield* new ValidationError({ message: `Invalid YouTube video URL: ${source}` })
    }
    if (route === "shorts" || route === "live") {
      const id = segments[1]
      return id !== undefined && /^[A-Za-z0-9_-]{11}$/.test(id)
        ? [id]
        : yield* new ValidationError({ message: `Invalid YouTube video URL: ${source}` })
    }
    if (route === "playlist") {
      const playlistId = url.searchParams.get("list")
      return playlistId === null
        ? yield* new ValidationError({ message: `Invalid YouTube playlist URL: ${source}` })
        : yield* getPlaylistVideoIds(playlistId, limit)
    }
    if (route === "channel" && segments[1] !== undefined) {
      return yield* getChannelUploads({ id: segments[1] }, limit)
    }
    if (route?.startsWith("@")) {
      return yield* getChannelUploads({ forHandle: route.slice(1) }, limit)
    }
    if (route === "user" && segments[1] !== undefined) {
      return yield* getChannelUploads({ forUsername: segments[1] }, limit)
    }
    if (route === "c" && segments[1] !== undefined) {
      return yield* resolveChannelSearch(segments[1], limit)
    }

    return yield* new ValidationError({ message: `Unsupported YouTube source: ${source}` })
  })

  const search = Effect.fn("YouTubeClient.search")(function* (query: string, maxResults?: number) {
    if (query.trim().length === 0) {
      return yield* new ValidationError({ message: "YouTube search query cannot be empty" })
    }
    const limit = yield* validateLimit(maxResults, 10, 50)
    const response = yield* requestJson(
      "search videos",
      "search",
      {
        part: "id",
        type: "video",
        q: query.trim(),
        maxResults: String(Math.min(limit * 4, 50)),
      },
      SearchListResponse,
    )
    const videos = yield* getVideos(response.items.map((item) => item.id.videoId))
    return videos
      .filter((video) => video.durationSeconds >= minimumVideoDurationSeconds)
      .slice(0, limit)
  })

  const resolveSources = Effect.fn("YouTubeClient.resolveSources")(function* (
    sources: ReadonlyArray<string>,
    maxVideosPerSource?: number,
  ) {
    if (sources.length === 0 || sources.length > 20) {
      return yield* new ValidationError({
        message: "Provide between 1 and 20 YouTube sources",
      })
    }
    const limit = yield* validateLimit(maxVideosPerSource, 50, 200)
    const candidateLimit = Math.min(limit * 4, 1_000)
    const pages = yield* Effect.forEach(sources, (source) =>
      Effect.gen(function* () {
        const ids = yield* resolveSource(source, candidateLimit)
        const resolved = yield* getVideos(ids)
        return {
          videos: resolved
            .filter((video) => video.durationSeconds >= minimumVideoDurationSeconds)
            .slice(0, limit),
          excluded: resolved
            .filter((video) => video.durationSeconds < minimumVideoDurationSeconds)
            .map((video) => ({
              id: video.id,
              title: video.title,
              durationSeconds: video.durationSeconds,
              reason: `under ${minimumVideoDurationSeconds} seconds`,
            })),
        }
      }),
    )
    const videos = [
      ...new Map(pages.flatMap((page) => page.videos).map((video) => [video.id, video])).values(),
    ]
    const excluded = [
      ...new Map(pages.flatMap((page) => page.excluded).map((video) => [video.id, video])).values(),
    ]
    return { videos, excluded }
  })

  return YouTubeClient.of({ search, resolveSources })
})

export const YouTubeClientLive = Layer.effect(YouTubeClient, makeYouTubeClient)

export const makeYouTubeClientLayer = (client: YouTubeClientShape) =>
  Layer.succeed(YouTubeClient)(client)
