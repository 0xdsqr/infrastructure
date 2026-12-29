// PLAN ONLY. Pulumi (on master) still owns every resource here, so do not run
// `alchemy deploy` or `alchemy destroy` against this stack yet. Tunnels and
// zone settings carry no ownership marker: a deploy would adopt them silently,
// even without --adopt.
//
// For an adopted resource, `alchemy plan` compares this file with itself, not
// with the live values. "update" means "found it, will take it over"; it does
// not mean the live settings match. "create" or "replace" means stop.
//
// The R2 backup bucket is left out on purpose. Adopting it clears any CORS,
// lifecycle or custom domain settings that are not declared, so its live
// settings have to be recorded first.
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Output from "alchemy/Output"
import { protect } from "alchemy/RemovalPolicy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"

import {
  dnsRecords,
  mailHostname,
  tunnels,
  zones,
  zoneSettings,
  type TunnelSpec,
  type Zone,
} from "./config.ts"

type ZoneIds = Readonly<Record<Zone, string>>

const loadZoneIds = Effect.gen(function* () {
  return {
    dsqrDev: yield* Config.String("CLOUDFLARE_DSQR_DEV_ZONE_ID"),
    fidaraIo: yield* Config.String("CLOUDFLARE_FIDARA_ZONE_ID"),
    tastingswithtayCom: yield* Config.String("CLOUDFLARE_TWT_ZONE_ID"),
  } satisfies ZoneIds
})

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

  // Look the tunnel up instead of using `tunnel.tunnelId`, so the plan knows
  // the ID up front, can find the existing CNAMEs, and fails if the tunnel is
  // missing. Switch to `tunnel.tunnelId` once the tunnel is adopted.
  const live = Cloudflare.Tunnel.Tunnel.lookup({ name: spec.name })

  yield* Effect.forEach(
    spec.ingressRules,
    ({ hostname, zone }) =>
      Cloudflare.DNS.Record(`cname-${hostname}`, {
        zoneId: zoneIds[zone],
        name: hostname,
        type: "CNAME",
        content: Output.interpolate`${live.tunnelId}.cfargotunnel.com`,
        proxied: true,
      }),
    { discard: true },
  )

  return tunnel.tunnelId
})

const program = Effect.gen(function* () {
  const zoneIds = yield* loadZoneIds
  // Read from the Hetzner stack once that has moved over.
  const mailIpv4 = yield* Config.String("HETZNER_MAIL_IPV4")

  const gatewayTunnelId = yield* tunnelEdge("gateway", tunnels.gateway, zoneIds)
  const indigoTunnelId = yield* tunnelEdge("indigo", tunnels.indigo, zoneIds)

  yield* Cloudflare.DNS.Record("mail-a", {
    zoneId: zoneIds.dsqrDev,
    name: mailHostname,
    type: "A",
    content: mailIpv4,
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
  {
    providers: Cloudflare.providers(),
    // Plans never write state. Move to a remote, encrypted store before the
    // first deploy: tunnel tokens end up in state.
    state: Alchemy.localState(),
  },
  // Refuse any plan that would replace or delete a resource in this stack.
  program.pipe(protect()),
)
