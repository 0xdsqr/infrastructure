// The parts of the Proxmox VE API that this repo uses.
// Reference: https://pve.proxmox.com/pve-docs/api-viewer/
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"

import { ApiError, decode, send } from "#packages/core"

const credentials = Config.all({
  url: Config.String("PROXMOX_BASE_URL"),
  user: Config.String("PROXMOX_USER"),
  tokenId: Config.String("PROXMOX_TOKEN_ID"),
  tokenSecret: Config.Redacted("PROXMOX_TOKEN_SECRET"),
})

const Machines = Schema.Struct({
  data: Schema.Array(Schema.Struct({ vmid: Schema.Finite, status: Schema.String })),
})
const MachineConfig = Schema.Struct({
  data: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite])),
})
const Pending = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      pending: Schema.optional(Schema.Unknown),
      delete: Schema.optional(Schema.Unknown),
    }),
  ),
})
// Slow changes answer with the ID of a task to wait for.
const Started = Schema.Struct({ data: Schema.NullOr(Schema.String) })
const Task = Schema.Struct({
  data: Schema.Struct({ status: Schema.String, exitstatus: Schema.optional(Schema.String) }),
})

export type Machine = { readonly node: string; readonly vmId: number }
export type MachineConfig = (typeof MachineConfig.Type)["data"]
export type Settings = Readonly<Record<string, string>>

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient

  const call = Effect.fn("Proxmox.call")(function* (
    method: Parameters<typeof send>[0],
    path: string,
    form?: Settings,
  ) {
    const { tokenId, tokenSecret, url, user } = yield* credentials.pipe(
      Effect.mapError((error) => new ApiError({ message: `Proxmox: ${error.message}` })),
    )
    if (!url.startsWith("https://")) {
      return yield* new ApiError({ message: "Proxmox: PROXMOX_BASE_URL must start with https://" })
    }
    // The URL may be given with or without the API path.
    const host = url.replace(/\/*(api2\/json)?\/*$/, "")
    const { body } = yield* send(method, `${host}/api2/json${path}`, {
      headers: { authorization: `PVEAPIToken=${user}!${tokenId}=${Redacted.value(tokenSecret)}` },
      ...(form === undefined ? {} : { form }),
    }).pipe(Effect.provideService(HttpClient.HttpClient, http))
    return body
  })

  const machinePath = ({ node, vmId }: Machine) => `/nodes/${node}/qemu/${vmId}`

  // Checks every 2 seconds for up to 30 minutes: a full clone copies the whole disk.
  const waitForTask = Effect.fn("Proxmox.waitForTask")(function* (node: string, task: string) {
    const { data } = yield* call(
      "GET",
      `/nodes/${node}/tasks/${encodeURIComponent(task)}/status`,
    ).pipe(
      Effect.flatMap(decode(Task, "Proxmox task")),
      Effect.repeat({
        until: ({ data: { status } }) => status === "stopped",
        schedule: Schedule.spaced("2 seconds"),
        times: 900,
      }),
    )
    const result = data.exitstatus ?? "still running"
    if (result !== "OK" && !result.startsWith("WARNINGS")) {
      return yield* new ApiError({ message: `Proxmox task ${task}: ${result}` })
    }
  })

  const change = Effect.fn("Proxmox.change")(function* (
    node: string,
    method: "POST" | "PUT",
    path: string,
    form: Settings = {},
  ) {
    const body = yield* call(method, path, form)
    const { data } = yield* decode(Started, "Proxmox change")(body)
    if (data !== null) yield* waitForTask(node, data)
  })

  return {
    /** The settings and status of a VM, or `undefined` if the node has no such VM. */
    getMachine: Effect.fn("Proxmox.getMachine")(function* (machine: Machine) {
      // Asking for a missing VM is a server error, so look in the list first.
      const { data: machines } = yield* call("GET", `/nodes/${machine.node}/qemu`).pipe(
        Effect.flatMap(decode(Machines, "Proxmox VM list")),
      )
      const found = machines.find(({ vmid }) => vmid === machine.vmId)
      if (found === undefined) return undefined
      const { data: config } = yield* call("GET", `${machinePath(machine)}/config`).pipe(
        Effect.flatMap(decode(MachineConfig, `Proxmox VM ${machine.vmId}`)),
      )
      return { config, running: found.status === "running" }
    }),

    /** Settings that are saved but only take effect after a restart. */
    getPending: (machine: Machine) =>
      call("GET", `${machinePath(machine)}/pending`).pipe(
        Effect.flatMap(decode(Pending, "Proxmox pending settings")),
        Effect.map(({ data }) =>
          data
            .filter((item) => item.pending !== undefined || item.delete !== undefined)
            .map(({ key }) => key),
        ),
      ),

    /** Make a full, independent copy of a template. Refused if the VM ID is taken. */
    clone: (
      templateVmId: number,
      { node, vmId }: Machine,
      target: { readonly name: string; readonly storage: string },
    ) =>
      change(node, "POST", `${machinePath({ node, vmId: templateVmId })}/clone`, {
        newid: String(vmId),
        full: "1",
        ...target,
      }),

    configure: (machine: Machine, settings: Settings) =>
      change(machine.node, "POST", `${machinePath(machine)}/config`, settings),

    growDisk: (machine: Machine, disk: string, sizeGiB: number) =>
      change(machine.node, "PUT", `${machinePath(machine)}/resize`, { disk, size: `${sizeGiB}G` }),

    start: (machine: Machine) =>
      change(machine.node, "POST", `${machinePath(machine)}/status/start`),
  }
})

export class Proxmox extends Context.Service<Proxmox, Effect.Success<typeof make>>()(
  "Proxmox.Client",
) {
  static readonly layer = Layer.effect(Proxmox, make)
}
