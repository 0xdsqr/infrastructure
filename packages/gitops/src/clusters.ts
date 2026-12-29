import { Path } from "@effect/platform"
import { Effect } from "effect"

import {
  asString,
  listDirectories,
  nestedValue,
  parseYamlDocuments,
  readYamlRecord,
  renderKustomization,
  requirePathType,
  validate,
  type YamlRecord,
} from "./runtime.ts"

const stringAt = (record: YamlRecord | undefined, ...path: readonly string[]) =>
  asString(nestedValue(record, ...path))

const validateRootApplication = Effect.fn("GitOps.clusters.validateRootApplication")(function* (
  cluster: string,
  rootApplicationPath: string,
) {
  const root = yield* readYamlRecord(rootApplicationPath)
  const name = stringAt(root, "metadata", "name")
  const namespace = stringAt(root, "metadata", "namespace")
  const destinationNamespace = stringAt(root, "spec", "destination", "namespace")
  const destinationServer = stringAt(root, "spec", "destination", "server")
  const repositoryUrl = stringAt(root, "spec", "source", "repoURL")
  const targetRevision = stringAt(root, "spec", "source", "targetRevision")
  const sourcePath = stringAt(root, "spec", "source", "path")

  yield* validate(
    name === cluster,
    `Cluster directory ${cluster} disagrees with root Application name ${name ?? "<missing>"}`,
    rootApplicationPath,
  )
  yield* validate(
    namespace !== undefined && destinationNamespace === namespace,
    `Cluster ${cluster} root destination namespace must match its metadata namespace`,
    rootApplicationPath,
  )
  yield* validate(
    sourcePath === `gitops/clusters/${cluster}/applications`,
    `Cluster ${cluster} root Application must source gitops/clusters/${cluster}/applications`,
    rootApplicationPath,
  )
  yield* validate(
    destinationServer?.startsWith("https://") === true,
    `Cluster ${cluster} destination server must use HTTPS`,
    rootApplicationPath,
  )
  yield* validate(
    repositoryUrl?.startsWith("https://") === true,
    `Cluster ${cluster} repository URL must use HTTPS`,
    rootApplicationPath,
  )
  yield* validate(
    targetRevision !== undefined,
    `Cluster ${cluster} root Application must declare a target revision`,
    rootApplicationPath,
  )
})

const validateCluster = Effect.fn("GitOps.clusters.validateCluster")(function* (
  clusterDirectory: string,
) {
  const path = yield* Path.Path
  const cluster = path.basename(clusterDirectory)
  const applicationsDirectory = path.join(clusterDirectory, "applications")
  const bootstrapDirectory = path.join(clusterDirectory, "bootstrap")
  const rootApplicationPath = path.join(bootstrapDirectory, "argocd-app-of-apps.yaml")

  yield* requirePathType(
    path.join(applicationsDirectory, "kustomization.yaml"),
    "File",
    `Cluster ${cluster} is missing applications/kustomization.yaml`,
  )
  yield* requirePathType(
    rootApplicationPath,
    "File",
    `Cluster ${cluster} is missing bootstrap/argocd-app-of-apps.yaml`,
  )
  yield* validateRootApplication(cluster, rootApplicationPath)

  // Every cluster is native: its root Application only declares ApplicationSets,
  // and the ApplicationSet controller owns the generated Applications.
  const declared = yield* parseYamlDocuments(
    applicationsDirectory,
    yield* renderKustomization(applicationsDirectory),
  )
  yield* validate(
    declared.length > 0 && declared.every((resource) => resource.kind === "ApplicationSet"),
    `Cluster ${cluster} must declare only native ApplicationSets`,
    applicationsDirectory,
  )
  yield* renderKustomization(bootstrapDirectory)
})

export const validateGitOpsClusters = Effect.fn("GitOps.clusters.validate")(function* (
  repoRoot: string,
) {
  const path = yield* Path.Path
  const clustersDirectory = path.join(repoRoot, "gitops", "clusters")
  yield* requirePathType(
    clustersDirectory,
    "Directory",
    `Expected gitops/clusters under ${repoRoot}`,
  )
  const clusterDirectories = yield* listDirectories(clustersDirectory)
  yield* validate(
    clusterDirectories.length > 0,
    `No GitOps clusters are declared under ${clustersDirectory}`,
    clustersDirectory,
  )
  yield* Effect.forEach(clusterDirectories, validateCluster, { concurrency: 1, discard: true })
})
