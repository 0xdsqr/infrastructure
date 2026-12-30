// The parts of the Tailscale API that this repo uses.
// Reference: https://tailscale.com/api
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"

import { ApiError, decode, orMissing, send } from "#packages/core"

const baseUrl = "https://api.tailscale.com/api/v2"

const credentials = Config.all({
  clientId: Config.String("TAILSCALE_OAUTH_CLIENT_ID"),
  clientSecret: Config.Redacted("TAILSCALE_OAUTH_CLIENT_SECRET"),
  // "-" is the tailnet that the OAuth client belongs to.
  tailnet: Config.String("TAILSCALE_TAILNET").pipe(Config.withDefault("-")),
})

const Token = Schema.Struct({ access_token: Schema.String })
const Validation = Schema.Struct({
  message: Schema.optional(Schema.String),
  data: Schema.optional(Schema.Unknown),
})
const Device = Schema.Struct({
  name: Schema.String,
  tags: Schema.optional(Schema.Array(Schema.String)),
})
const Key = Schema.Struct({
  id: Schema.String,
  expires: Schema.String,
  invalid: Schema.optional(Schema.Boolean),
})
const CreatedKey = Schema.Struct({ ...Key.fields, key: Schema.String })

export type AuthKeySpec = {
  readonly description: string
  readonly tags: ReadonlyArray<string>
  readonly reusable: boolean
  readonly ephemeral: boolean
  readonly preauthorized: boolean
  readonly expirySeconds: number
}

// A policy file may hold comments and trailing commas. Strings are matched first
// so that "https://" and the like survive.
const parsePolicy = (text: string): unknown => {
  const keepStrings = (_: string, quoted: string | undefined) => quoted ?? ""
  const json = text
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, keepStrings)
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, keepStrings)
  return JSON.parse(json)
}

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient
  const request = (...args: Parameters<typeof send>) =>
    send(...args).pipe(Effect.provideService(HttpClient.HttpClient, http))

  // Fetched on first use, then shared: a token lasts an hour.
  const session = yield* Effect.cached(
    Effect.gen(function* () {
      const { clientId, clientSecret, tailnet } = yield* credentials.pipe(
        Effect.mapError((error) => new ApiError({ message: `Tailscale: ${error.message}` })),
      )
      const { body } = yield* request("POST", `${baseUrl}/oauth/token`, {
        form: {
          client_id: clientId,
          client_secret: Redacted.value(clientSecret),
          grant_type: "client_credentials",
        },
      })
      const { access_token } = yield* decode(Token, "Tailscale token")(body)
      return {
        authorization: `Bearer ${access_token}`,
        tailnet: `/tailnet/${encodeURIComponent(tailnet)}`,
      }
    }),
  )

  const call = Effect.fn("Tailscale.call")(function* (
    method: Parameters<typeof send>[0],
    path: (tailnet: string) => string,
    options: Parameters<typeof send>[2] = {},
  ) {
    const { authorization, tailnet } = yield* session
    return yield* request(method, `${baseUrl}${path(tailnet)}`, {
      ...options,
      headers: { ...options.headers, authorization },
    })
  })

  return {
    /** The policy as written, and the ETag that guards a later write. */
    getPolicy: Effect.gen(function* () {
      const { body, headers } = yield* call("GET", (tailnet) => `${tailnet}/acl`, {
        headers: { accept: "application/hujson" },
      })
      const policy = yield* Effect.try({
        try: () => parsePolicy(body),
        catch: () => new ApiError({ message: "Tailscale policy: cannot parse the live file" }),
      })
      return { etag: headers["etag"], policy }
    }),

    /** Check a policy and run its tests. Changes nothing. */
    validatePolicy: Effect.fn("Tailscale.validatePolicy")(function* (policy: unknown) {
      const { body } = yield* call("POST", (tailnet) => `${tailnet}/acl/validate`, { json: policy })
      if (body.trim() === "") return
      const { data, message } = yield* decode(Validation, "Tailscale policy validation")(body)
      if (message !== undefined && message !== "") {
        return yield* new ApiError({
          message: `Tailscale rejects this policy: ${message} ${JSON.stringify(data ?? [])}`,
        })
      }
    }),

    /** Refused by Tailscale if the policy changed since `etag` was read. */
    setPolicy: (policy: unknown, etag: string) =>
      call("POST", (tailnet) => `${tailnet}/acl`, {
        headers: { "if-match": etag },
        text: { body: JSON.stringify(policy, null, 2), contentType: "application/hujson" },
      }),

    getDevice: (deviceId: string) =>
      call("GET", () => `/device/${encodeURIComponent(deviceId)}`).pipe(
        Effect.flatMap(({ body }) => decode(Device, "Tailscale device")(body)),
        orMissing,
      ),

    setDeviceTags: (deviceId: string, tags: ReadonlyArray<string>) =>
      call("POST", () => `/device/${encodeURIComponent(deviceId)}/tags`, { json: { tags } }),

    /** A key that still works, or `undefined` if it is gone, revoked or expired. */
    getUsableKey: (keyId: string) =>
      call("GET", (tailnet) => `${tailnet}/keys/${encodeURIComponent(keyId)}`).pipe(
        Effect.flatMap(({ body }) => decode(Key, "Tailscale key")(body)),
        Effect.map((key) => (key.invalid === true ? undefined : key)),
        orMissing,
      ),

    createKey: ({ description, expirySeconds, ...create }: AuthKeySpec) =>
      call("POST", (tailnet) => `${tailnet}/keys`, {
        json: { description, expirySeconds, capabilities: { devices: { create } } },
      }).pipe(Effect.flatMap(({ body }) => decode(CreatedKey, "New Tailscale key")(body))),

    deleteKey: (keyId: string) =>
      call("DELETE", (tailnet) => `${tailnet}/keys/${encodeURIComponent(keyId)}`).pipe(orMissing),
  }
})

export class Tailscale extends Context.Service<Tailscale, Effect.Success<typeof make>>()(
  "Tailscale.Client",
) {
  static readonly layer = Layer.effect(Tailscale, make)
}
