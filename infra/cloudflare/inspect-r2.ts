// Read-only: prints the live settings of the R2 backup bucket, so they can be
// declared before Alchemy adopts it. It only sends GET requests.
import { NodeRuntime } from "@effect/platform-node"
import { Config, Console, Effect } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"

const bucket = "dsqr-platform-backups"

const program = Effect.gen(function* () {
  const account = yield* Config.String("CLOUDFLARE_ACCOUNT_ID")
  const token = yield* Config.Redacted("CLOUDFLARE_R2_API_TOKEN")
  const api = `https://api.cloudflare.com/client/v4/accounts/${account}`
  const paths = {
    bucket: `/r2/buckets/${bucket}`,
    cors: `/r2/buckets/${bucket}/cors`,
    lifecycle: `/r2/buckets/${bucket}/lifecycle`,
    lock: `/r2/buckets/${bucket}/lock`,
    customDomains: `/r2/buckets/${bucket}/domains/custom`,
    publicUrl: `/r2/buckets/${bucket}/domains/managed`,
    localUploads: `/r2/buckets/${bucket}/local-uploads`,
    sippy: `/r2/buckets/${bucket}/sippy`,
    eventNotifications: `/event_notifications/r2/${bucket}/configuration`,
  }
  // An unset feature can answer with an error, so print the status and errors too.
  yield* Effect.forEach(Object.entries(paths), ([name, path]) =>
    Effect.gen(function* () {
      const response = yield* HttpClient.execute(
        HttpClientRequest.get(`${api}${path}`).pipe(HttpClientRequest.bearerToken(token)),
      )
      const body = (yield* response.json) as { result?: unknown; errors?: unknown }
      const shown = response.status === 200 ? body.result : body.errors
      yield* Console.log(`${name} (${response.status}): ${JSON.stringify(shown, null, 2)}`)
    }),
  )
})

program.pipe(Effect.provide(FetchHttpClient.layer), NodeRuntime.runMain)
