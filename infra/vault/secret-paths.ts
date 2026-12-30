// Every secret kept in Vault, below the `kv` mount. Values are written by hand, or by
// alchemy.run.ts where it says so; this list names what belongs where.
type SecretPath = {
  readonly path: string
  readonly description: string
  readonly fields: ReadonlyArray<string>
}

export const secretPaths = {
  indigoGhcrPull: {
    path: "dsqr-labs/clusters/indigo/platform/ghcr-pull",
    description:
      "GHCR pull-only credentials projected into onboarded Indigo application namespaces.",
    fields: ["server", "username", "password", "email"],
  },
  indigoDotdevWeb: {
    path: "dsqr-labs/clusters/indigo/apps/dotdev-web",
    description: "Indigo Dotdev runtime-only database credential; no owner or migration login.",
    fields: ["DATABASE_URL"],
  },
  indigoTastingsWithTayWeb: {
    path: "dsqr-labs/clusters/indigo/apps/twt-web",
    description: "Indigo Tastings with Tay public web runtime secrets.",
    fields: [
      "AUTH_SECRET",
      "DATABASE_URL",
      "DISCORD_CLIENT_SECRET",
      "S3_ACCESS_KEY",
      "S3_SECRET_KEY",
    ],
  },
  indigoTastingsWithTayAdmin: {
    path: "dsqr-labs/clusters/indigo/apps/twt-admin",
    description: "Indigo Tastings with Tay admin runtime secrets; social providers are disabled.",
    fields: ["AUTH_SECRET", "DATABASE_URL", "S3_ACCESS_KEY", "S3_SECRET_KEY"],
  },
  indigoCloudflareTunnel: {
    path: "dsqr-labs/clusters/indigo/cloudflare/tunnel",
    description:
      "Indigo-only Cloudflare tunnel connector token; no Cloudflare account API credentials.",
    fields: ["token"],
  },
  fidaraApi: {
    path: "homelab/apps/fidara/api",
    description: "Runtime secrets for the Fidara API.",
    fields: ["DATABASE_URL", "FIDARA_API_KEY_PEPPER", "FIDARA_API_KEYS"],
  },
  fidaraWeb: {
    path: "homelab/apps/fidara/web",
    description: "Runtime secrets for the Fidara web app.",
    fields: [
      "BETTER_AUTH_SECRET",
      "DATABASE_URL",
      "FIDARA_API_KEY_PEPPER",
      "FIDARA_INTERNAL_API_KEY",
    ],
  },
  cloudflare: {
    path: "homelab/infra/cloudflare",
    description: "Cloudflare account, zone, tunnel, and API token inputs.",
    fields: [
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_R2_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
      "CLOUDFLARE_DSQR_DEV_ZONE_ID",
      "CLOUDFLARE_TWT_ZONE_ID",
      "CLOUDFLARE_FIDARA_ZONE_ID",
      "CLOUDFLARE_TUNNEL_SECRET",
    ],
  },
  postgresKhaos: {
    path: "homelab/infra/postgres/srv-lx-khaos",
    description: "Shared Postgres endpoint metadata and administrative credentials for Khaos.",
    fields: ["HOST", "PORT", "ADMIN_DATABASE_URL"],
  },
  postgresGrafana: {
    path: "homelab/infra/postgres/srv-lx-khaos/databases/grafana",
    description: "Grafana database credentials on Khaos Postgres.",
    fields: ["DATABASE_URL", "PGUSER", "PGPASSWORD"],
  },
  postgresFidara: {
    path: "homelab/infra/postgres/srv-lx-khaos/databases/fidara",
    description: "Fidara database credentials on Khaos Postgres.",
    fields: ["DATABASE_URL", "PGUSER", "PGPASSWORD"],
  },
  postgresFidaraDev: {
    path: "homelab/infra/postgres/srv-lx-khaos/databases/fidara_dev",
    description: "Fidara development database credentials on Khaos Postgres.",
    fields: ["DATABASE_URL", "PGUSER", "PGPASSWORD"],
  },
  postgresTastingsWithTay: {
    path: "homelab/infra/postgres/srv-lx-khaos/databases/tastingswithtay",
    description: "Tastings with Tay database credentials on Khaos Postgres.",
    fields: ["DATABASE_URL", "PGUSER", "PGPASSWORD"],
  },
  postgresDsqrDotdev: {
    path: "homelab/infra/postgres/srv-lx-khaos/databases/dsqr-dotdev",
    description: "dsqr.dev database credentials on Khaos Postgres.",
    fields: ["DATABASE_URL", "PGUSER", "PGPASSWORD"],
  },
  postgresTcgPriceGuide: {
    path: "homelab/infra/postgres/srv-lx-khaos/databases/tcg-price-guide",
    description: "TCG price guide database credentials on Khaos Postgres.",
    fields: ["DATABASE_URL", "PGUSER", "PGPASSWORD"],
  },
  rustfsKhaos: {
    path: "homelab/infra/rustfs/srv-lx-khaos",
    description: "RustFS endpoint and root access credentials.",
    fields: ["S3_ENDPOINT", "S3_REGION", "S3_ACCESS_KEY", "S3_SECRET_KEY"],
  },
  vaultServer: {
    path: "homelab/infra/vault/srv-lx-vault",
    description: "Dedicated Vault endpoint metadata. Do not store root token or unseal keys here.",
    fields: ["VAULT_ADDR"],
  },
  githubDeploymentPromoter: {
    path: "dsqr-labs/platform/github/apps/deployment-promoter",
    description: "GitHub App credentials for opening reviewed deployment promotion pull requests.",
    fields: [
      "githubAppSlug",
      "githubAppID",
      "githubAppClientID",
      "githubAppInstallationID",
      "githubAppPrivateKey",
      "repository",
    ],
  },
  githubPromotionTrigger: {
    path: "dsqr-labs/platform/github/apps/promotion-trigger",
    description:
      "Trigger-only GitHub App credentials for dispatching the private promotion workflow.",
    fields: [
      "githubAppSlug",
      "githubAppID",
      "githubAppClientID",
      "githubAppInstallationID",
      "githubAppPrivateKey",
      "repository",
    ],
  },
  indigoBootstrapSmokeTest: {
    path: "dsqr-labs/clusters/indigo/bootstrap/eso-smoke-test",
    description: "Harmless validation data for the Indigo External Secrets bootstrap path.",
    fields: ["message"],
  },
  indigoArgocdGithubWebhook: {
    path: "dsqr-labs/clusters/indigo/platform/argocd/webhooks/github",
    description: "Dedicated HMAC secret for authenticated GitHub webhooks to Indigo Argo CD.",
    fields: ["secret"],
  },
  indigoArgocdDeploymentsRepo: {
    path: "dsqr-labs/clusters/indigo/platform/argocd/repos/deployments",
    description:
      "Read-only GitHub App credentials for Indigo Argo CD to fetch private deployment state.",
    fields: ["type", "url", "githubAppID", "githubAppInstallationID", "githubAppPrivateKey"],
  },
} satisfies Readonly<Record<string, SecretPath>>
