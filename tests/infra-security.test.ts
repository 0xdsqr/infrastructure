import { strict as assert } from "node:assert"
import { test } from "node:test"

import { tunnels, zoneSettings } from "../infra/cloudflare/config.ts"
import { tailscale } from "../infra/tailscale/config.ts"
import { vault } from "../infra/vault/config.ts"

test("Cloudflare origins use verified HTTPS and every zone enforces modern TLS", () => {
  for (const tunnel of Object.values(tunnels)) {
    for (const rule of tunnel.ingressRules) {
      assert.match(rule.service, /^https:\/\//, rule.hostname)
      assert.ok(rule.originRequest.originServerName.length > 0, rule.hostname)
      assert.equal("noTlsVerify" in rule.originRequest, false, rule.hostname)
    }
  }

  assert.deepEqual(zoneSettings, {
    always_use_https: "on",
    automatic_https_rewrites: "on",
    min_tls_version: "1.2",
    tls_1_3: "on",
    ssl: "strict",
  })
})

test("Tailscale enrollment keys and grants stay narrow", () => {
  assert.ok(!("darwinWorkstation" in tailscale.keySpecs))
  assert.deepEqual(tailscale.keySpecs.homelabServer, {
    resourceName: "homelab-server-key",
    description: "Reusable bootstrap enrollment for homelab servers",
    tags: [tailscale.tags.location.homelab, tailscale.tags.role.server],
    lifecycle: "server-bootstrap",
  })
  assert.deepEqual(tailscale.keySpecs.homelabBackup, {
    resourceName: "homelab-backup-key",
    description: "Homelab backup server bootstrap",
    tags: [tailscale.tags.location.homelab, tailscale.tags.role.backup],
    lifecycle: "server-bootstrap",
  })
  assert.deepEqual(tailscale.keySpecs.mailServer, {
    resourceName: "cloud-mail-key",
    description: "Cloud mail server bootstrap",
    tags: [
      tailscale.tags.location.cloud,
      tailscale.tags.location.hetzner,
      tailscale.tags.role.mail,
    ],
    lifecycle: "server-bootstrap",
  })

  const adminUser = "admin@example.test"
  const policy = tailscale.createPolicy({ adminUser })
  assert.deepEqual(policy.autoApprovers.exitNode, [tailscale.tags.role.exitNode])
  assert.ok(policy.grants.some((grant) => grant.src[0] === tailscale.tags.role.workstation))
  assert.deepEqual(policy.hosts, {
    "beacon-observability": tailscale.hosts.beaconObservability,
    "backup-collector": tailscale.hosts.backupCollector,
    "indigo-etcd-source": tailscale.hosts.indigoEtcdSource,
  })
  assert.ok(
    policy.grants.some(
      (grant) =>
        grant.src[0] === tailscale.tags.role.mail &&
        grant.dst[0] === "beacon-observability" &&
        grant.ip.join(",") === "tcp:9090,tcp:3100",
    ),
  )
  assert.ok(
    policy.grants.some(
      (grant) =>
        grant.src[0] === tailscale.tags.role.mail &&
        grant.dst[0] === tailscale.tags.role.backup &&
        grant.ip.join(",") === "tcp:22",
    ),
  )
  assert.ok(
    policy.grants.some(
      (grant) =>
        grant.src[0] === tailscale.tags.role.backup &&
        grant.dst[0] === tailscale.tags.location.proxmox &&
        grant.ip.join(",") === "tcp:22",
    ),
  )
})

test("External Secrets policies use unique exact paths and exclude infrastructure credentials", () => {
  const readPaths = Object.values(
    vault.externalSecretsKubernetesAuthBoundaries.indigo.policies,
  ).flatMap((policy) => policy.readPaths)
  assert.equal(new Set(readPaths).size, readPaths.length)
  assert.ok(
    Object.values(vault.externalSecretsKubernetesAuthBoundaries.indigo.policies).every(
      (policy) => policy.readPaths.length === 1,
    ),
  )
  assert.ok(readPaths.every((path) => !path.includes("*")))
  assert.ok(readPaths.every((path) => !path.startsWith("homelab/infra/")))
  assert.ok(
    Object.values(vault.externalSecretsKubernetesAuthBoundaries.indigo.policies).every((policy) =>
      policy.name.startsWith("indigo-external-secrets-"),
    ),
  )
})

test("Indigo TWT secret inventories preserve workload boundaries", () => {
  const indigo = vault.externalSecretsKubernetesAuthBoundaries.indigo

  assert.deepEqual(vault.secretPaths.indigoTastingsWithTayWeb.fields, [
    "AUTH_SECRET",
    "DATABASE_URL",
    "DISCORD_CLIENT_SECRET",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
  ])
  assert.deepEqual(vault.secretPaths.indigoTastingsWithTayAdmin.fields, [
    "AUTH_SECRET",
    "DATABASE_URL",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
  ])
  assert.deepEqual(indigo.policies.tastingsWithTayWeb.readPaths, [
    "dsqr-labs/clusters/indigo/apps/twt-web",
  ])
  assert.deepEqual(indigo.policies.tastingsWithTayAdmin.readPaths, [
    "dsqr-labs/clusters/indigo/apps/twt-admin",
  ])
})

test("Indigo External Secrets auth binds one exact service account", () => {
  assert.equal(
    vault.externalSecretsKubernetesAuthBoundaries.indigo.role.roleName,
    "indigo-external-secrets",
  )
  assert.equal(
    vault.externalSecretsKubernetesAuthBoundaries.indigo.role.tokenSelfPolicyName,
    "indigo-external-secrets-token-self",
  )
  assert.deepEqual(
    vault.externalSecretsKubernetesAuthBoundaries.indigo.role.boundServiceAccountNames,
    ["external-secrets"],
  )
  assert.deepEqual(
    vault.externalSecretsKubernetesAuthBoundaries.indigo.role.boundServiceAccountNamespaces,
    ["external-secrets"],
  )

  assert.equal("legacyExternalSecrets" in vault.policies, false)
  assert.equal("dotdevLabs" in vault.secretPaths, false)
  assert.equal("dotdevLabs" in vault.externalSecretsKubernetesAuthBoundaries.indigo.policies, false)
})

test("Vault PKI issuers are exact, least-privilege, and do not persist SecretIDs", () => {
  const issuers = Object.values(vault.pkiIssuers)
  assert.equal(new Set(issuers.map((issuer) => issuer.roleName)).size, issuers.length)
  assert.equal(new Set(issuers.map((issuer) => issuer.policyName)).size, issuers.length)

  for (const issuer of issuers) {
    assert.ok(issuer.allowedDomains.length > 0)
    if (issuer === vault.pkiIssuers.indigoHubbleServer) {
      assert.deepEqual(issuer.allowedDomains, ["*.indigo.hubble-grpc.cilium.io"])
      assert.equal(issuer.backend, "pki_indigo_hubble")
      assert.equal(issuer.allowWildcardCertificates, true)
    } else {
      assert.ok(issuer.allowedDomains.every((domain) => !domain.includes("*")))
      assert.equal(issuer.backend, "pki_int")
      assert.equal(issuer.allowWildcardCertificates, false)
    }
    assert.ok(issuer.ttlHours <= issuer.maxTtlHours)
    assert.ok(issuer.maxTtlHours <= 720)

    if ("appRole" in issuer && issuer.appRole) {
      assert.ok(issuer.appRole.secretIdBoundCidrs.length > 0)
      assert.ok(issuer.appRole.tokenBoundCidrs.length > 0)
      assert.ok(!("secretId" in issuer.appRole))
    }
  }

  assert.deepEqual(vault.pkiIssuers.proxmoxListener.allowedDomains, [
    "proxmox.dell-r730xd.home.arpa",
  ])
  assert.deepEqual(vault.pkiIssuers.postgresKnoxListener.allowedDomains, [
    "postgres.service.home.arpa",
  ])
  assert.deepEqual(vault.pkiIssuers.postgresKnoxListener.appRole.secretIdBoundCidrs, [
    "10.10.30.109/32",
  ])
  assert.deepEqual(vault.pkiIssuers.postgresKnoxListener.appRole.tokenBoundCidrs, [
    "10.10.30.109/32",
  ])
  assert.ok(vault.pkiIssuers.gatewayCaddy.allowedDomains.includes("exo.service.home.arpa"))
  assert.ok(vault.pkiIssuers.gatewayCaddy.allowedDomains.includes("argocd.indigo.home.arpa"))
  assert.equal("hubATraefikOrigin" in vault.pkiIssuers, false)
  assert.deepEqual(vault.pkiIssuers.indigoGatewayOrigin.allowedDomains, [
    "argocd.indigo.home.arpa",
    "gateway.indigo.home.arpa",
  ])
  assert.equal(vault.pkiIssuers.indigoGatewayOrigin.kubernetesAuthRole.backend, "kubernetes-indigo")
})
