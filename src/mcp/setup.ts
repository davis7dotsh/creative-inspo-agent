#!/usr/bin/env node

import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Cause, Console, Effect, Layer, Redacted } from "effect"
import { Prompt } from "effect/unstable/cli"
import { AuthenticationError } from "../domain/errors.js"
import { toPublicError } from "../output.js"
import { AppPaths } from "../services/app-paths.js"
import { AuthStore } from "../services/auth-store.js"

const pathsLayer = AppPaths.layer.pipe(Layer.provide(NodeServices.layer))
const localStateLayer = Layer.merge(NodeServices.layer, pathsLayer)
const authLayer = AuthStore.layer.pipe(Layer.provide(localStateLayer))
const setupLayer = Layer.merge(localStateLayer, authLayer)

const openAIKeysUrl = "https://platform.openai.com/api-keys"
const youtubeApiUrl = "https://console.cloud.google.com/apis/library/youtube.googleapis.com"
const googleCloudCredentialsUrl = "https://console.cloud.google.com/apis/credentials"

const requireNewOrExisting = (
  provider: "OpenAI" | "YouTube",
  entered: Redacted.Redacted<string>,
  alreadyConfigured: boolean,
) => {
  const value = Redacted.value(entered).trim()
  return value.length > 0 || alreadyConfigured
    ? Effect.succeed(value)
    : Effect.fail(new AuthenticationError({ message: `${provider} API key is required` }))
}

export const setupCredentials = Effect.gen(function* () {
  const auth = yield* AuthStore
  const before = yield* auth.credentialStatus
  yield* Console.log(
    `OpenAI API key: ${before.openai.authenticated ? "configured" : "not configured"}`,
  )
  yield* Console.log(
    `YouTube API key: ${before.youtube.authenticated ? "configured" : "not configured"}`,
  )
  yield* Console.log(`Create an OpenAI API key: ${openAIKeysUrl}`)
  yield* Console.log("OpenAI API usage is billed separately from a ChatGPT subscription.")
  yield* Console.log(`Enable YouTube Data API v3: ${youtubeApiUrl}`)
  yield* Console.log(
    `Then create and restrict a Google Cloud API key: ${googleCloudCredentialsUrl}`,
  )

  const openai = yield* Prompt.run(
    Prompt.password({
      message: before.openai.authenticated
        ? "OpenAI API key (leave blank to keep current)"
        : "OpenAI API key",
    }),
  )
  const youtube = yield* Prompt.run(
    Prompt.password({
      message: before.youtube.authenticated
        ? "YouTube Data API key (leave blank to keep current)"
        : "YouTube Data API key",
    }),
  )

  const openaiValue = yield* requireNewOrExisting("OpenAI", openai, before.openai.authenticated)
  const youtubeValue = yield* requireNewOrExisting("YouTube", youtube, before.youtube.authenticated)
  if (openaiValue.length > 0) {
    yield* auth.login(Redacted.make(openaiValue, { label: "OPENAI_API_KEY" }))
  }
  if (youtubeValue.length > 0) {
    yield* auth.loginYouTube(Redacted.make(youtubeValue, { label: "YOUTUBE_API_KEY" }))
  }

  const after = yield* auth.credentialStatus
  yield* Console.log(
    JSON.stringify({
      ok: true,
      credentials: {
        openai: after.openai.authenticated,
        youtube: after.youtube.authenticated,
      },
    }),
  )
}).pipe(Effect.provide(setupLayer))

setupCredentials.pipe(
  Effect.catchCause((cause) => {
    const error = toPublicError(Cause.squash(cause))
    return Console.error(JSON.stringify({ ok: false, error })).pipe(
      Effect.andThen(Effect.failCause(cause)),
    )
  }),
  NodeRuntime.runMain({ disableErrorReporting: true }),
)
