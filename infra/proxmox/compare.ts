// Read-only: compares config.ts with the live VMs.
import { NodeRuntime } from "@effect/platform-node"
import { Console, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { report } from "../compare.ts"
import {
  findChanges,
  findExtraDevices,
  findExtraOptions,
  Proxmox,
} from "../plugins/proxmox/index.ts"
import { virtualMachines } from "./config.ts"

// Declared, unique to each VM, or private.
const skipped =
  /^(name|tags|cores|sockets|memory|onboot|agent|net0|ide[23]|scsi\d+|citype|cicustom|ipconfig0|digest|meta|smbios1|vmgenid)$/
const nameOnly = /^(description|sshkeys|cipassword|ciuser|args|hookscript)$/

const program = Effect.gen(function* () {
  const { getMachine } = yield* Proxmox
  const machines = yield* Effect.forEach(
    Object.entries(virtualMachines),
    ([id, vm]) => Effect.map(getMachine(vm), (live) => ({ id, vm, live })),
    { concurrency: 4 },
  )

  // Settings that config.ts says nothing about. Alchemy leaves them alone.
  const others = new Map<string, Array<string>>()
  for (const { id, live, vm } of machines) {
    if (live === undefined) continue
    const settings = [
      ...Object.entries(live.config)
        .filter(([key]) => !skipped.test(key) && !(key in vm.options))
        .map(([key, value]) => (nameOnly.test(key) ? `${key} (value hidden)` : `${key}: ${value}`)),
      ...findExtraOptions(vm, live.config),
    ]
    for (const setting of settings) others.set(setting, [...(others.get(setting) ?? []), id])
  }
  yield* Console.log("Live settings that are not declared:")
  for (const [setting, ids] of [...others].toSorted()) {
    yield* Console.log(
      `  ${setting}  [${ids.length === machines.length ? "all VMs" : ids.join(", ")}]`,
    )
  }

  // What a new VM starts from.
  for (const [vmId, node] of new Map(machines.map(({ vm }) => [vm.templateVmId, vm.node]))) {
    const template = yield* getMachine({ node, vmId })
    yield* Console.log(`Template ${vmId}:${template === undefined ? " not found" : ""}`)
    for (const [key, value] of Object.entries(template?.config ?? {}).toSorted()) {
      if (/^(digest|meta|smbios1|vmgenid)$/.test(key)) continue
      yield* Console.log(`  ${key}${nameOnly.test(key) ? " (value hidden)" : `: ${value}`}`)
    }
  }
  yield* Console.log("")

  yield* report(
    machines.map(({ id, live, vm }) => ({
      resource: `${id} (VM ${vm.vmId})`,
      differences:
        live === undefined
          ? [`not on ${vm.node}, or the token cannot see it`]
          : [
              ...findChanges(vm, live).map(({ text }) => text),
              ...findExtraDevices(vm, live.config).map((key) => `${key}: not declared`),
            ],
    })),
  )
})

program.pipe(
  Effect.provide(Proxmox.layer.pipe(Layer.provide(FetchHttpClient.layer))),
  NodeRuntime.runMain,
)
