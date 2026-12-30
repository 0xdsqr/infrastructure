import type { VirtualMachineProps } from "#packages/proxmox"

// "pulumi" is left over from the tool that made these VMs. Only a label.
const tags = (...specific: ReadonlyArray<string>) => [...specific, "nixos", "server", "pulumi"]

const shared = {
  node: "pve",
  templateVmId: 9000,
  options: {
    balloon: "0",
    boot: "order=scsi0;net0;ide3",
    cpu: "qemu64",
    numa: "0",
    ostype: "other",
    scsihw: "virtio-scsi-single",
    serial0: "socket",
  },
  cloudInit: { storage: "local-lvm", userData: "local:snippets/user-data-test.yaml" },
} as const

// Shows the VM the real CPU. Frigate needs AVX2, which "qemu64" does not have.
const realCpu = { ...shared.options, cpu: "host" }

const network = (vlan: number, mac?: string) => ({
  bridge: "vmbr0",
  vlan,
  ...(mac === undefined ? {} : { mac }),
})

const indigoNode = (
  role: "control-plane" | "worker",
  node: Pick<VirtualMachineProps, "name" | "vmId"> & { readonly mac: string },
): VirtualMachineProps => ({
  ...shared,
  name: node.name,
  vmId: node.vmId,
  tags: tags("kubernetes", "indigo-a", role),
  ...(role === "worker" ? { cores: 4, memoryMiB: 8192 } : { cores: 2, memoryMiB: 4096 }),
  network: network(80, node.mac),
  disks: [
    {
      interface: "scsi0",
      storage: "ssd-dsqr-raid-002",
      sizeGiB: role === "worker" ? 128 : 64,
      discard: true,
    },
  ],
})

/** Every VM, by its name in Alchemy. */
export const virtualMachines: Readonly<Record<string, VirtualMachineProps>> = {
  gateway: {
    ...shared,
    name: "gateway",
    vmId: 1000,
    tags: tags("network"),
    cores: 2,
    memoryMiB: 4096,
    network: network(60),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-001", sizeGiB: 32 }],
  },
  observability: {
    ...shared,
    name: "beacon",
    vmId: 1050,
    tags: tags("observability"),
    cores: 4,
    memoryMiB: 8192,
    network: network(30),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-001", sizeGiB: 128 }],
  },
  khaos: {
    ...shared,
    name: "khaos",
    vmId: 1100,
    tags: tags("compute"),
    cores: 8,
    memoryMiB: 8192,
    network: network(30),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-001", sizeGiB: 200, discard: true }],
  },
  knox: {
    ...shared,
    name: "knox",
    vmId: 1120,
    tags: tags("compute"),
    cores: 4,
    memoryMiB: 16384,
    network: network(30, "02:00:00:00:11:20"),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-001", sizeGiB: 200 }],
  },
  vault: {
    ...shared,
    name: "vault",
    vmId: 1140,
    tags: tags("vault"),
    cores: 2,
    memoryMiB: 4096,
    network: network(30, "02:00:00:00:11:40"),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-002", sizeGiB: 64 }],
  },
  backup: {
    ...shared,
    name: "backup",
    vmId: 1160,
    tags: tags("backup"),
    cores: 2,
    memoryMiB: 4096,
    network: network(30, "02:00:00:00:11:60"),
    disks: [
      { interface: "scsi0", storage: "ssd-dsqr-raid-001", sizeGiB: 128 },
      // Holds the backups, so it is not itself backed up.
      {
        interface: "scsi1",
        storage: "local-lvm",
        sizeGiB: 512,
        backup: false,
        discard: true,
        replicate: false,
        serial: "backup-data",
      },
    ],
  },
  pantheon: {
    ...shared,
    name: "pantheon",
    vmId: 1180,
    tags: tags("agents"),
    cores: 4,
    memoryMiB: 8192,
    network: network(30, "02:00:00:00:11:80"),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-002", sizeGiB: 64 }],
  },
  // Ids 1200 to 1220 belonged to an old cluster. The firewall may still have rules for it.
  hestia: {
    ...shared,
    name: "hestia",
    vmId: 1240,
    tags: ["home", "nixos", "server"],
    cores: 4,
    memoryMiB: 8192,
    network: network(30, "02:00:00:00:12:40"),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-002", sizeGiB: 128, discard: true }],
    options: realCpu,
  },
  apollo: {
    ...shared,
    name: "apollo",
    vmId: 1260,
    tags: ["media", "nixos", "server"],
    cores: 4,
    memoryMiB: 8192,
    network: network(30, "02:00:00:00:12:60"),
    disks: [{ interface: "scsi0", storage: "ssd-dsqr-raid-002", sizeGiB: 128, discard: true }],
    options: realCpu,
  },
  ...Object.fromEntries(
    [
      indigoNode("control-plane", {
        name: "srv-lx-k8s-indigo-control-01",
        vmId: 1300,
        mac: "02:00:00:00:13:00",
      }),
      indigoNode("control-plane", {
        name: "srv-lx-k8s-indigo-control-02",
        vmId: 1310,
        mac: "02:00:00:00:13:10",
      }),
      indigoNode("control-plane", {
        name: "srv-lx-k8s-indigo-control-03",
        vmId: 1320,
        mac: "02:00:00:00:13:20",
      }),
      indigoNode("worker", {
        name: "srv-lx-k8s-indigo-worker-01",
        vmId: 1330,
        mac: "02:00:00:00:13:30",
      }),
      indigoNode("worker", {
        name: "srv-lx-k8s-indigo-worker-02",
        vmId: 1340,
        mac: "02:00:00:00:13:40",
      }),
      indigoNode("worker", {
        name: "srv-lx-k8s-indigo-worker-03",
        vmId: 1350,
        mac: "02:00:00:00:13:50",
      }),
      indigoNode("worker", {
        name: "srv-lx-k8s-indigo-worker-04",
        vmId: 1360,
        mac: "02:00:00:00:13:60",
      }),
      indigoNode("worker", {
        name: "srv-lx-k8s-indigo-worker-05",
        vmId: 1370,
        mac: "02:00:00:00:13:70",
      }),
      indigoNode("worker", {
        name: "srv-lx-k8s-indigo-worker-06",
        vmId: 1380,
        mac: "02:00:00:00:13:80",
      }),
    ].map((vm) => [vm.name, vm]),
  ),
}
