// Open a pull request with the pins that gitops-promote selected. Runs only in the
// deployments repository's own workflow.
import { Config, Console, Effect, FileSystem, Schema } from "effect"
import { Command } from "effect/cli"
import { Base64 } from "effect/encoding"

import { changedFiles, ensure, flags, github, main, run as execute } from "./command.ts"
import { type Application, applications, deployments, paths } from "./config.ts"
import * as pins from "./pins.ts"

const Ref = Schema.Struct({ object: Schema.Struct({ sha: Schema.String }) })
const PullRequests = Schema.Array(Schema.Struct({ head: Schema.Struct({ ref: Schema.String }) }))
const Committed = Schema.Struct({
  data: Schema.Struct({
    createCommitOnBranch: Schema.Struct({ commit: Schema.Struct({ oid: Schema.String }) }),
  }),
})
const PullRequest = Schema.Struct({ html_url: Schema.String })

const openPullRequest = Effect.fn("release.openPullRequest")(function* ({
  app,
  commit,
  run,
}: {
  readonly app: Application
  readonly commit: string
  readonly run: string
}) {
  const fs = yield* FileSystem.FileSystem
  const { branch: base, repository } = deployments
  const environment = yield* Config.all({
    repository: Config.String("GITHUB_REPOSITORY"),
    ref: Config.String("GITHUB_REF"),
  })
  yield* ensure(
    environment.repository === repository && environment.ref === `refs/heads/${base}`,
    `Run this only from ${base} in ${repository}`,
  )

  // Rebuild the change from HEAD, so nothing else in the checkout can get in.
  const files = paths(app)
  const committed = (file: string) => execute("git", ["show", `HEAD:${file}`])
  const before = yield* Effect.all({
    lock: committed(files.lock),
    release: committed(files.release),
    values: committed(files.values),
  })
  const after = yield* Effect.all({
    lock: fs.readFileString(files.lock),
    release: fs.readFileString(files.release),
    values: fs.readFileString(files.values),
  })
  const { digest, ...selected } = yield* pins.current(app, after)
  const expected = yield* pins.select(app, before, { commit, digest, run })
  const changed = yield* changedFiles
  yield* ensure(
    selected.commit === commit &&
      after.release === expected.release &&
      after.values === expected.values &&
      changed.toSorted().join() ===
        Object.values(files)
          .map((file) => ` M ${file}`)
          .toSorted()
          .join(),
    `The checkout holds more than the release of ${commit}: ${changed.join(", ")}`,
  )
  yield* pins.ensureOnlySourceChanged(app, before.lock, after.lock)

  const prefix = `release/${app}-`
  const open = yield* github(PullRequests, `repos/${repository}/pulls?state=open&per_page=100`)
  if (open.some(({ head }) => head.ref.startsWith(prefix))) {
    return yield* Console.log(`A release of ${app} is already waiting for review.`)
  }

  const head = (yield* execute("git", ["rev-parse", "HEAD"])).trim()
  const remote = yield* github(Ref, `repos/${repository}/git/ref/heads/${base}`)
  yield* ensure(remote.object.sha === head, `${base} moved on: run the promotion again`)

  // Creating a branch that exists fails, so a retry never overwrites one.
  const branch = `${prefix}${run}`
  yield* github(Ref, `repos/${repository}/git/refs`, { ref: `refs/heads/${branch}`, sha: head })
  const title = `release(${app}): promote ${commit.slice(0, 12)}`
  const additions = yield* Effect.forEach(Object.values(files), (path) =>
    Effect.map(fs.readFile(path), (contents) => ({
      path,
      contents: Base64.encode(contents),
    })),
  )
  // GitHub signs commits that are made through this mutation.
  yield* github(Committed, "graphql", {
    query:
      "mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }",
    variables: {
      input: {
        branch: { repositoryNameWithOwner: repository, branchName: branch },
        expectedHeadOid: head,
        message: { headline: title },
        fileChanges: { additions },
      },
    },
  })
  const { html_url } = yield* github(PullRequest, `repos/${repository}/pulls`, {
    base,
    head: branch,
    title,
    body: [
      `Move **${app}** to \`${commit}\`, built by https://github.com/${applications[app].repository}/actions/runs/${run}.`,
      "Checked: a successful build of the current source head, signed provenance, an image for both platforms, and a commit that follows the current release.",
      "Merging deploys the new pins to every application with automatic sync. Reverting the merge rolls the image and chart back, but not database changes.",
    ].join("\n\n"),
  })
  yield* Console.log(html_url)
})

main(
  Command.make("gitops-release-pr", flags, openPullRequest).pipe(
    Command.withDescription("Open a pull request for the selected release"),
  ),
)
