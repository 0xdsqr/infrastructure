// Read-only: compares config.ts with the live Cloudflare settings, which
// `alchemy plan` does not do. It only sends GET requests. Exits 1 if anything differs.
import { isDeepStrictEqual } from "node:util"

import { NodeRuntime } from "@effect/platform-node"
import { Config, Console, Data, Effect, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"

import {
  backupBucket,
  dnsRecords,
  mailHostname,
  tunnels,
  zones,
  zoneSettings,
  type Zone,
} from "./config.ts"
import { environment } from "./environment.ts"

class ComparisonFailed extends Data.TaggedError("ComparisonFailed")<{
  readonly message: string
}> {}

type Finding = { readonly resource: string; readonly differences: ReadonlyArray<string> }

const Envelope = Schema.Struct({ result: Schema.Unknown })
const LiveTunnel = Schema.Struct({ id: Schema.String, name: Schema.String })
const LiveTunnelConfiguration = Schema.Struct({
  config: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
})
const LiveRules = Schema.Struct({ rules: Schema.optional(Schema.Array(Schema.Unknown)) })
const LiveBucket = Schema.Struct({
  location: Schema.String,
  jurisdiction: Schema.String,
  storage_class: Schema.String,
})
const LiveSwitch = Schema.Struct({ enabled: Schema.Boolean })
const LiveDomains = Schema.Struct({ domains: Schema.Array(Schema.Unknown) })
const LiveSetting = Schema.Struct({ value: Schema.Unknown })
const LiveRecord = Schema.Struct({
  content: Schema.String,
  proxied: Schema.Boolean,
  ttl: Schema.Finite,
  priority: Schema.optional(Schema.Finite),
  tags: Schema.optional(Schema.Array(Schema.String)),
})

const get = Effect.fn("Cloudflare.get")(function* <S extends Schema.Constraint>(
  path: string,
  result: S,
  urlParams: Readonly<Record<string, string>> = {},
  tokenName = "CLOUDFLARE_API_TOKEN",
) {
  const token = yield* Config.Redacted(tokenName)
  const request = HttpClientRequest.get(`https://api.cloudflare.com/client/v4${path}`, {
    urlParams,
  }).pipe(HttpClientRequest.bearerToken(token))
  const response = yield* HttpClient.execute(request).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
  )
  const body = yield* HttpClientResponse.schemaBodyJson(Envelope)(response)
  return yield* Schema.decodeUnknownEffect(result)(body.result)
})

// Cloudflare returns unset values as null, "" or {}; those equal "not declared".
const normalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map((item) => normalize(item) ?? {})
  if (typeof value !== "object" || value === null)
    return value === "" ? undefined : (value ?? undefined)
  const entries = Object.entries(value)
    .map(([key, item]) => [key, normalize(item)] as const)
    .filter(([, item]) => item !== undefined)
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

const difference = (field: string, declared: unknown, live: unknown): ReadonlyArray<string> => {
  const [left, right] = [normalize(declared), normalize(live)]
  return isDeepStrictEqual(left, right)
    ? []
    : [`${field}: declared ${JSON.stringify(left)}, live ${JSON.stringify(right)}`]
}

const compareRecord = Effect.fn("Cloudflare.compareRecord")(function* (declared: {
  readonly zone: Zone
  readonly name: string
  readonly type: string
  readonly content: string
  readonly proxied: boolean
  readonly priority?: number
}) {
  const { zoneIds } = yield* environment
  const live = yield* get(
    `/zones/${zoneIds[declared.zone]}/dns_records`,
    Schema.Array(LiveRecord),
    {
      name: declared.name,
      type: declared.type,
      per_page: "100",
    },
  )
  const resource = `${declared.type} ${declared.name}`
  const match =
    live.find((record) => record.content === declared.content) ??
    (declared.type === "CNAME" ? live[0] : undefined)
  if (match === undefined) {
    return {
      resource,
      differences: [`no live record with the declared content (${live.length} at this name)`],
    }
  }
  return {
    resource,
    differences: [
      ...difference("content", declared.content, match.content),
      ...difference("proxied", declared.proxied, match.proxied),
      ...difference("ttl", 1, match.ttl),
      ...difference("priority", declared.priority, match.priority),
      ...difference("tags", [], match.tags ?? []),
    ],
  }
})

