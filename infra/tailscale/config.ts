import type { AuthKeySpec } from "#packages/tailscale"

const adminUser = "0xdsqr@github"

const tag = {
  homelab: "tag:homelab",
  proxmox: "tag:proxmox",
  cloud: "tag:cloud",
  hetzner: "tag:hetzner",
  aws: "tag:aws",
  server: "tag:server",
  workstation: "tag:workstation",
  infra: "tag:infra",
  mail: "tag:mail",
  backup: "tag:backup",
  exitNode: "tag:exit-node",
  indigoNode: "tag:dsqr-indigo-node",
} as const

const hosts = {
  "beacon-observability": "100.97.79.78",
  "backup-collector": "100.71.152.103",
  "indigo-etcd-source": "100.102.143.47",
}

const allow = (from: string, to: string, ...ports: ReadonlyArray<string>) => ({
  src: [from],
  dst: [to],
  ip: ports.length === 0 ? ["*"] : ports,
})

const ports = (host: string, ...numbers: ReadonlyArray<number>) =>
  numbers.map((port) => `${host}:${port}`)

/** The access policy of the whole tailnet. */
export const policy = {
  tagOwners: Object.fromEntries(Object.values(tag).map((name) => [name, [adminUser]])),
  hosts,
  grants: [
    allow(adminUser, "*"),
    allow(tag.workstation, "*"),
    allow(tag.server, tag.server),
    allow(tag.mail, "beacon-observability", "tcp:9090", "tcp:3100"),
    allow(tag.mail, tag.backup, "tcp:22"),
    allow(tag.backup, tag.proxmox, "tcp:22"),
    // These two machines only, not every Indigo node. SSH there also limits the
    // collector's key to one command, which exports a snapshot.
    allow("backup-collector", "indigo-etcd-source", "tcp:22"),
  ],
  // Tailscale refuses the policy if one of these fails. Indigo nodes must never get
  // tag:server as well: grants add up, so it would let them reach the servers again.
  tests: [
    {
      src: hosts["backup-collector"],
      proto: "tcp",
      accept: ports("indigo-etcd-source", 22),
      deny: ports("indigo-etcd-source", 2379, 6443, 10250),
    },
    { src: adminUser, proto: "tcp", accept: ports(tag.indigoNode, 22) },
    { src: tag.workstation, proto: "tcp", accept: ports(tag.indigoNode, 22) },
    {
      src: tag.server,
      proto: "tcp",
      accept: ports(tag.server, 22),
      deny: ports(tag.indigoNode, 22, 443, 6443, 10250),
    },
    {
      src: tag.indigoNode,
      proto: "tcp",
      deny: [
        ...ports(tag.server, 22, 443),
        ...ports(tag.backup, 22),
        ...ports(tag.indigoNode, 22, 2379, 6443, 10250),
        ...ports("beacon-observability", 9090, 3100),
      ],
    },
  ],
  autoApprovers: { exitNode: [tag.exitNode] },
}

// By ID and not by name: a machine that is replaced has to be added here on purpose.
const indigoNodes = {
  "control-01": "nm4BFMYxnZ11CNTRL",
  "control-02": "nH9Rfjf4oE11CNTRL",
  "control-03": "nXV4JPcFBh11CNTRL",
  "worker-01": "nE487d2SVb11CNTRL",
  "worker-02": "nVhza1oALE11CNTRL",
  "worker-03": "n35gDmGxvw11CNTRL",
  "worker-04": "npWfR3aXau11CNTRL",
  "worker-05": "ngDfnjfsdC21CNTRL",
  "worker-06": "nBNGiopbXz11CNTRL",
}

/** The complete set of tags on each device, by its name in Alchemy. */
export const deviceTags = Object.fromEntries(
  Object.entries(indigoNodes).map(([node, deviceId]) => [
    `dsqr-indigo-${node}-tags`,
    { deviceId, tags: [tag.indigoNode] },
  ]),
)

const enrollmentKey = (description: string, ...tags: ReadonlyArray<string>): AuthKeySpec => ({
  description,
  tags,
  reusable: true,
  ephemeral: false,
  preauthorized: true,
  expirySeconds: 90 * 24 * 60 * 60,
})

/** The keys that enroll new servers, by their names in Alchemy. */
export const authKeys = {
  "dsqr-indigo-node-key": enrollmentKey("DSQR Indigo node bootstrap", tag.indigoNode),
  "homelab-server-key": enrollmentKey(
    "Reusable bootstrap enrollment for homelab servers",
    tag.homelab,
    tag.server,
  ),
  "homelab-backup-key": enrollmentKey("Homelab backup server bootstrap", tag.homelab, tag.backup),
  "cloud-mail-key": enrollmentKey("Cloud mail server bootstrap", tag.cloud, tag.hetzner, tag.mail),
}
