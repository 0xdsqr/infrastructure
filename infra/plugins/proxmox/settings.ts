// Translates between a declared VM and Proxmox's own settings, which are strings
// such as `net0: virtio=02:00:00:00:11:40,bridge=vmbr0,tag=30`.
import type { MachineConfig, Settings } from "./client.ts"

export type Disk = {
  /** Where the disk is plugged in, such as `scsi0`. The first disk is the boot disk. */
  readonly interface: string
  readonly storage: string
  /** Can grow, never shrink. */
  readonly sizeGiB: number
  readonly discard?: boolean
  readonly backup?: boolean
  readonly replicate?: boolean
  readonly serial?: string
}

export type VirtualMachineProps = {
  readonly node: string
  readonly vmId: number
  readonly name: string
  readonly tags: ReadonlyArray<string>
  readonly cores: number
  readonly memoryMiB: number
  readonly network: {
    readonly bridge: string
    readonly vlan: number
    /** Left out: Proxmox picks one when the VM is created. */
    readonly mac?: string
  }
  readonly disks: readonly [Disk, ...ReadonlyArray<Disk>]
  readonly cloudInit: { readonly storage: string; readonly userData: string }
  /** Any other setting, by the name and in the format that Proxmox uses. */
  readonly options: Settings
  /** Only used to create the VM. */
  readonly templateVmId: number
}

type Live = { readonly config: MachineConfig; readonly running: boolean }

/** One difference, and how to fix it. Without a fix, a person has to decide. */
export type Change = {
  readonly text: string
  readonly set?: Settings
  readonly grow?: { readonly disk: string; readonly sizeGiB: number }
  readonly start?: true
}

type Options = Readonly<Record<string, string>>

const text = (config: MachineConfig, key: string) =>
  config[key] === undefined ? undefined : String(config[key])

/** `virtio=02:00,bridge=vmbr0` and `local-lvm:vm-1-disk-0,size=32G`: the first part may have no name. */
const parse = (value: string, firstName: string): Options =>
  Object.fromEntries(
    value.split(",").map((part, index) => {
      const at = part.indexOf("=")
      return at === -1
        ? [index === 0 ? firstName : part, index === 0 ? part : "1"]
        : [part.slice(0, at), part.slice(at + 1)]
    }),
  )

const print = (options: Options, firstName: string) =>
  Object.entries(options)
    .map(([name, value]) => (name === firstName ? value : `${name}=${value}`))
    .join(",")

const unitsInGiB: Readonly<Record<string, number>> = { M: 1 / 1024, G: 1, T: 1024 }
const toGiB = (size: string | undefined) => {
  const [, amount, unit = ""] = /^([\d.]+)([MGT])$/.exec(size ?? "") ?? []
  return amount === undefined ? undefined : Number(amount) * (unitsInGiB[unit] ?? Number.NaN)
}

const diskOptions = ({ backup = true, discard = false, replicate = true, serial }: Disk) => ({
  discard: discard ? "on" : undefined,
  backup: backup ? undefined : "0",
  replicate: replicate ? undefined : "0",
  serial,
  // Always the default. A clone would otherwise keep what the template has.
  aio: undefined,
  cache: undefined,
  iothread: undefined,
  ssd: undefined,
})

// Proxmox writes a default either way: not at all, or in full.
const optionDefaults: Options = {
  aio: "io_uring",
  backup: "1",
  cache: "none",
  discard: "ignore",
  firewall: "0",
  iothread: "0",
  replicate: "1",
  ssd: "0",
}

