#!/usr/bin/env node

import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Effect } from "effect"

import { runGitOpsCheckCli } from "../check.ts"
import { runGitOpsMain } from "../main.ts"

runGitOpsMain(
  runGitOpsCheckCli(process.argv.slice(2)).pipe(Effect.provide(NodeServices.layer)),
).pipe(NodeRuntime.runMain)
