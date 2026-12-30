// The mail server. Once this stack has been deployed, do not run the Pulumi
// `hetzner` stack on master: whichever tool ran last would win.
//
// Run `npm run compare:hetzner` first. The plan does not check the live server.
import * as Hetzner from "@alchemy.run/hetzner"
import * as Alchemy from "alchemy"
import { protect } from "alchemy/RemovalPolicy"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { ReverseDns, ReverseDnsProvider } from "../plugins/hetzner/reverse-dns.ts"
import { state } from "../state.ts"
import { mailFirewall, mailHostname, mailServer, sshKeyName } from "./config.ts"

const program = Effect.gen(function* () {
  const sshKey = Hetzner.SshKey.lookup({ name: sshKeyName })

  // `firewalls` is left out here because the firewall owns that link. Setting it
  // on both sides would make them depend on each other.
  const server = yield* Hetzner.Server("mail-vps", { ...mailServer, sshKeys: [sshKey] })

  // Without `applyTo`, Alchemy takes the firewall off every server.
  yield* Hetzner.Firewall("mail-firewall", { ...mailFirewall, applyTo: [server] })

  yield* ReverseDns("mail-ipv4-rdns", { serverId: server.id, hostname: mailHostname })

  return { serverId: server.id, ipv4: server.ipv4, ipv6: server.ipv6 }
})

export default Alchemy.Stack(
  "hetzner-mail",
  { providers: ReverseDnsProvider().pipe(Layer.provideMerge(Hetzner.providers())), state },
  // Refuse any plan that would replace or delete the server.
  program.pipe(protect()),
)
