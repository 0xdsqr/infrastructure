// Every VM on the Proxmox host. Once this stack has been deployed, do not run the
// Pulumi stack for Proxmox (named `pulumi`) on master: whichever tool ran last
// would win.
//
// The plan checks the live VMs and prints what it would change.
import * as Alchemy from "alchemy"
import { protect } from "alchemy/RemovalPolicy"
import * as Effect from "effect/Effect"

import * as Proxmox from "../plugins/proxmox/index.ts"
import { state } from "../state.ts"
import { virtualMachines } from "./config.ts"

const program = Effect.gen(function* () {
  for (const [id, vm] of Object.entries(virtualMachines)) {
    yield* Proxmox.VirtualMachine(id, vm)
  }
})

export default Alchemy.Stack(
  "proxmox",
  { providers: Proxmox.providers(), state },
  // Refuse any plan that would replace or delete a VM.
  program.pipe(protect()),
)
