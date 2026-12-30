// A small JSON API client for services that have no Alchemy package.
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** `status` is missing when the service could not be reached. */
export class ApiError extends Data.TaggedError("ApiError")<{
  readonly message: string
  readonly status?: number
}> {}

type Method = "GET" | "POST" | "PUT" | "DELETE"

type Options = {
  readonly headers?: Readonly<Record<string, string>>
  /** Sent as JSON. */
  readonly json?: unknown
  /** Sent as a form. */
  readonly form?: Readonly<Record<string, string>>
  /** Sent as is. */
  readonly text?: { readonly body: string; readonly contentType: string }
}

const ErrorBody = Schema.fromJsonString(
  Schema.Struct({
    message: Schema.optional(Schema.String),
    // Proxmox: one message for each rejected parameter. Vault: a list.
    errors: Schema.optional(
      Schema.Union([Schema.Array(Schema.String), Schema.Record(Schema.String, Schema.String)]),
    ),
  }),
)

// Such as ECONNREFUSED or SELF_SIGNED_CERT_IN_CHAIN, which sit a few causes deep.
const errorCode = (error: unknown): string => {
  if (typeof error !== "object" || error === null) return ""
  if ("code" in error && typeof error.code === "string") return ` (${error.code})`
  return "cause" in error ? errorCode(error.cause) : ""
}

/** Send one request and return its text. Any status but 2xx fails with `ApiError`. */
export const send = Effect.fn("api.send")(function* (
  method: Method,
  url: string,
  { form, headers = {}, json, text }: Options = {},
) {
  const { pathname } = new URL(url)
  const request = HttpClientRequest.make(method)(url, { headers }).pipe(
    json === undefined ? (self) => self : HttpClientRequest.bodyJsonUnsafe(json),
    form === undefined ? (self) => self : HttpClientRequest.bodyUrlParams(form),
    text === undefined ? (self) => self : HttpClientRequest.bodyText(text.body, text.contentType),
  )
  // Only reads are retried: repeating a write could, say, create a second key.
  const client = yield* HttpClient.HttpClient
  const response = yield* (
    method === "GET" ? HttpClient.retryTransient(client, { times: 3 }) : client
  )
    .execute(request)
    .pipe(
      Effect.flatMap((live) =>
        Effect.map(live.text, (body) => ({ body, headers: live.headers, status: live.status })),
      ),
      // The original error holds the request, credentials included, so drop it.
      Effect.mapError(
        ({ reason }) =>
          new ApiError({ message: `${method} ${pathname}: ${reason._tag}${errorCode(reason)}` }),
      ),
    )
  if (response.status < 200 || response.status > 299) {
    const detail = Schema.decodeUnknownOption(ErrorBody)(response.body).pipe(
      Option.match({
        onNone: () => "",
        onSome: ({ errors = {}, message }) =>
          [
            message,
            ...(Array.isArray(errors)
              ? errors
              : Object.entries(errors).map(([name, text]) => `${name}: ${text}`)),
          ]
            .map((text) => text?.replace(/\s+/g, " ").trim())
            .filter((text) => text)
            .map((text) => `: ${text}`)
            .join(""),
      }),
    )
    return yield* new ApiError({
      message: `${method} ${pathname}: ${response.status}${detail}`,
      status: response.status,
    })
  }
  return response
})

/** Decode a JSON body. The error names the request, never the content. */
export const decode =
  <S extends Schema.Constraint>(schema: S, what: string) =>
  (body: string) =>
    Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(body).pipe(
      Effect.mapError(() => new ApiError({ message: `${what}: unexpected response` })),
    )

/** Turn "not found" into `undefined`. */
export const orMissing = <A, R>(effect: Effect.Effect<A, ApiError, R>) =>
  effect.pipe(
    Effect.catchIf(
      ({ status }) => status === 404,
      () => Effect.undefined,
    ),
  )
