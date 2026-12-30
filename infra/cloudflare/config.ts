// Plain data only. The *.run.ts files turn it into resources.
import type * as Cloudflare from "@alchemy.run/cloudflare"

export const zones = {
  dsqrDev: "dsqr.dev",
  fidaraIo: "fidara.io",
  tastingswithtayCom: "tastingswithtay.com",
} as const

export type Zone = keyof typeof zones

export type IngressRule = {
  readonly hostname: string
  readonly zone: Zone
  readonly service: string
  readonly originRequest: {
    readonly http2Origin?: boolean
    readonly httpHostHeader: string
    readonly originServerName: string
    readonly caPool?: string
  }
}

export type TunnelSpec = {
  readonly name: string
  readonly defaultService: string
  readonly ingressRules: ReadonlyArray<IngressRule>
}

const indigoGateway =
  "https://envoy-gateway-system-shared-e9cec0f8.envoy-gateway-system.svc.cluster.local:443"

const viaIndigo = (hostname: string, zone: Zone): IngressRule => ({
  hostname,
  zone,
  service: indigoGateway,
  originRequest: {
    httpHostHeader: hostname,
    originServerName: "gateway.indigo.home.arpa",
    caPool: "/etc/cloudflared-ca/ca.crt",
  },
})

const viaRustFs = (hostname: string): IngressRule => ({
  hostname,
  zone: "dsqrDev",
  service: "https://10.10.30.107:9000",
  originRequest: {
    http2Origin: false,
    httpHostHeader: hostname,
    originServerName: "rustfs.service.home.arpa",
  },
})

export const tunnels = {
  gateway: {
    name: "gateway",
    defaultService: "http_status:404",
    ingressRules: [
      {
        hostname: "argocd-hooks-indigo.dsqr.dev",
        zone: "dsqrDev",
        service: "https://10.10.80.200",
        originRequest: {
          http2Origin: false,
          httpHostHeader: "argocd-hooks-indigo.dsqr.dev",
          originServerName: "argocd.indigo.home.arpa",
        },
      },
      viaRustFs("s3.dsqr.dev"),
      viaRustFs("cdn.dsqr.dev"),
    ],
  },
  indigo: {
    name: "dsqr-labs-indigo",
    defaultService: "http_status:404",
    ingressRules: [
      viaIndigo("tastingswithtay.com", "tastingswithtayCom"),
      viaIndigo("admin.tastingswithtay.com", "tastingswithtayCom"),
      viaIndigo("dsqr.dev", "dsqrDev"),
    ],
  },
} as const satisfies Record<string, TunnelSpec>

export const mailHostname = "mx.dsqr.dev"

type DnsRecordBase = {
  readonly id: string
  readonly zone: Zone
  readonly name: string
  readonly content: string
}

export type DnsRecord =
  | (DnsRecordBase & { readonly type: "TXT" })
  | (DnsRecordBase & { readonly type: "MX"; readonly priority: number })

export const dnsRecords: ReadonlyArray<DnsRecord> = [
  {
    id: "mail-mx",
    zone: "dsqrDev",
    name: "dsqr.dev",
    type: "MX",
    content: mailHostname,
    priority: 10,
  },
  {
    id: "mail-spf",
    zone: "dsqrDev",
    name: "dsqr.dev",
    type: "TXT",
    content: "v=spf1 mx -all",
  },
  {
    id: "mail-dmarc",
    zone: "dsqrDev",
    name: "_dmarc.dsqr.dev",
    type: "TXT",
    content: "v=DMARC1; p=quarantine; rua=mailto:postmaster@dsqr.dev; adkim=s; aspf=s",
  },
  {
    id: "mail-dkim-rsa",
    zone: "dsqrDev",
    name: "rsa._domainkey.dsqr.dev",
    type: "TXT",
    content:
      "v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuDCKIcqtrCFKCQWZ0Lv66vu0b3Sj9Unkmvic2l6rL41Y7VEBhfifOJ00T16K5Dzhbv8rkDrSkqj21gW4BcOe/gIahy4XwKwSsLPolYt2ElS4UqOkjxswwRKIeLtP5QP+yN1oXtEWMoUtHDzjOeILqwl8Sq/9n6n1S+fgeyumWMIm+qKqku84CuzxPpYdxXMipNa5q6cijfx+11sqDwep4rx1nTvUTawM4x/eYMj5zgMfRvFhhIPacr5QMq1RQYs5rv9tYrj44Q6eslXeDIA7Q01TXOeUZtTuM17cObIkU0Pm9uneMhCTXGUVxhk9eiZvsgZpy2rLaEjWNThKogoDxwIDAQAB",
  },
  {
    id: "mail-dkim-ed25519",
    zone: "dsqrDev",
    name: "ed25519._domainkey.dsqr.dev",
    type: "TXT",
    content: "v=DKIM1; k=ed25519; p=vLn6/q7xPftjFkPXw9m31vE6tEt+pyoJVmAmp0Q/JEs=",
  },
]

/** Applied to every zone. HSTS stays out until it is reviewed on its own. */
export const zoneSettings = {
  always_use_https: "on",
  automatic_https_rewrites: "on",
  min_tls_version: "1.2",
  tls_1_3: "on",
  ssl: "strict",
} as const

/**
 * Every setting is declared, even the defaults: a deploy clears lifecycle, CORS
 * and domain settings that are missing here.
 */
export const backupBucket = {
  name: "dsqr-platform-backups",
  locationHint: "enam",
  jurisdiction: "default",
  storageClass: "Standard",
  publicAccess: false,
  localUploads: false,
  domains: [],
  cors: [],
  lifecycleRules: [
    {
      id: "Default Multipart Abort Rule",
      enabled: true,
      abortMultipartUploadsTransition: { condition: { type: "Age", maxAge: 7 * 24 * 60 * 60 } },
    },
  ],
  // Nobody can delete or overwrite a backup for 30 days after it is written.
  locks: [
    {
      id: "retain-all-objects",
      enabled: true,
      condition: { type: "Age", maxAgeSeconds: 30 * 24 * 60 * 60 },
    },
  ],
} satisfies Cloudflare.R2.BucketProps
