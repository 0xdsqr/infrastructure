// Read-only: compares config.ts with the live Vault.
import { NodeRuntime } from "@effect/platform-node"
import { Console, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { report } from "../compare.ts"
import type { Setting } from "../plugins/setting.ts"
import { auditDevice } from "../plugins/vault/audit-device.ts"
import { configuration } from "../plugins/vault/configuration.ts"
import { Vault } from "../plugins/vault/index.ts"
import { mount } from "../plugins/vault/mount.ts"
import { policy } from "../plugins/vault/policy.ts"
import { role } from "../plugins/vault/role.ts"
import { rootCertificate } from "../plugins/vault/root-certificate.ts"
import { kv } from "./config.ts"
import * as declared from "./resources.ts"
import { secretPaths } from "./secret-paths.ts"
import { validate } from "./validate.ts"

type Live = Readonly<Record<string, unknown>>

const check = <Props, Value>(
  records: Readonly<Record<string, Props>>,
  { differences, read }: Setting<Props, Value, Vault, Vault>,
) =>
  Effect.forEach(
    Object.entries(records),
    ([resource, props]) =>
      Effect.map(read(props), (live) => ({
        resource,
        props,
        live,
        differences: live === undefined ? ["does not exist"] : differences(props, live),
      })),
    { concurrency: 4 },
  )

const isSet = (value: unknown) =>
  !(value === null || value === "" || value === 0 || value === false) &&
  !(typeof value === "object" && Object.keys(value).length === 0)

// The value belongs to the Cloudflare stack, so the plan compares it.
const checkTunnelToken = Effect.gen(function* () {
  const { path } = secretPaths.indigoCloudflareTunnel
  const live = yield* Vault.use(({ read }) => read(`${kv.path}/data/${path}`))
  const fields = Object.keys(live?.["data"] ?? {}).join(", ")
  return {
    resource: "indigo-cloudflare-tunnel-token (field names only)",
    differences: fields === "token" ? [] : [`fields: declared token, live ${fields || "none"}`],
  }
})

const program = Effect.gen(function* () {
  yield* validate
  const settings = [
    ...(yield* check(declared.configurations, configuration)),
    ...(yield* check(declared.roles, role)),
  ]

  // Settings that resources.ts says nothing about.
  const others = new Map<string, Array<string>>()
  for (const { live, props, resource } of settings) {
    for (const [key, value] of Object.entries<unknown>((live ?? {}) satisfies Live)) {
      if (key in props.values || !isSet(value)) continue
      const setting = `${key}: ${JSON.stringify(value)}`
      others.set(setting, [...(others.get(setting) ?? []), resource])
    }
  }
  yield* Console.log("Live settings that are not declared:")
  for (const [setting, ids] of [...others].toSorted()) {
    const names = ids.length > 3 ? `${ids.length} resources` : ids.join(", ")
    yield* Console.log(`  ${setting}  [${names}]`)
  }
  yield* Console.log("")

  yield* report([
    ...(yield* check(declared.mounts, mount)),
    ...(yield* check(declared.auditDevices, auditDevice)),
    ...(yield* check(declared.rootCertificates, rootCertificate)),
    ...(yield* check(declared.policies, policy)),
    ...settings,
    yield* checkTunnelToken,
  ])
})

program.pipe(
  Effect.provide(Vault.layer.pipe(Layer.provide(FetchHttpClient.layer))),
  NodeRuntime.runMain,
)
