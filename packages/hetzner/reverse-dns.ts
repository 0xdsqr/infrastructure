// The hostname that a server's public IPv4 address resolves back to. Mail servers
// need it; @alchemy.run/hetzner does not cover it.
import { waitForAction } from "@alchemy.run/hetzner"
import { changeServerDnsPtr } from "@distilled.cloud/hetzner/server_actions"
import { getServer } from "@distilled.cloud/hetzner/servers"
import { Resource } from "alchemy"
import * as Effect from "effect/Effect"

import { settingProvider } from "#packages/core"

export type ReverseDns = Resource<
  "Hetzner.ReverseDns",
  { readonly serverId: number; readonly hostname: string },
  { readonly ipv4: string; readonly hostname: string | null }
>

export const ReverseDns = Resource<ReverseDns>("Hetzner.ReverseDns")

export const ReverseDnsProvider = () =>
  settingProvider(ReverseDns, {
    read: Effect.fn("ReverseDns.read")(function* ({ serverId }) {
      const found = yield* getServer({ id: serverId }).pipe(
        Effect.catchTag("NotFound", () => Effect.undefined),
      )
      const address = found?.server?.public_net.ipv4
      return address ? { ipv4: address.ip, hostname: address.dns_ptr } : undefined
    }),
    differences: ({ hostname }, live) =>
      live.hostname === hostname ? [] : [`declared ${hostname}, live ${live.hostname}`],
    write: Effect.fn("ReverseDns.write")(function* ({ hostname, serverId }, live) {
      if (live === undefined) return
      const { action } = yield* changeServerDnsPtr({
        id: serverId,
        ip: live.ipv4,
        dns_ptr: hostname,
      })
      yield* waitForAction(action)
    }),
  })
