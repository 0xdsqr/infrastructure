// The parts of the Vault API that this repo uses.
// Reference: https://developer.hashicorp.com/vault/api-docs
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"

import { ApiError, decode, orMissing, send } from "#packages/core"

const credentials = Config.all({
  address: Config.String("VAULT_ADDR"),
  token: Config.Redacted("VAULT_TOKEN"),
})

const Body = Schema.Struct({ data: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)) })

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient

  const call = Effect.fn("Vault.call")(function* (
    method: Parameters<typeof send>[0],
    path: string,
    json?: unknown,
  ) {
    const { address, token } = yield* credentials.pipe(
      Effect.mapError((error) => new ApiError({ message: `Vault: ${error.message}` })),
    )
    // The token must never leave this machine unencrypted.
    if (!/^https:\/\/[^@]+$/.test(address)) {
      return yield* new ApiError({ message: "Vault: VAULT_ADDR must look like https://host:8200" })
    }
    const { body } = yield* send(method, `${address.replace(/\/+$/, "")}/v1/${path}`, {
      headers: { "x-vault-token": Redacted.value(token), "x-vault-request": "true" },
      ...(json === undefined ? {} : { json }),
    }).pipe(Effect.provideService(HttpClient.HttpClient, http))
    return body
  })

  return {
    /** The `data` of a path, or `undefined` if there is nothing there. */
    read: (path: string) =>
      call("GET", path).pipe(
        Effect.flatMap(decode(Body, `Vault ${path}`)),
        Effect.map(({ data }) => data ?? undefined),
        orMissing,
      ),
    write: (path: string, data: unknown) =>
      call("POST", path, data).pipe(
        // Nothing is mounted there. It may be a mount from this same deploy, so wait.
        Effect.retry({
          while: ({ status }) => status === 404,
          schedule: Schedule.spaced("1 second"),
          times: 5,
        }),
      ),
    delete: (path: string) => call("DELETE", path),
  }
})

export class Vault extends Context.Service<Vault, Effect.Success<typeof make>>()("Vault.Client") {
  static readonly layer = Layer.effect(Vault, make)
}
