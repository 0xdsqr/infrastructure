import { indigoKubernetesCaCert } from "./certificates.ts"
import { secretPaths } from "./secret-paths.ts"

export const kv = {
  path: "kv",
  description: "Homelab KV v2 secrets managed by Vault.",
  maxVersions: 10,
}

export const audit = {
  path: "file_var_log",
  type: "file",
  // Empty, and the quotes below, because that is how the device was first added.
  // Vault cannot edit one.
  description: "",
  options: {
    file_path: "/var/log/vault/audit.log",
    mode: "0600",
    description: '"Homelab Vault audit log under /var/log/vault."',
  },
} as const

/** The Indigo cluster, whose service accounts log in to Vault. */
export const indigo = {
  mount: "kubernetes-indigo",
  description: "Kubernetes authentication for the isolated Indigo cluster.",
  host: "https://10.10.80.10:6443",
  caCertificate: indigoKubernetesCaCert,
  tokenSelfPolicy: "indigo-external-secrets-token-self",
  externalSecrets: {
    role: "indigo-external-secrets",
    serviceAccount: "external-secrets",
    namespace: "external-secrets",
    /** One policy for each secret that External Secrets may read. */
    reads: {
      "ghcr-pull": secretPaths.indigoGhcrPull,
      "dotdev-web": secretPaths.indigoDotdevWeb,
      "twt-web": secretPaths.indigoTastingsWithTayWeb,
      "twt-admin": secretPaths.indigoTastingsWithTayAdmin,
      "cloudflare-tunnel": secretPaths.indigoCloudflareTunnel,
      "argocd-github-webhook": secretPaths.indigoArgocdGithubWebhook,
      "argocd-deployments-repo": secretPaths.indigoArgocdDeploymentsRepo,
      "bootstrap-smoke-test": secretPaths.indigoBootstrapSmokeTest,
    },
  },
}

/** A machine that logs in with an AppRole, only from its own addresses. */
export type AppRole = {
  readonly name: string
  readonly addresses: ReadonlyArray<string>
  /** Left out: Vault picks one. */
  readonly roleId?: string
}

const vaultServer = ["127.0.0.1/32", "::1/128", "10.10.30.110/32"]

export const raftSnapshot: AppRole & { readonly policy: string } = {
  name: "vault-raft-snapshot",
  roleId: "87b5b960-f1e8-4cc0-8d23-9ba8fcb07611",
  policy: "homelab-vault-raft-snapshot",
  addresses: vaultServer,
}

export type Issuer = {
  /** The PKI role. */
  readonly role: string
  readonly domains: ReadonlyArray<string>
  /** Left out: a server certificate. Never both. */
  readonly purpose?: "client"
  /** Allow `*.` in front of a domain. */
  readonly wildcard?: true
  /** Tie the certificate to the login that asked for it. */
  readonly lease?: true
  /** Left out: signed by the shared intermediate CA. */
  readonly ownCa?: {
    readonly mount: string
    readonly commonName: string
    readonly ttlHours: number
  }
  /** Who may ask: a machine, or a service account on Indigo. */
  readonly appRole?: AppRole
  readonly serviceAccount?: { readonly name: string; readonly namespace: string }
}

/** The intermediate CA. It was set up by hand and is not managed here. */
export const sharedCaMount = "pki_int"

const indigoNodes = {
  "control-01": "10.10.80.100",
  "control-02": "10.10.80.101",
  "control-03": "10.10.80.102",
  "worker-01": "10.10.80.103",
  "worker-02": "10.10.80.104",
  "worker-03": "10.10.80.105",
  "worker-04": "10.10.80.106",
  "worker-05": "10.10.80.107",
  "worker-06": "10.10.80.108",
}

