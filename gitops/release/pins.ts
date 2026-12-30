// The three files that select a production release: the source commit, the image
// digest, and the lock on the source that supplies the chart.
import { isDeepStrictEqual } from "node:util"
import { Effect, Schema } from "effect"
import { type Document, parseDocument } from "yaml"

import { Commit, decode, Digest, ensure, ReleaseError } from "./command.ts"
import { type Application, applications } from "./config.ts"

type Pins = { readonly lock: string; readonly release: string; readonly values: string }

const Release = Schema.Struct({ sourceRevision: Commit })
const Values = Schema.Struct({ image: Schema.Struct({ digest: Digest }) })
const Lock = Schema.fromJsonString(
  Schema.Struct({ nodes: Schema.Record(Schema.String, Schema.Unknown) }),
)
const Input = Schema.Struct({
  flake: Schema.Literal(false),
  locked: Schema.Struct({
    lastModified: Schema.Finite,
    narHash: Schema.String.check(Schema.isPattern(/^sha256-[A-Za-z0-9+/]+={0,2}$/)),
    owner: Schema.String,
    repo: Schema.String,
    rev: Commit,
    type: Schema.Literal("github"),
  }),
  original: Schema.Struct({
    owner: Schema.String,
    repo: Schema.String,
    type: Schema.Literal("github"),
  }),
})

const yaml = (text: string, what: string): Effect.Effect<Document, ReleaseError> => {
  const document = parseDocument(text)
  const [error] = document.errors
  return error
    ? Effect.fail(new ReleaseError({ message: `${what}: ${error.message}` }))
    : Effect.succeed(document)
}

// Extra keys fail: none of them may ride along with a release.
const lockedInput = Effect.fnUntraced(function* (app: Application, lock: string) {
  const { flakeInput, repository } = applications[app]
  const { nodes } = yield* decode(Lock, "flake.lock")(lock)
  const { locked, original } = yield* Schema.decodeUnknownEffect(Input, {
    onExcessProperty: "error",
  })(nodes[flakeInput]).pipe(
    Effect.mapError(
      ({ message }) => new ReleaseError({ message: `flake.lock ${flakeInput}: ${message}` }),
    ),
  )
  yield* ensure(
    [locked, original].every(({ owner, repo }) => `${owner}/${repo}` === repository),
    `flake.lock: ${flakeInput} is not ${repository}`,
  )
  return locked
})

/** The release that the files select. Fails when they disagree. */
export const current = Effect.fnUntraced(function* (app: Application, pins: Pins) {
  const release = yield* yaml(pins.release, "release.yaml")
  const { sourceRevision } = yield* decode(Release, "release.yaml")(release.toJS())
  yield* ensure(
    isDeepStrictEqual(release.toJS(), { sourceRevision }),
    "release.yaml: only sourceRevision is allowed",
  )
  const values = yield* yaml(pins.values, "values.yaml")
  const { image } = yield* decode(Values, "values.yaml")(values.toJS())
  const { rev } = yield* lockedInput(app, pins.lock)
  yield* ensure(rev === sourceRevision, "release.yaml and flake.lock select different commits")
  return { commit: sourceRevision, digest: image.digest }
})

/** The release files with new pins. Comments and every other setting stay as they are. */
export const select = Effect.fnUntraced(function* (
  app: Application,
  pins: Pick<Pins, "release" | "values">,
  next: { readonly commit: string; readonly digest: string; readonly run: string },
) {
  const release = yield* yaml(pins.release, "release.yaml")
  const values = yield* yaml(pins.values, "values.yaml")
  release.set("sourceRevision", next.commit)
  values.setIn(["image", "digest"], next.digest)
  const evidence = `# CI ${next.run}, ${applications[app].repository} commit ${next.commit}.`
  return {
    release: release.toString(),
    values: values.toString().replace(/^# CI .*$/m, evidence),
  }
})

/** The lock may only differ in this application's own source. */
export const ensureOnlySourceChanged = Effect.fnUntraced(function* (
  app: Application,
  before: string,
  after: string,
) {
  const { flakeInput } = applications[app]
  const others = (lock: string) =>
    Effect.gen(function* () {
      yield* lockedInput(app, lock)
      const root = yield* decode(
        Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
        "flake.lock",
      )(lock)
      const { nodes } = yield* decode(Lock, "flake.lock")(lock)
      return { ...root, nodes: { ...nodes, [flakeInput]: undefined } }
    })
  yield* ensure(
    isDeepStrictEqual(yield* others(before), yield* others(after)),
    `flake.lock: more than ${flakeInput} changed`,
  )
})
