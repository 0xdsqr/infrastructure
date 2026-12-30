// Read-only: compares config.ts with the live Hetzner settings.
import { CredentialsFromEnv } from "@alchemy.run/hetzner"
import { listFirewalls } from "@distilled.cloud/hetzner/firewalls"
import { listServers } from "@distilled.cloud/hetzner/servers"
import { listSshKeys } from "@distilled.cloud/hetzner/ssh_keys"
import { NodeRuntime } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { ComparisonFailed, difference, report } from "#packages/core"
import { mailFirewall, mailHostname, mailServer, sshKeyName } from "./config.ts"

// Alchemy adds `alchemy.*` labels of its own when it takes a resource over.
const ownLabels = (labels: Readonly<Record<string, string | undefined>>) =>
  Object.fromEntries(
    Object.entries(labels)
      .filter(([name]) => !name.startsWith("alchemy."))
      .toSorted(),
  )

// The order of rules means nothing to Hetzner. If only that differs, the first
// deploy rewrites the same rules in the order of config.ts.
const sortRules = <
  Rule extends {
    readonly sourceIps: ReadonlyArray<string>
    readonly description?: string | null | undefined
  },
>(
  rules: ReadonlyArray<Rule>,
) =>
  rules
    .map((rule) => ({ ...rule, sourceIps: rule.sourceIps.toSorted() }))
    .toSorted((a, b) => (a.description ?? "").localeCompare(b.description ?? ""))

const program = Effect.gen(function* () {
  const { servers } = yield* listServers({ name: mailServer.name })
  const { firewalls } = yield* listFirewalls({ name: mailFirewall.name })
  const { ssh_keys: sshKeys } = yield* listSshKeys({ name: sshKeyName })
  const [server] = servers
  const [firewall] = firewalls
  if (server === undefined || firewall === undefined) {
    return yield* new ComparisonFailed({
      message: `No live ${server === undefined ? "server" : "firewall"} with the declared name.`,
    })
  }

  yield* report([
    {
      resource: `server ${mailServer.name}`,
      differences: [
        ...difference("type", mailServer.serverType, server.server_type.name),
        ...difference("location", mailServer.location, server.location.name),
        ...difference("image", mailServer.image, server.image?.name),
        ...difference("labels", mailServer.labels, ownLabels(server.labels)),
        ...difference("public IPv4", mailServer.enableIpv4, server.public_net.ipv4 !== null),
        ...difference("public IPv6", mailServer.enableIpv6, server.public_net.ipv6 !== null),
        // Alchemy has no option for backups, so only this check notices them.
        ...difference("backups", false, server.backup_window !== null),
        ...difference("delete protection", mailServer.deleteProtection, server.protection.delete),
        ...difference("rebuild protection", mailServer.deleteProtection, server.protection.rebuild),
        ...difference(
          "firewalls",
          [firewall.id],
          server.public_net.firewalls?.map(({ id }) => id),
        ),
      ],
    },
    {
      resource: `firewall ${mailFirewall.name}`,
      differences: [
        ...difference("labels", mailFirewall.labels, ownLabels(firewall.labels ?? {})),
        ...difference(
          "rules",
          sortRules(mailFirewall.rules),
          sortRules(
            firewall.rules.map((rule) => ({
              direction: rule.direction,
              protocol: rule.protocol,
              port: rule.port,
              sourceIps: rule.source_ips ?? [],
              destinationIps: rule.destination_ips?.length ? rule.destination_ips : undefined,
              description: rule.description,
            })),
          ),
        ),
        // Attached by server, and to nothing else.
        ...difference(
          "applied to",
          [{ type: "server", id: server.id }],
          firewall.applied_to.map(({ server: target, type }) => ({ type, id: target?.id })),
        ),
      ],
    },
    {
      resource: `reverse DNS ${mailHostname}`,
      differences: difference("hostname", mailHostname, server.public_net.ipv4?.dns_ptr),
    },
    {
      resource: `SSH key ${sshKeyName}`,
      differences: sshKeys.length === 1 ? [] : ["no live SSH key with this name"],
    },
  ])
})

program.pipe(
  Effect.provide(Layer.merge(CredentialsFromEnv, FetchHttpClient.layer)),
  NodeRuntime.runMain,
)
