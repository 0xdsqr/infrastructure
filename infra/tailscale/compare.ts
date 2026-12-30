// Read-only: compares config.ts with the live tailnet, and has Tailscale check the
// declared policy and run its tests. Auth keys are left out: Alchemy creates its own.
import { NodeRuntime } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { difference, report } from "#packages/core"
import { Tailscale } from "#packages/tailscale"
import { deviceTags, policy } from "./config.ts"

const program = Effect.gen(function* () {
  const { getDevice, getPolicy, validatePolicy } = yield* Tailscale
  const declared: Readonly<Record<string, unknown>> = policy

  yield* validatePolicy(declared)
  const live = ((yield* getPolicy).policy ?? {}) as Readonly<Record<string, unknown>>
  const sections = new Set([...Object.keys(declared), ...Object.keys(live)])

  const devices = yield* Effect.forEach(
    Object.entries(deviceTags),
    Effect.fn(function* ([id, { deviceId, tags }]) {
      const device = yield* getDevice(deviceId)
      return {
        resource: `${id} (${device?.name ?? deviceId})`,
        differences:
          device === undefined
            ? ["no live device with this ID"]
            : difference("tags", tags.toSorted(), device.tags?.toSorted()),
      }
    }),
    { concurrency: 4 },
  )

  yield* report([
    {
      resource: "policy",
      differences: [...sections].flatMap((section) =>
        difference(section, declared[section], live[section]),
      ),
    },
    ...devices,
  ])
})

program.pipe(
  Effect.provide(Tailscale.layer.pipe(Layer.provide(FetchHttpClient.layer))),
  NodeRuntime.runMain,
)
