// Verify a finished source build and select it in a checkout of the deployments
// repository. It never pushes, merges or deploys.
import { Config, Console, Effect, FileSystem, Path, Schema } from "effect"
import { Command, Flag } from "effect/cli"

import {
  changedFiles,
  Commit,
  decode,
  Digest,
  ensure,
  flags,
  github,
  main,
  ReleaseError,
  run as execute,
  runBytes,
} from "./command.ts"
import { type Application, applications, deployments, paths, source } from "./config.ts"
import * as pins from "./pins.ts"

const Repository = Schema.Struct({ full_name: Schema.String })
const Run = Schema.Struct({
  conclusion: Schema.NullOr(Schema.String),
  event: Schema.String,
  head_branch: Schema.NullOr(Schema.String),
  head_repository: Schema.NullOr(Repository),
  head_sha: Commit,
  path: Schema.String,
  repository: Repository,
  status: Schema.NullOr(Schema.String),
})
const Head = Schema.Struct({ sha: Commit })
const Comparison = Schema.Struct({ status: Schema.String })
const Artifacts = Schema.Struct({
  artifacts: Schema.Array(
    Schema.Struct({
      expired: Schema.Boolean,
      id: Schema.Finite,
      name: Schema.String,
      size_in_bytes: Schema.Finite,
    }),
  ),
})
const Images = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      commit: Commit,
      digest: Digest,
      image: Schema.String,
      platforms: Schema.Record(Schema.String, Digest),
      ref: Schema.String,
    }),
  ),
)

const ensureHead = Effect.fnUntraced(function* (repository: string, commit: string) {
  const { sha } = yield* github(Head, `repos/${repository}/commits/${source.branch}`)
  yield* ensure(sha === commit, `${commit} is no longer the head of ${repository}`)
})

const ensureTrustedRun = Effect.fnUntraced(function* (
  repository: string,
  run: string,
  commit: string,
) {
  const build = yield* github(Run, `repos/${repository}/actions/runs/${run}`)
  const wrong = [
    build.repository.full_name === repository || "another repository",
    build.head_repository?.full_name === repository || "a fork",
    build.path === source.workflow || `workflow ${build.path}`,
    ["push", "workflow_dispatch"].includes(build.event) || `event ${build.event}`,
    build.head_branch === source.branch || `branch ${build.head_branch}`,
    (build.status === "completed" && build.conclusion === "success") ||
      `${build.status}, ${build.conclusion}`,
    build.head_sha === commit || `commit ${build.head_sha}`,
  ].filter((reason) => reason !== true)
  yield* ensure(wrong.length === 0, `Run ${run} cannot be released: ${wrong.join("; ")}`)
})

/** The digest that the build recorded for this application. */
const builtImage = Effect.fnUntraced(function* (app: Application, run: string, commit: string) {
  const { image, repository } = applications[app]
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const { artifacts } = yield* github(
    Artifacts,
    `repos/${repository}/actions/runs/${run}/artifacts?name=${source.artifact}&per_page=100`,
  )
  const [artifact, ...others] = artifacts.filter(
    ({ expired, name, size_in_bytes }) =>
      name === source.artifact && !expired && size_in_bytes <= 1024 * 1024,
  )
  if (artifact === undefined || others.length > 0) {
    return yield* new ReleaseError({
      message: `Run ${run} needs exactly one ${source.artifact} artifact`,
    })
  }
  const archive = path.join(yield* fs.makeTempDirectoryScoped(), "artifact.zip")
  yield* fs.writeFile(
    archive,
    yield* runBytes("gh", ["api", `repos/${repository}/actions/artifacts/${artifact.id}/zip`]),
  )
  // Print the one expected member. Nothing from an artifact is unpacked to disk.
  const members = yield* execute("unzip", ["-Z1", archive])
  yield* ensure(members.trim() === "images.json", "The artifact holds more than images.json")
  const images = yield* execute("unzip", ["-p", archive, "images.json"]).pipe(
    Effect.flatMap(decode(Images, "images.json")),
  )
  const built = images[app]
  if (built === undefined) return yield* new ReleaseError({ message: `images.json: no ${app}` })
  yield* ensure(
    built.image === image &&
      built.commit === commit &&
      built.ref === `${image}@${built.digest}` &&
      source.platforms.every((platform) => platform in built.platforms),
    `images.json: ${app} is not ${image} for ${source.platforms.join(" and ")} at ${commit}`,
  )
  return built.digest
}, Effect.scoped)