const mergeOptions = (live: Options, declared: Readonly<Record<string, string | undefined>>) =>
  Object.fromEntries(
    Object.entries({ ...live, ...declared }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  )

const diskChanges = (config: MachineConfig, disk: Disk): ReadonlyArray<Change> => {
  const name = disk.interface
  const value = text(config, name)
  const declared = diskOptions(disk)
  if (value === undefined) {
    const options = mergeOptions({ volume: `${disk.storage}:${disk.sizeGiB}` }, declared)
    return [{ text: `${name}: missing`, set: { [name]: print(options, "volume") } }]
  }

  const live = parse(value, "volume")
  const storage = live["volume"]?.split(":")[0]
  const size = toGiB(live["size"])
  const changes: Array<Change> = []
  if (storage !== disk.storage) {
    changes.push({ text: `${name} storage: declared ${disk.storage}, live ${storage}` })
  }
  if (size !== disk.sizeGiB) {
    changes.push({
      text: `${name} size: declared ${disk.sizeGiB} GiB, live ${size ?? "unknown"} GiB`,
      ...(size !== undefined && size < disk.sizeGiB
        ? { grow: { disk: name, sizeGiB: disk.sizeGiB } }
        : {}),
    })
  }
  const different = Object.entries(declared).filter(
    ([option, wanted]) =>
      (wanted ?? optionDefaults[option]) !== (live[option] ?? optionDefaults[option]),
  )
  if (different.length > 0) {
    const names = different.map(
      ([option, wanted]) => `${option}=${wanted ?? "default"} (live ${live[option] ?? "default"})`,
    )
    changes.push({
      text: `${name} options: ${names.join(", ")}`,
      set: { [name]: print(mergeOptions(live, declared), "volume") },
    })
  }
  return changes
}

const networkChanges = (
  config: MachineConfig,
  { bridge, mac, vlan }: VirtualMachineProps["network"],
): ReadonlyArray<Change> => {
  const live = parse(text(config, "net0") ?? "", "model")
  const liveMac = live["virtio"]
  const matches =
    live["bridge"] === bridge &&
    live["tag"] === String(vlan) &&
    (live["firewall"] ?? optionDefaults["firewall"]) === optionDefaults["firewall"] &&
    liveMac !== undefined &&
    (mac === undefined || liveMac.toLowerCase() === mac.toLowerCase())
  if (matches) return []

  const { model: _, tag: _tag, bridge: _bridge, firewall: _off, virtio: _virtio, ...others } = live
  const address = mac ?? liveMac
  const wanted = [
    address === undefined ? "virtio" : `virtio=${address}`,
    print({ bridge, tag: String(vlan), ...others }, ""),
  ].join(",")
  return [{ text: `net0: declared ${wanted}, live ${text(config, "net0")}`, set: { net0: wanted } }]
}

// "none" is an empty drive, and "cdrom" is the drive of the host itself.
const isEmptyDrive = (value: string | undefined) => /^(none|cdrom)(,|$)/.test(value ?? "")

/** Everything in which the live VM differs from its declaration. */
export const findChanges = (
  vm: VirtualMachineProps,
  { config, running }: Live,
): ReadonlyArray<Change> => {
  const plain = (key: string, declared: string | number, fallback?: string) => {
    const live = text(config, key) ?? fallback
    return live === String(declared)
      ? []
      : [
          {
            text: `${key}: declared ${declared}, live ${live ?? "not set"}`,
            set: { [key]: String(declared) },
          },
        ]
  }

  const liveTags = (text(config, "tags") ?? "").split(/[;, ]+/).filter((tag) => tag !== "")
  const agent = parse(text(config, "agent") ?? "0", "enabled")
  const cloudInitDrive = parse(text(config, "ide2") ?? "", "volume")["volume"] ?? ""

  return [
    ...plain("name", vm.name),
    ...(new Set(vm.tags).symmetricDifference(new Set(liveTags)).size === 0
      ? []
      : [
          {
            text: `tags: declared ${vm.tags.join(";")}, live ${liveTags.join(";")}`,
            set: { tags: vm.tags.join(";") },
          },
        ]),
    ...plain("cores", vm.cores, "1"),
    ...plain("sockets", 1, "1"),
    ...plain("memory", vm.memoryMiB, "512"),
    ...plain("onboot", 1, "0"),
    ...(agent["enabled"] === "1" && (agent["type"] ?? "virtio") === "virtio"
      ? []
      : [{ text: "agent: declared enabled", set: { agent: "enabled=1,type=virtio" } }]),
    ...networkChanges(config, vm.network),
    ...vm.disks.flatMap((disk) => diskChanges(config, disk)),
    ...(cloudInitDrive === "" || isEmptyDrive(text(config, "ide2"))
      ? [{ text: "ide2: no cloud-init", set: { ide2: `${vm.cloudInit.storage}:cloudinit` } }]
      : cloudInitDrive.startsWith(`${vm.cloudInit.storage}:`) &&
          cloudInitDrive.includes("cloudinit")
        ? []
        : [
            {
              text: `ide2: declared cloud-init on ${vm.cloudInit.storage}, live ${cloudInitDrive}`,
            },
          ]),
    // Every VM has a CD drive here. What is in it does not matter.
    ...(text(config, "ide3") === undefined
      ? [{ text: "ide3: no CD drive", set: { ide3: "none,media=cdrom" } }]
      : []),
    ...Object.entries(vm.options).flatMap(([key, value]) => plain(key, value)),
    ...plain("citype", "nocloud"),
    ...plain("cicustom", `user=${vm.cloudInit.userData}`),
    ...plain("ipconfig0", "ip=dhcp"),
    ...(running ? [] : [{ text: "stopped: declared running", start: true as const }]),
  ]
}

/** Disks, network cards and passed-through devices that the declaration does not mention. */
export const findExtraDevices = (vm: VirtualMachineProps, config: MachineConfig) => {
  const declared = new Set(["net0", "ide2", ...vm.disks.map((disk) => disk.interface)])
  return Object.keys(config).filter(
    (key) =>
      /^(scsi|virtio|sata|ide|net|efidisk|tpmstate|unused|hostpci|usb)\d+$/.test(key) &&
      !declared.has(key) &&
      !isEmptyDrive(text(config, key)),
  )
}

/** Options of the declared disks and network card that the declaration does not mention. */
export const findExtraOptions = (vm: VirtualMachineProps, config: MachineConfig) => {
  const known = /^(volume|size|serial|virtio|bridge|tag)$/
  return ["net0", ...vm.disks.map((disk) => disk.interface)].flatMap((key) =>
    Object.entries(parse(text(config, key) ?? "", "volume"))
      .filter(([option]) => !known.test(option) && !(option in optionDefaults))
      .map(([option, value]) => `${key} ${option}: ${value}`),
  )
}
