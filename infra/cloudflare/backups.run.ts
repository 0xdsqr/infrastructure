// The R2 bucket that holds platform backups. It is a stack of its own so that
// only this one uses CLOUDFLARE_R2_API_TOKEN: the token that manages DNS and
// tunnels cannot touch the backups.
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import { protect } from "alchemy/RemovalPolicy"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { state } from "../state.ts"
import { backupBucket } from "./config.ts"

// Alchemy only reads CLOUDFLARE_API_TOKEN, so hand it the R2 token under that
// name. Remote state is built separately and keeps using the main token.
const r2Token = ConfigProvider.layerAdd(
  Effect.map(Config.String("CLOUDFLARE_R2_API_TOKEN"), (token) =>
    ConfigProvider.fromUnknown({ CLOUDFLARE_API_TOKEN: token }),
  ),
  { asPrimary: true },
)

export default Alchemy.Stack(
  "cloudflare-backups",
  { providers: Cloudflare.providers().pipe(Layer.provide(r2Token), Layer.orDie), state },
  Effect.gen(function* () {
    const bucket = yield* Cloudflare.R2.Bucket("platform-backups", backupBucket)
    return { bucketName: bucket.bucketName }
  }).pipe(protect()),
)
