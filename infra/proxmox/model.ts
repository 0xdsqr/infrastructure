import * as Schema from "effect/Schema"

const PositiveInteger = Schema.Int.check(Schema.isGreaterThan(0))
const VlanTag = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 4094 }))

const VmDataDisk = Schema.Struct({
  interface: Schema.NonEmptyString,
  datastoreId: Schema.NonEmptyString,
  sizeGiB: PositiveInteger,
  backup: Schema.optional(Schema.Boolean),
  discard: Schema.optional(Schema.Boolean),
  replicate: Schema.optional(Schema.Boolean),
  serial: Schema.optional(Schema.NonEmptyString),
})

export const VmSpec = Schema.Struct({
  name: Schema.NonEmptyString,
  resourceName: Schema.optional(Schema.NonEmptyString),
  vmId: PositiveInteger,
  nodeName: Schema.NonEmptyString,
  templateVmId: PositiveInteger,
  datastoreId: Schema.NonEmptyString,
  bridge: Schema.NonEmptyString,
  macAddress: Schema.optional(Schema.NonEmptyString),
  vlanTag: Schema.optional(VlanTag),
  cloudInitDiskDatastoreId: Schema.NonEmptyString,
  cloudInitUserDataFileId: Schema.NonEmptyString,
  cpuCores: Schema.optional(PositiveInteger),
  memoryMiB: Schema.optional(PositiveInteger),
  rootDiskSizeGiB: Schema.optional(PositiveInteger),
  discard: Schema.optional(Schema.Boolean),
  dataDisks: Schema.optional(Schema.Array(VmDataDisk)),
  tags: Schema.optional(Schema.Array(Schema.NonEmptyString)),
})
export type VmSpec = typeof VmSpec.Type

export const VmDefaults = Schema.Struct({
  cpuCores: PositiveInteger,
  memoryMiB: PositiveInteger,
  rootDiskSizeGiB: PositiveInteger,
  tags: Schema.Array(Schema.NonEmptyString),
})
export type VmDefaults = typeof VmDefaults.Type

export const VmInventory = Schema.Record(Schema.String, VmSpec)
export type VmInventory = typeof VmInventory.Type

export const decodeVmDefaults = Schema.decodeUnknownEffect(VmDefaults, {
  onExcessProperty: "error",
})

export const decodeVmInventory = Schema.decodeUnknownEffect(VmInventory, {
  onExcessProperty: "error",
})

// These tags are on the live VMs. Changing "pulumi" is a real change to each
// VM, so it stays until the Proxmox stack has moved over.
const baseServerTags = ["nixos", "server", "pulumi"] as const

export const tags = (...specificTags: ReadonlyArray<string>): string[] => [
  ...specificTags,
  ...baseServerTags,
]
