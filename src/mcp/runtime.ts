import { NodeServices } from "@effect/platform-node"
import { Layer, ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/unstable/http"
import { AppConfig } from "../services/app-config.js"
import { AppPaths } from "../services/app-paths.js"
import { AuthStore } from "../services/auth-store.js"
import { EmbeddingClient } from "../services/embedding-client.js"
import { makeVideoLibraryLive } from "../services/video-library.js"
import { YouTubeClientLive } from "../services/youtube-client.js"
import { YouTubeImportLive } from "../services/youtube-import.js"

export const makeMcpRuntime = (sqliteVecPath: string) => {
  const pathsLayer = AppPaths.layer.pipe(Layer.provide(NodeServices.layer))
  const localStateLayer = Layer.merge(NodeServices.layer, pathsLayer)
  const configLayer = AppConfig.layer.pipe(Layer.provide(localStateLayer))
  const authLayer = AuthStore.layer.pipe(Layer.provide(localStateLayer))
  const embeddingLayer = EmbeddingClient.layer.pipe(
    Layer.provide(Layer.mergeAll(configLayer, authLayer, FetchHttpClient.layer)),
  )
  const libraryLayer = makeVideoLibraryLive({ sqliteVecPath }).pipe(Layer.provide(localStateLayer))
  const youtubeLayer = YouTubeClientLive.pipe(
    Layer.provide(Layer.merge(authLayer, FetchHttpClient.layer)),
  )
  const importDependencies = Layer.mergeAll(
    localStateLayer,
    FetchHttpClient.layer,
    embeddingLayer,
    libraryLayer,
    youtubeLayer,
  )
  const importLayer = YouTubeImportLive.pipe(Layer.provide(importDependencies))
  const appLayer = Layer.mergeAll(importDependencies, authLayer, configLayer, importLayer)
  return ManagedRuntime.make(appLayer)
}