const compareTunnel = Effect.fn("Cloudflare.compareTunnel")(function* (
  spec: (typeof tunnels)[keyof typeof tunnels],
) {
  const account = yield* Config.String("CLOUDFLARE_ACCOUNT_ID")
  const live = yield* get(`/accounts/${account}/cfd_tunnel`, Schema.Array(LiveTunnel), {
    name: spec.name,
    is_deleted: "false",
  })
  const tunnel = live.find(({ name }) => name === spec.name)
  if (tunnel === undefined) {
    return yield* new ComparisonFailed({ message: `No live tunnel named ${spec.name}.` })
  }
  const { config } = yield* get(
    `/accounts/${account}/cfd_tunnel/${tunnel.id}/configurations`,
    LiveTunnelConfiguration,
  )
  // A deploy overwrites this whole object, so undeclared keys count as differences.
  const { ingress, "warp-routing": warpRouting, ...undeclared } = config ?? {}
  const declaredIngress = [
    ...spec.ingressRules.map(({ hostname, originRequest, service }) => ({
      hostname,
      originRequest,
      service,
    })),
    { service: spec.defaultService },
  ]
  const records = yield* Effect.forEach(
    spec.ingressRules,
    ({ hostname, zone }) =>
      compareRecord({
        zone,
        name: hostname,
        type: "CNAME",
        content: `${tunnel.id}.cfargotunnel.com`,
        proxied: true,
      }),
    { concurrency: 4 },
  )
  return [
    {
      resource: `tunnel ${spec.name}`,
      differences: [
        ...difference("ingress", declaredIngress, ingress),
        // Private network routing is off unless enabled, so "off" equals not declared.
        ...(isDeepStrictEqual(warpRouting, { enabled: false })
          ? []
          : difference("warp-routing", undefined, warpRouting)),
        ...difference("undeclared settings", {}, undeclared),
      ],
    },
    ...records,
  ]
})

const compareSetting = Effect.fn("Cloudflare.compareSetting")(function* (
  zone: Zone,
  settingId: string,
  declared: string,
) {
  const { zoneIds } = yield* environment
  const live = yield* get(`/zones/${zoneIds[zone]}/settings/${settingId}`, LiveSetting)
  return {
    resource: `${zones[zone]} ${settingId}`,
    differences: difference("value", declared, live.value),
  }
})

const compareBucket = Effect.fn("Cloudflare.compareBucket")(function* (
  declared: typeof backupBucket,
) {
  const account = yield* Config.String("CLOUDFLARE_ACCOUNT_ID")
  const read = <S extends Schema.Constraint>(path: string, result: S) =>
    get(
      `/accounts/${account}/r2/buckets/${declared.name}${path}`,
      result,
      {},
      "CLOUDFLARE_R2_API_TOKEN",
    )
  const bucket = yield* read("", LiveBucket)
  const lifecycle = yield* read("/lifecycle", LiveRules)
  const lock = yield* read("/lock", LiveRules)
  // A bucket without CORS rules answers 404.
  const cors = yield* read("/cors", LiveRules).pipe(
    Effect.catchTag("HttpClientError", (error) =>
      error.response?.status === 404 ? Effect.succeed({ rules: [] }) : Effect.fail(error),
    ),
  )
  const publicUrl = yield* read("/domains/managed", LiveSwitch)
  const localUploads = yield* read("/local-uploads", LiveSwitch)
  const { domains } = yield* read("/domains/custom", LiveDomains)
  return {
    resource: `R2 ${declared.name}`,
    differences: [
      ...difference("location", declared.locationHint, bucket.location.toLowerCase()),
      ...difference("jurisdiction", declared.jurisdiction, bucket.jurisdiction),
      ...difference("storage class", declared.storageClass, bucket.storage_class),
      ...difference("lifecycle", declared.lifecycleRules, lifecycle.rules ?? []),
      ...difference("lock", declared.locks, lock.rules ?? []),
      ...difference("cors", declared.cors, cors.rules ?? []),
      ...difference("domains", declared.domains, domains),
      ...difference("public access", declared.publicAccess, publicUrl.enabled),
      ...difference("local uploads", declared.localUploads, localUploads.enabled),
    ],
  }
})

const program = Effect.gen(function* () {
  const { mailIpv4 } = yield* environment
  const tunnelFindings = yield* Effect.forEach(Object.values(tunnels), compareTunnel)
  const recordFindings = yield* Effect.forEach(
    [{ zone: "dsqrDev", name: mailHostname, type: "A", content: mailIpv4 } as const, ...dnsRecords],
    (record) => compareRecord({ ...record, proxied: false }),
    { concurrency: 4 },
  )
  const settingFindings = yield* Effect.forEach(
    (Object.keys(zones) as ReadonlyArray<Zone>).flatMap((zone) =>
      Object.entries(zoneSettings).map(([id, value]) => [zone, id, value] as const),
    ),
    ([zone, id, value]) => compareSetting(zone, id, value),
    { concurrency: 4 },
  )

  const findings: ReadonlyArray<Finding> = [
    ...tunnelFindings.flat(),
    ...recordFindings,
    ...settingFindings,
    yield* compareBucket(backupBucket),
  ]
  for (const { differences, resource } of findings) {
    yield* Console.log(`${differences.length === 0 ? "same     " : "DIFFERENT"}  ${resource}`)
    for (const line of differences) yield* Console.log(`             ${line}`)
  }

  const different = findings.filter(({ differences }) => differences.length > 0).length
  yield* Console.log(`\n${findings.length} compared, ${different} different.`)
  if (different > 0) {
    return yield* new ComparisonFailed({
      message: `${different} resource(s) differ from config.ts.`,
    })
  }
})

program.pipe(Effect.provide(FetchHttpClient.layer), NodeRuntime.runMain)
