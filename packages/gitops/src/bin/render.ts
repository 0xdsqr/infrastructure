#!/usr/bin/env node

import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Effect } from "effect"

import { runGitOpsMain } from "../main.ts"
import { runGitOpsRenderCli } from "../render.ts"

runGitOpsMain(
  runGitOpsRenderCli(process.argv.slice(2)).pipe(Effect.provide(NodeServices.layer)),
).pipe(NodeRuntime.runMain)
