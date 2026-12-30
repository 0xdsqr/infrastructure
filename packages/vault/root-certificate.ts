import { X509Certificate } from "node:crypto"

import { Resource } from "alchemy"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { ApiError } from "#packages/core"
import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"
import { compareValues } from "./values.ts"

type Props = {
  /** The PKI mount that it signs for. */
  readonly mount: string
  readonly issuerName: string
  readonly commonName: string
  readonly ttlHours: number
}

/**
 * A certificate authority whose private key is made inside Vault and never leaves
 * it. Everything that trusts it breaks if it is replaced, so Alchemy never does.
 */
export type RootCertificate = Resource<
  "Vault.RootCertificate",
  Props,
  { readonly issuerId: string; readonly certificate: string },
  never,
  Providers
>

export const RootCertificate = Resource<RootCertificate>("Vault.RootCertificate")

const Issuers = Schema.Struct({
  key_info: Schema.Record(Schema.String, Schema.Struct({ issuer_name: Schema.String })),
})
const Issuer = Schema.Struct({ certificate: Schema.String })

const describe = (certificate: string) => {
  const { ca, publicKey, subject, validFromDate, validToDate } = new X509Certificate(certificate)
  return {
    subject,
    ca,
    curve: publicKey.asymmetricKeyDetails?.namedCurve ?? "none",
    hours: Math.round((validToDate.getTime() - validFromDate.getTime()) / 3_600_000),
  }
}

export const rootCertificate: Setting<Props, RootCertificate["Attributes"], Vault, Vault> = {
  read: Effect.fn("RootCertificate.read")(function* ({ issuerName, mount }) {
    const { read } = yield* Vault
    const unexpected = Effect.mapError(
      () => new ApiError({ message: `Vault issuers of ${mount}: unexpected response` }),
    )
    // Asking for one that is missing is an error, so look in the list.
    const issuers = yield* read(`${mount}/issuers?list=true`)
    if (issuers === undefined) return undefined
    const { key_info } = yield* Schema.decodeUnknownEffect(Issuers)(issuers).pipe(unexpected)
    const issuerId = Object.entries(key_info).find(
      ([, { issuer_name }]) => issuer_name === issuerName,
    )?.[0]
    if (issuerId === undefined) return undefined
    const issuer = yield* read(`${mount}/issuer/${issuerId}`)
    const { certificate } = yield* Schema.decodeUnknownEffect(Issuer)(issuer).pipe(unexpected)
    return { issuerId, certificate }
  }),
  differences: ({ commonName, ttlHours }, { certificate }) =>
    compareValues(
      { subject: `CN=${commonName}`, ca: true, curve: "prime256v1", hours: ttlHours },
      describe(certificate),
    ),
  refuse: (_, live) =>
    live === undefined
      ? "it is gone. A new one would not be trusted, so restore Vault instead."
      : "a new certificate would not be trusted by what uses this one.",
  write: ({ commonName, issuerName, mount, ttlHours }) =>
    Vault.use(({ write }) =>
      write(`${mount}/issuers/generate/root/internal`, {
        common_name: commonName,
        exclude_cn_from_sans: true,
        issuer_name: issuerName,
        key_name: issuerName,
        key_type: "ec",
        key_bits: 256,
        max_path_length: 0,
        ttl: `${ttlHours}h`,
      }),
    ),
  name: ({ issuerName, mount }) => `${mount}/${issuerName}`,
}

export const RootCertificateProvider = () => settingProvider(RootCertificate, rootCertificate)