/** Every kind of certificate that Vault issues, by its name in Alchemy. */
export const issuers: Readonly<Record<string, Issuer>> = {
  // Each node has an identity of its own, bound to its address.
  ...Object.fromEntries(
    Object.entries(indigoNodes).map(([node, address]) => [
      `indigoHostTelemetry-srv-lx-k8s-indigo-${node}`,
      {
        role: `indigo-${node}-telemetry-client`,
        purpose: "client",
        domains: [`srv-lx-k8s-indigo-${node}.telemetry-client.home.arpa`],
        appRole: { name: `indigo-${node}-telemetry-renewer`, addresses: [`${address}/32`] },
      } satisfies Issuer,
    ]),
  ),
  indigoTelemetryClient: {
    role: "indigo-telemetry-client",
    purpose: "client",
    domains: ["indigo.telemetry-client.home.arpa"],
    serviceAccount: { name: "telemetry-client-issuer", namespace: "observability" },
  },
  beaconTelemetry: {
    role: "beacon-telemetry-listener",
    domains: ["beacon-telemetry.service.home.arpa"],
    appRole: { name: "beacon-telemetry-listener-renewer", addresses: ["10.10.30.102/32"] },
  },
  indigoMetricsServer: {
    role: "indigo-metrics-server",
    domains: ["metrics-server.kube-system.svc", "metrics-server.kube-system.svc.cluster.local"],
    serviceAccount: { name: "metrics-server-issuer", namespace: "kube-system" },
  },
  indigoMetallbControllerMetrics: {
    role: "indigo-metallb-controller-metrics",
    domains: ["metallb-controller-metrics.metallb-system.svc"],
    serviceAccount: { name: "metallb-controller-metrics-issuer", namespace: "metallb-system" },
  },
  indigoMetallbSpeakerMetrics: {
    role: "indigo-metallb-speaker-metrics",
    domains: ["metallb-speaker-metrics.metallb-system.svc"],
    serviceAccount: { name: "metallb-speaker-metrics-issuer", namespace: "metallb-system" },
  },
  indigoHubbleServer: {
    role: "indigo-hubble-server",
    domains: ["*.indigo.hubble-grpc.cilium.io"],
    wildcard: true,
    ownCa: {
      mount: "pki_indigo_hubble",
      commonName: "DSQR Indigo Hubble CA",
      ttlHours: 3 * 365 * 24,
    },
    serviceAccount: { name: "hubble-server-issuer", namespace: "kube-system" },
  },
  vaultListener: {
    role: "vault-listener",
    domains: ["vault.service.home.arpa"],
    appRole: { name: "vault-listener-renewer", addresses: vaultServer },
  },
  postgresKnoxListener: {
    role: "postgres-knox-listener",
    domains: ["postgres.service.home.arpa"],
    appRole: { name: "postgres-knox-listener-renewer", addresses: ["10.10.30.109/32"] },
  },
  proxmoxListener: {
    role: "proxmox-dell-r730xd-listener",
    domains: ["proxmox.dell-r730xd.home.arpa"],
    appRole: { name: "proxmox-dell-r730xd-listener-renewer", addresses: ["10.10.10.109/32"] },
  },
  rustfsKhaosListener: {
    role: "rustfs-khaos-listener",
    domains: ["rustfs.service.home.arpa"],
    appRole: {
      name: "rustfs-khaos-listener-renewer",
      roleId: "e8b1c7b0-da79-456a-b59b-60c9c849386b",
      addresses: ["10.10.30.107/32"],
    },
  },
  hestiaListener: {
    role: "hestia-listener",
    domains: ["hestia.service.home.arpa"],
    appRole: {
      name: "hestia-listener-renewer",
      roleId: "42949aa5-0aea-4d27-ae7b-140387493c46",
      addresses: ["10.10.30.113/32"],
    },
  },
  gatewayCaddy: {
    role: "gateway-caddy-home-arpa",
    domains: [
      "argocd.indigo.home.arpa",
      "exo.home.arpa",
      "exo.service.home.arpa",
      "frigate.home.arpa",
      "grafana.home.arpa",
      "ha.home.arpa",
      "prometheus.home.arpa",
      "rustfs.home.arpa",
      "temporal.home.arpa",
      "vault.home.arpa",
    ],
    appRole: { name: "gateway-caddy-pki-renewer", addresses: ["10.10.60.100/32"] },
  },
  indigoArgocdServer: {
    role: "indigo-argocd-server",
    domains: ["argocd-server.argocd.svc.cluster.local"],
    serviceAccount: { name: "argocd-server-issuer", namespace: "argocd" },
  },
  indigoArgocdRepoServer: {
    role: "indigo-argocd-repo-server",
    domains: ["argocd-repo-server.argocd.svc.cluster.local", "argocd-repo-server.argocd.svc"],
    serviceAccount: { name: "argocd-repo-server-issuer", namespace: "argocd" },
  },
  indigoGatewayOrigin: {
    role: "indigo-gateway-origin",
    domains: ["argocd.indigo.home.arpa", "gateway.indigo.home.arpa"],
    lease: true,
    serviceAccount: { name: "gateway-origin-issuer", namespace: "gateway-system" },
  },
}
