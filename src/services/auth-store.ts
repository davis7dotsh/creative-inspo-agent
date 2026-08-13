import { Context, Effect, FileSystem, Layer, Random, Redacted, Schema } from "effect"
import { AuthenticationError, StorageError } from "../domain/errors.js"
import { AppPaths, initializeAppPaths } from "./app-paths.js"

const AuthFile = Schema.Struct({
  openaiApiKey: Schema.optionalKey(Schema.String),
  youtubeApiKey: Schema.optionalKey(Schema.String),
})

const decodeAuthFile = Schema.decodeUnknownEffect(Schema.fromJsonString(AuthFile))

export type AuthStatus = {
  readonly authenticated: boolean
}

export type CredentialStatus = {
  readonly openai: AuthStatus
  readonly youtube: AuthStatus
}

export type AuthStoreShape = {
  readonly login: (
    apiKey: Redacted.Redacted<string>,
  ) => Effect.Effect<AuthStatus, AuthenticationError | StorageError>
  readonly logout: Effect.Effect<AuthStatus, AuthenticationError | StorageError>
  readonly status: Effect.Effect<AuthStatus, AuthenticationError | StorageError>
  /** For trusted service boundaries only. Never print or serialize the returned value. */
  readonly apiKey: Effect.Effect<Redacted.Redacted<string>, AuthenticationError | StorageError>
  readonly loginYouTube: (
    apiKey: Redacted.Redacted<string>,
  ) => Effect.Effect<AuthStatus, AuthenticationError | StorageError>
  readonly logoutYouTube: Effect.Effect<AuthStatus, AuthenticationError | StorageError>
  readonly youtubeStatus: Effect.Effect<AuthStatus, AuthenticationError | StorageError>
  /** For trusted service boundaries only. Never print or serialize the returned value. */
  readonly youtubeApiKey: Effect.Effect<
    Redacted.Redacted<string>,
    AuthenticationError | StorageError
  >
  readonly credentialStatus: Effect.Effect<CredentialStatus, AuthenticationError | StorageError>
}

const invalidCredentials = (provider: "OpenAI" | "YouTube") =>
  new AuthenticationError({
    message: `${provider} credentials are missing or invalid; run the Creative Agent plugin setup`,
  })

const storageFailure = (operation: string) =>
  new StorageError({
    operation,
    message: `Could not ${operation}`,
  })

const makeAuthStore = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* AppPaths
  yield* initializeAppPaths

  const read = Effect.fn("AuthStore.read")(function* () {
    const exists = yield* fs
      .exists(paths.authFile)
      .pipe(Effect.mapError(() => storageFailure("inspect OpenAI credentials")))
    if (!exists) {
      return {}
    }

    const contents = yield* fs
      .readFileString(paths.authFile)
      .pipe(Effect.mapError(() => storageFailure("read OpenAI credentials")))
    const auth = yield* decodeAuthFile(contents).pipe(
      Effect.mapError(() => invalidCredentials("OpenAI")),
    )
    if (auth.openaiApiKey !== undefined && auth.openaiApiKey.trim().length === 0) {
      return yield* invalidCredentials("OpenAI")
    }
    if (auth.youtubeApiKey !== undefined && auth.youtubeApiKey.trim().length === 0) {
      return yield* invalidCredentials("YouTube")
    }

    return auth
  })

  const write = Effect.fn("AuthStore.write")(function* (auth: typeof AuthFile.Type) {
    if (auth.openaiApiKey === undefined && auth.youtubeApiKey === undefined) {
      yield* fs
        .remove(paths.authFile, { force: true })
        .pipe(Effect.mapError(() => storageFailure("remove credentials")))
      return
    }

    const suffix = Math.abs(yield* Random.nextInt)
    const temporaryFile = `${paths.authFile}.${suffix}.tmp`
    const contents = `${JSON.stringify(auth, null, 2)}\n`
    yield* Effect.gen(function* () {
      yield* fs.writeFileString(temporaryFile, contents, { mode: 0o600 })
      yield* fs.chmod(temporaryFile, 0o600)
      yield* fs.rename(temporaryFile, paths.authFile)
    }).pipe(
      Effect.ensuring(fs.remove(temporaryFile, { force: true }).pipe(Effect.ignore)),
      Effect.mapError(() => storageFailure("save credentials")),
    )
  })

  const login = Effect.fn("AuthStore.login")(function* (apiKey: Redacted.Redacted<string>) {
    const value = Redacted.value(apiKey).trim()
    if (value.length === 0) {
      return yield* invalidCredentials("OpenAI")
    }

    const current = yield* read()
    yield* write({ ...current, openaiApiKey: value })
    return { authenticated: true }
  })

  const logout = read().pipe(
    Effect.flatMap(({ youtubeApiKey }) =>
      write(youtubeApiKey === undefined ? {} : { youtubeApiKey }),
    ),
    Effect.as({ authenticated: false }),
  )

  const status = read().pipe(
    Effect.map(({ openaiApiKey }) => ({ authenticated: openaiApiKey !== undefined })),
  )

  const apiKey = read().pipe(
    Effect.flatMap(({ openaiApiKey }) =>
      openaiApiKey === undefined
        ? Effect.fail(invalidCredentials("OpenAI"))
        : Effect.succeed(Redacted.make(openaiApiKey, { label: "OPENAI_API_KEY" })),
    ),
  )

  const loginYouTube = Effect.fn("AuthStore.loginYouTube")(function* (
    apiKey: Redacted.Redacted<string>,
  ) {
    const value = Redacted.value(apiKey).trim()
    if (value.length === 0) {
      return yield* invalidCredentials("YouTube")
    }

    const current = yield* read()
    yield* write({ ...current, youtubeApiKey: value })
    return { authenticated: true }
  })

  const logoutYouTube = read().pipe(
    Effect.flatMap(({ openaiApiKey }) => write(openaiApiKey === undefined ? {} : { openaiApiKey })),
    Effect.as({ authenticated: false }),
  )

  const youtubeStatus = read().pipe(
    Effect.map(({ youtubeApiKey }) => ({ authenticated: youtubeApiKey !== undefined })),
  )

  const youtubeApiKey = read().pipe(
    Effect.flatMap(({ youtubeApiKey }) =>
      youtubeApiKey === undefined
        ? Effect.fail(invalidCredentials("YouTube"))
        : Effect.succeed(Redacted.make(youtubeApiKey, { label: "YOUTUBE_API_KEY" })),
    ),
  )

  const credentialStatus = Effect.all({ openai: status, youtube: youtubeStatus })

  return AuthStore.of({
    login,
    logout,
    status,
    apiKey,
    loginYouTube,
    logoutYouTube,
    youtubeStatus,
    youtubeApiKey,
    credentialStatus,
  })
})

export class AuthStore extends Context.Service<AuthStore, AuthStoreShape>()(
  "creative-agent/AuthStore",
) {
  static readonly layer = Layer.effect(this, makeAuthStore)

  static readonly layerFrom = (store: AuthStoreShape) => Layer.succeed(this)(store)
}
