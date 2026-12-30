// Alchemy manages every resource here. Pulumi (on master) still lists them in its
// state, so do not run its Cloudflare stack: whichever tool ran last would win.
// That stack is retired once the Vault stack, which reads the tunnel token from
// its outputs, has moved over.
//
// The plan compares this file with Alchemy's state, not with the live values.
// Run `npm run compare:cloudflare` to check those.
//
// The R2 backup bucket has its own stack and token: see backups.run.ts.
import * as Cloudflare from "@alchemy.run/cloudflare"
import { Server } from "@alchemy.run/hetzner"
import * as Alchemy from "alchemy"
import * as Output from "alchemy/Output"
import { protect } from "alchemy/RemovalPolicy"
import * as Effect from "effect/Effect"

import { state } from "../state.ts"
import {
  dnsRecords,
  mailHostname,
  tunnels,
  zones,
  zoneSettings,
  type TunnelSpec,
  type Zone,
} from "./config.ts"
import { environment } from "./environment.ts"

type ZoneIds = Readonly<Record<Zone, string>>

const tunnelEdge = Effect.fn("Cloudflare.tunnelEdge")(function* (
  id: string,
  spec: TunnelSpec,
  zoneIds: ZoneIds,
) {
  // tunnelSecret is left out: the live tunnel keeps its secret, and adding or
  // changing one later makes Alchemy replace the tunnel.
  const tunnel = yield* Cloudflare.Tunnel.Tunnel(`${id}-tunnel`, {
    name: spec.name,
    configSrc: "cloudflare",
    ingress: [
      ...spec.ingressRules.map(({ hostname, originRequest, service }) => ({
        hostname,
        service,
        originRequest,
      })),
      { service: spec.defaultService },
    ],
  })

  yield* Effect.forEach(
    spec.ingressRules,
    ({ hostname, zone }) =>
      Cloudflare.DNS.Record(`cname-${hostname}`, {
        zoneId: zoneIds[zone],
        name: hostname,
        type: "CNAME",
        content: Output.interpolate`${tunnel.tunnelId}.cfargotunnel.com`,
        proxied: true,
      }),
    { discard: true },
  )

  return tunnel.tunnelId
})

const program = Effect.gen(function* () {
  const { zoneIds } = yield* environment
  // Read from the state of the Hetzner stack, which has to be deployed first.
  const mailServer = yield* Server.ref("mail-vps", { stack: "hetzner-mail" })

  const gatewayTunnelId = yield* tunnelEdge("gateway", tunnels.gateway, zoneIds)
  const indigoTunnelId = yield* tunnelEdge("indigo", tunnels.indigo, zoneIds)

  yield* Cloudflare.DNS.Record("mail-a", {
    zoneId: zoneIds.dsqrDev,
    name: mailHostname,
    type: "A",
    content: Output.interpolate`${mailServer.ipv4}`,
    proxied: false,
  })

  yield* Effect.forEach(
    dnsRecords,
    ({ id, zone, ...record }) =>
      Cloudflare.DNS.Record(id, { ...record, zoneId: zoneIds[zone], proxied: false }),
    { discard: true },
  )

  for (const zone of Object.keys(zones) as ReadonlyArray<Zone>) {
    for (const [settingId, value] of Object.entries(zoneSettings)) {
      yield* Cloudflare.Zone.Setting(`${zone}-${settingId}`, {
        zoneId: zoneIds[zone],
        settingId,
        value,
      })
    }
  }

  return { gatewayTunnelId, indigoTunnelId }
})

export default Alchemy.Stack(
  "cloudflare-edge",
  { providers: Cloudflare.providers(), state },
  // Refuse any plan that would replace or delete a resource in this stack.
  program.pipe(protect()),
)
