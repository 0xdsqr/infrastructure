// What both release commands share: their flags, and running git, gh and nix.
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { ByteSize, Data, Effect, type PlatformError, Schema, Stream } from "effect"
import { Command, Flag } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { type Application, applications } from "./config.ts"

export class ReleaseError extends Data.TaggedError("ReleaseError")<{
  readonly message: string
}> {}

/** Stop with `message` unless `condition` holds. */
export const ensure = (condition: boolean, message: string) =>
  condition ? Effect.void : Effect.fail(new ReleaseError({ message }))

export const Commit = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}$/))
export const Digest = Schema.String.check(Schema.isPattern(/^sha256:[a-f0-9]{64}$/))
export const RunId = Schema.String.check(Schema.isPattern(/^[1-9][0-9]*$/))

export const flags = {
  app: Flag.Literals("app", Object.keys(applications) as Array<Application>).pipe(
    Flag.withDescription("Application to release"),
  ),
  commit: Flag.String("commit").pipe(
    Flag.withSchema(Commit),
    Flag.withDescription("Source commit that was built"),
  ),
  run: Flag.String("run").pipe(
    Flag.withSchema(RunId),
    Flag.withDescription("ID of the source CI run that built it"),
  ),
}

const collect = (name: string, output: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
  output.pipe(
    Stream.mapError(({ message }) => new ReleaseError({ message: `${name}: ${message}` })),
    Stream.limitBytes(ByteSize.mebibytes(4), () =>
      Stream.fail(new ReleaseError({ message: `${name}: more than 4 MiB of output` })),
    ),
    Stream.mkUint8Array,
  )

/** Run a command, without a shell, and return its output. */
export const runBytes = Effect.fn("release.run")(
  function* (name: string, args: ReadonlyArray<string>, input?: string) {
    const { spawn } = yield* ChildProcessSpawner.ChildProcessSpawner
    const child = yield* spawn(
      ChildProcess.make(name, args, {
        stdin: input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input)),
      }),
    )
    const { code, stderr, stdout } = yield* Effect.all(
      {
        stdout: collect(name, child.stdout),
        stderr: collect(name, child.stderr),
        code: child.exitCode,
      },
      { concurrency: "unbounded" },
    )
    yield* ensure(
      code === 0,
      `${name} ${args[0]} failed (${code}): ${new TextDecoder().decode(stderr).trim()}`,
    )
    return stdout
  },
  Effect.scoped,
  Effect.timeout("2 minutes"),
)

export const run = (name: string, args: ReadonlyArray<string>, input?: string) =>
  Effect.map(runBytes(name, args, input), (bytes) => new TextDecoder().decode(bytes))

export const decode =
  <S extends Schema.Constraint>(schema: S, what: string) =>
  (value: unknown) =>
    Schema.decodeUnknownEffect(schema)(value).pipe(
      Effect.mapError(({ message }) => new ReleaseError({ message: `${what}: ${message}` })),
    )

/** Call the GitHub API, as a POST when there is a body. */
export const github = <S extends Schema.Constraint>(schema: S, path: string, body?: unknown) =>
  run(
    "gh",
    ["api", path, ...(body === undefined ? [] : ["--method", "POST", "--input", "-"])],
    body === undefined ? undefined : JSON.stringify(body),
  ).pipe(Effect.flatMap(decode(Schema.fromJsonString(schema), path)))

export const changedFiles = Effect.map(
  run("git", ["status", "--porcelain", "--untracked-files=all", "--no-renames"]),
  (output) => output.split("\n").filter(Boolean),
)

export const main = <Name extends string, Input, ContextInput, E>(
  command: Command.Command<Name, Input, ContextInput, E, NodeServices.NodeServices>,
) =>
  command.pipe(
    Command.run({ version: "1.0.0" }),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  )
