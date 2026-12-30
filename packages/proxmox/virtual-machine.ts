import { Resource } from "alchemy"
import { Unowned } from "alchemy/AdoptPolicy"
import { isResolved } from "alchemy/Diff"
import * as Provider from "alchemy/Provider"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

import { Proxmox } from "./client.ts"
import type { Providers } from "./index.ts"
import { findChanges, type Change, type VirtualMachineProps } from "./settings.ts"

/**
 * A VM cloned from a cloud-init template.
 *
 * Changes are made in place. Alchemy never restarts a VM, and refuses to delete
 * one, to recreate one that is missing, or to shrink or move a disk.
 */
export type VirtualMachine = Resource<
  "Proxmox.VirtualMachine",
  VirtualMachineProps,
  { readonly node: string; readonly vmId: number; readonly name: string },
  never,
  Providers
>

export const VirtualMachine = Resource<VirtualMachine>("Proxmox.VirtualMachine")

export class VirtualMachineError extends Data.TaggedError("VirtualMachineError")<{
  readonly message: string
}> {}

const attributes = ({ name, node, vmId }: VirtualMachineProps) => ({ name, node, vmId })

const list = (changes: ReadonlyArray<Change>) => changes.map(({ text }) => `  ${text}`).join("\n")

const refuseUnfixable = Effect.fn("VirtualMachine.refuseUnfixable")(function* (
  id: string,
  changes: ReadonlyArray<Change>,
) {
  const unfixable = changes.filter((change) => !change.set && !change.grow && !change.start)
  if (unfixable.length > 0) {
    return yield* new VirtualMachineError({
      message: `${id}: Alchemy does not make these changes. Nothing was written.\n${list(unfixable)}`,
    })
  }
})

export const VirtualMachineProvider = () =>
  Provider.succeed(VirtualMachine, {
    nuke: { skip: true },
    list: () => Effect.succeed([]),

    // Only a VM that already matches is taken over without --adopt.
    read: Effect.fn(function* ({ fqn, olds, output }) {
      const live = yield* Proxmox.use(({ getMachine }) => getMachine(olds))
      if (live === undefined) return undefined
      const changes = findChanges(olds, live)
      if (output !== undefined || changes.length === 0) return attributes(olds)
      yield* Effect.logWarning(`${fqn} differs from the live VM:\n${list(changes)}`)
      return Unowned(attributes(olds))
    }),

    diff: Effect.fn(function* ({ fqn, news, output }) {
      if (!isResolved(news) || output === undefined) return undefined
      if (news.vmId !== output.vmId || news.node !== output.node) {
        return { action: "replace" } as const
      }
      const live = yield* Proxmox.use(({ getMachine }) => getMachine(news))
      if (live === undefined) {
        return yield* new VirtualMachineError({
          message: `${fqn}: VM ${news.vmId} is not on ${news.node}, or the token cannot see it. It is not recreated, because the new VM would be empty.`,
        })
      }
      const changes = findChanges(news, live)
      if (changes.length === 0) return undefined
      yield* refuseUnfixable(fqn, changes)
      yield* Effect.logWarning(`${fqn} will change:\n${list(changes)}`)
      return { action: "update" } as const
    }),

    reconcile: Effect.fn(function* ({ fqn, news }) {
      const proxmox = yield* Proxmox
      const before = yield* proxmox.getMachine(news)
      if (before === undefined) {
        const [{ storage }] = news.disks
        yield* proxmox.clone(news.templateVmId, news, { name: news.name, storage })
      }

      let live = before ?? (yield* proxmox.getMachine(news))
      let changes: ReadonlyArray<Change> = []
      // Twice, because Proxmox can overwrite the boot order while it adds a CD drive.
      for (let round = 0; round < 2; round++) {
        if (live === undefined) {
          return yield* new VirtualMachineError({ message: `${fqn}: the new VM did not appear.` })
        }
        changes = findChanges(news, live)
        yield* refuseUnfixable(fqn, changes)
        const settings = Object.assign({}, ...changes.map(({ set }) => set))
        if (Object.keys(settings).length === 0) break
        // The digest makes Proxmox refuse if someone edited the VM since we read it.
        const digest = live.config["digest"]
        yield* proxmox.configure(news, {
          ...settings,
          ...(digest === undefined ? {} : { digest: String(digest) }),
        })
        live = yield* proxmox.getMachine(news)
      }

      for (const { grow } of changes) {
        if (grow) yield* proxmox.growDisk(news, grow.disk, grow.sizeGiB)
      }
      if (changes.some(({ start }) => start)) yield* proxmox.start(news)

      const after = yield* proxmox.getMachine(news)
      const left = after === undefined ? [] : findChanges(news, after)
      if (after === undefined || left.length > 0) {
        return yield* new VirtualMachineError({
          message: `${fqn} was changed, but still differs:\n${list(left)}`,
        })
      }
      const pending = yield* proxmox.getPending(news)
      if (pending.length > 0) {
        yield* Effect.logWarning(`${fqn}: restart the VM to apply ${pending.join(", ")}.`)
      }
      return attributes(news)
    }),

    // Succeeds only once the VM is gone, so no plan can destroy its disks.
    delete: Effect.fn(function* ({ fqn, output }) {
      const live = yield* Proxmox.use(({ getMachine }) => getMachine(output))
      if (live !== undefined) {
        return yield* new VirtualMachineError({
          message: `${fqn}: Alchemy does not delete VMs. Remove VM ${output.vmId} in Proxmox first.`,
        })
      }
    }),
  })
