export type VaultKvMountConfig = {
  readonly path: string
  readonly description: string
  readonly maxVersions: number
  readonly casRequired: boolean
}

export type VaultSecretPathSpec = {
  readonly path: string
  readonly description: string
  readonly fields: readonly string[]
}

export type VaultSecretPathInventory = Readonly<Record<string, VaultSecretPathSpec>>

export type VaultExternalSecretsPolicyConfig = {
  readonly name: string
  readonly readPaths: readonly string[]
  readonly resourceName?: string | undefined
}

export type VaultKubernetesAuthRoleConfig = {
  readonly backend: string
  readonly roleName: string
  readonly tokenSelfPolicyName: string
  readonly boundServiceAccountNames: readonly string[]
  readonly boundServiceAccountNamespaces: readonly string[]
  readonly tokenTtlSeconds: number
  readonly tokenMaxTtlSeconds: number
  readonly tokenExplicitMaxTtlSeconds: number
}

export type VaultExternalSecretsKubernetesAuthBoundaryConfig = {
  readonly backend: {
    readonly path: string
    readonly description: string
    readonly kubernetesHost: string
    readonly kubernetesCaCert: string
    readonly disableLocalCaJwt: boolean
  }
  readonly policies: Readonly<Record<string, VaultExternalSecretsPolicyConfig>>
  readonly role: VaultKubernetesAuthRoleConfig
  readonly resourceNames: {
    readonly authBackend: string
    readonly authBackendConfig: string
    readonly tokenSelfPolicy: string
    readonly kubernetesRole: string
  }
}

export type VaultExternalSecretsKubernetesAuthBoundaryInventory = Readonly<
  Record<string, VaultExternalSecretsKubernetesAuthBoundaryConfig>
>

export type VaultHumanAdminPolicyConfig = {
  readonly name: string
}

export type VaultRaftSnapshotAppRoleConfig = {
  readonly backend: string
  readonly roleName: string
  readonly roleId: string
  readonly policyName: string
  readonly secretIdBoundCidrs: readonly string[]
  readonly tokenBoundCidrs: readonly string[]
  readonly tokenTtlSeconds: number
  readonly tokenMaxTtlSeconds: number
  readonly tokenExplicitMaxTtlSeconds: number
}

export type VaultPkiAppRoleConfig = {
  readonly backend: string
  readonly roleName: string
  readonly roleId?: string | undefined
  readonly secretIdBoundCidrs: readonly string[]
  readonly tokenBoundCidrs: readonly string[]
  readonly secretIdNumUses: number
  readonly secretIdTtlSeconds: number
  readonly tokenTtlSeconds: number
  readonly tokenMaxTtlSeconds: number
  readonly tokenExplicitMaxTtlSeconds: number
  readonly tokenNumUses: number
}

export type VaultPkiKubernetesAuthRoleConfig = {
  readonly backend: string
  readonly roleName: string
  readonly boundServiceAccountNames: readonly string[]
  readonly boundServiceAccountNamespaces: readonly string[]
  readonly tokenTtlSeconds: number
  readonly tokenMaxTtlSeconds: number
  readonly tokenExplicitMaxTtlSeconds: number
}

export type VaultPkiIssuerConfig = {
  readonly backend: string
  // Omission preserves the existing server-only roles. Never issue dual-use
  // certificates implicitly when adding a client-authentication identity.
  readonly certificatePurpose?: "server" | "client" | undefined
  // Optional isolated trust domain. The signer is generated inside Vault and
  // is never exported to IaC state, Git, or a Kubernetes Secret.
  readonly managedCa?:
    | {
        readonly commonName: string
        readonly ttlHours: number
      }
    | undefined
  readonly roleName: string
  readonly policyName: string
  readonly allowedDomains: readonly string[]
  readonly allowWildcardCertificates: boolean
  readonly generateLease: boolean
  readonly ttlHours: number
  readonly maxTtlHours: number
  readonly resourceNames?:
    | {
        readonly role?: string | undefined
        readonly policy?: string | undefined
        readonly appRole?: string | undefined
        readonly kubernetesAuthRole?: string | undefined
        readonly caMount?: string | undefined
        readonly caRoot?: string | undefined
      }
    | undefined
  readonly appRole?: VaultPkiAppRoleConfig | undefined
  readonly kubernetesAuthRole?: VaultPkiKubernetesAuthRoleConfig | undefined
}

export type VaultPkiIssuerInventory = Readonly<Record<string, VaultPkiIssuerConfig>>

export type VaultAuditConfig = {
  readonly enabled: boolean
  readonly type: "file"
  readonly path: string
  readonly description: string
  readonly options: Readonly<Record<string, string>>
}

export type VaultFoundationResourceNames = {
  readonly provider: string
  readonly kvMount: string
  readonly kvConfig: string
  readonly humanAdminPolicy: string
  readonly externalSecretsTokenSelfPolicy: string
  readonly externalSecretsKubernetesRole: string
  readonly audit: string
}
