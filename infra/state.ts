// Remote state shared by every stack: a Worker (`alchemy-state-store`) in the
// Cloudflare account. Secrets are encrypted here, before they leave this
// machine, with ALCHEMY_STATE_PASSPHRASE. Losing the passphrase loses them.
//
// Outside CI any command that reads state, `alchemy plan` included, creates the
// store if it is missing. Create it on purpose with `npm run state:bootstrap`.
import * as Cloudflare from "@alchemy.run/cloudflare"
import { passphraseEncryption } from "alchemy/State/PassphraseEncryption"
import * as Layer from "effect/Layer"

export const state = Cloudflare.state().pipe(
  // A missing or empty passphrase stops the command.
  Layer.provide(passphraseEncryption().pipe(Layer.orDie)),
)
