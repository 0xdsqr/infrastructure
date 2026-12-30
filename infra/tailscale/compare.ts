// Read-only: compares config.ts with the live tailnet, and has Tailscale check the
// declared policy and run its tests. Auth keys are left out: Alchemy creates its own.
import { NodeRuntime } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { difference, report } from "../compare.ts"
import { Tailscale } from "../plugins/tailscale/index.ts"
import { tailscale, tailscaleAdminUser } from "./config.ts"

const program = Effect.gen(function* () {
  const { getDevice, getPolicy, validatePolicy } = yield* Tailscale
  const declared = tailscale.createPolicy({ adminUser: tailscaleAdminUser })

  yield* validatePolicy(declared)
  const { policy } = yield* getPolicy
  const live = (policy ?? {}) as Readonly<Record<string, unknown>>
  const sections = new Set([...Object.keys(declared), ...Object.keys(live)])

  const devices = yield* Effect.forEach(
    Object.values(tailscale.deviceTagSpecs),
    Effect.fn(function* ({ deviceId, resourceName, tags }) {
      const device = yield* getDevice(deviceId)
      return {
        resource: `${resourceName} (${device?.name ?? deviceId})`,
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
        difference(section, (declared as Record<string, unknown>)[section], live[section]),
      ),
    },
    ...devices,
  ])
})

program.pipe(
  Effect.provide(Tailscale.layer.pipe(Layer.provide(FetchHttpClient.layer))),
  NodeRuntime.runMain,
)