const verifyProvenance = (app: Application, digest: string, commit: string) => {
  const { image, repository } = applications[app]
  return execute("gh", [
    "attestation",
    "verify",
    `oci://${image}@${digest}`,
    "--repo",
    repository,
    "--signer-workflow",
    `${repository}/${source.workflow}`,
    "--source-ref",
    `refs/heads/${source.branch}`,
    "--source-digest",
    commit,
    "--deny-self-hosted-runners",
  ])
}

const promote = Effect.fn("release.promote")(function* ({
  app,
  commit,
  run,
  write,
}: {
  readonly app: Application
  readonly commit: string
  readonly run: string
  readonly write: boolean
}) {
  const fs = yield* FileSystem.FileSystem
  const { flakeInput, repository } = applications[app]
  const files = paths(app)

  if (write) {
    yield* ensure((yield* changedFiles).length === 0, "The checkout has uncommitted changes")
    const [head, main] = yield* Effect.all([
      execute("git", ["rev-parse", "HEAD"]),
      execute("git", ["rev-parse", `origin/${deployments.branch}`]),
    ])
    yield* ensure(head === main, `The checkout is not at origin/${deployments.branch}`)
  }

  yield* ensureHead(repository, commit)
  yield* ensureTrustedRun(repository, run, commit)

  const before = yield* Effect.all({
    lock: fs.readFileString(files.lock),
    release: fs.readFileString(files.release),
    values: fs.readFileString(files.values),
  })
  const selected = yield* pins.current(app, before)
  const { status } = yield* github(
    Comparison,
    `repos/${repository}/compare/${selected.commit}...${commit}`,
  )
  yield* ensure(
    status === "ahead" || status === "identical",
    `${commit} does not follow the current release ${selected.commit}: roll back by hand`,
  )

  const digest = yield* builtImage(app, run, commit)
  yield* verifyProvenance(app, digest, commit)

  if (selected.commit === commit) {
    yield* ensure(selected.digest === digest, `${commit} was rebuilt: review the new image by hand`)
    return yield* Console.log(`${app} is already at ${commit}.`)
  }
  if (!write) return yield* Console.log(`${app} can move to ${commit} (${digest}).`)

  const next = yield* pins.select(app, before, { commit, digest, run })
  yield* fs.writeFileString(files.release, next.release)
  yield* fs.writeFileString(files.values, next.values)
  yield* execute("nix", ["flake", "update", flakeInput, "--no-warn-dirty"])
  const after = { ...next, lock: yield* fs.readFileString(files.lock) }
  // Also catches a source push since the first look: Nix locks the newest commit.
  yield* pins.current(app, after)
  yield* pins.ensureOnlySourceChanged(app, before.lock, after.lock)

  const output = yield* Config.String("GITHUB_OUTPUT").pipe(Config.withDefault(""))
  if (output !== "") yield* fs.writeFileString(output, "changed=true\n", { flag: "a" })
  yield* Console.log(`${app} now selects ${commit} (${digest}).`)
})

main(
  Command.make(
    "gitops-promote",
    {
      ...flags,
      write: Flag.Boolean("write").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Update the pins in this checkout. Without it, only verify"),
      ),
    },
    promote,
  ).pipe(Command.withDescription("Verify a source build and select it for production")),
)
