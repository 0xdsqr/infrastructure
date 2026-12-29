// Throwaway stack that proves remote state, encryption and DNS changes work
// before any real resource moves. Nothing uses this record. Deploy it, deploy
// again with another REHEARSAL_VALUE, destroy it, then delete this file.
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import { Random } from "alchemy/Random"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"

import { state } from "../state.ts"

export default Alchemy.Stack(
  "cloudflare-rehearsal",
  { providers: Cloudflare.providers(), state },
  Effect.gen(function* () {
    // Kept in state only, so the second deploy has to decrypt it.
    yield* Random("secret")

    const record = yield* Cloudflare.DNS.Record("record", {
      zoneId: yield* Config.String("CLOUDFLARE_DSQR_DEV_ZONE_ID"),
      name: "alchemy-test.dsqr.dev",
      type: "TXT",
      content: yield* Config.String("REHEARSAL_VALUE").pipe(Config.withDefault("first")),
      ttl: 60,
    })
    return { name: record.name, content: record.content }
  }),
)
