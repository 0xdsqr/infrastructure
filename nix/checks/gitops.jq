# Prints one line for each broken rule. Input: every rendered resource, with the
# file it came from. $directories: every directory under gitops/components.
def name: "\(.kind) \(.metadata.name)";
def options: .metadata.annotations["argocd.argoproj.io/sync-options"] // "" | split(",");
def rule(message): if . then empty else message end;

"https://github.com/0xdsqr/infrastructure.git" as $repo
| "refs/heads/dev" as $branch
| map(.resource)
| (map(select(.kind == "AppProject")) | unique_by(.metadata.name)) as $projects
| (map(select(.kind == "ApplicationSet")) | unique_by(.metadata.name)) as $sets
| ($sets[] | select(.metadata.name == "indigo-platform") | .spec.generators[0].list.elements) as $components
| (
    # The repository is public.
    (.[] | select(.kind == "Secret") | "\(name): keep secrets in Vault, not in git"),

    # Losing one of these takes everything inside it along.
    (.[] | select(.kind == "Namespace" or .kind == "ApplicationSet")
      | name as $name
      | options | contains(["Prune=confirm", "Delete=confirm"])
      | rule("\($name): needs the sync options Prune=confirm and Delete=confirm")),

    ($sets[]
      | name as $name
      | .spec
      | (.syncPolicy | .applicationsSync == "create-update" and .preserveResourcesOnDeletion == true
        | rule("\($name): must never delete Applications or what they deployed")),
        (.goTemplate == true and .goTemplateOptions == ["missingkey=error"]
        | rule("\($name): must fail on a missing key"))),

    # Argo CD deploys this branch, and every other source is pinned.
    (.[] | select(.kind == "Application")
      | name as $name
      | .spec.source | .repoURL == $repo and .targetRevision == $branch
      | rule("\($name): must follow \($branch) of \($repo)")),
    ($sets[] | select(.metadata.name == "indigo-platform")
      | .spec.templatePatch | contains($repo) and contains($branch)
      | rule("indigo-platform: must follow \($branch) of \($repo)")),
    ($components[] | .name as $name
      | (.remoteSource // empty | .targetRevision | test("^[0-9a-f]{40}$")
        | rule("\($name): remoteSource needs a full commit")),
        (.charts // [] | .[] | .revision | test("^v?[0-9]+\\.[0-9]+\\.[0-9]+$")
        | rule("\($name): charts need an exact version"))),

    # What a component points at has to exist.
    ($components | group_by(.name)[] | select(length > 1) | "\(.[0].name): declared twice"),
    ($components[] | .name as $name | "gitops/components/\(.component)" as $directory
      | (if .manifests then "\($directory)/\(.manifests)"
          elif .charts or .remoteSource then empty
          else "\($directory)/overlays/indigo" end) as $path
      | $directories[0] | index($path) != null
      | rule("\($name): \($path) does not exist")),
    ([$components[] | {name, project: .project}]
      + [$sets[] | select(.metadata.name != "indigo-platform")
          | {name: .metadata.name, project: .spec.template.spec.project}]
      | .[] | .project as $project
      | any($projects[]; .metadata.name == $project)
      | rule("AppProject \($project) does not exist")),

    # A project only helps while it names exactly what it allows.
    ($projects[] | name as $name
      | select(.metadata.name != "default")
      | .spec
      | ((.sourceRepos // []) | index("*") == null | rule("\($name): any source repository")),
        ((.destinations // []) | all(.server != "*" and .namespace != "*")
        | rule("\($name): any destination")),
        ((.clusterResourceWhitelist // [])
        | all(.group != "*" and .kind != "*" and (.name // "*") != "*")
        | rule("\($name): cluster resources without a name")),
        ((.namespaceResourceWhitelist // []) | all(.group != "*" and .kind != "*")
        | rule("\($name): any namespaced resource"))),
    ($projects[] | select(.metadata.name == "default")
      | .spec.sourceRepos == [] and .spec.destinations == []
      | rule("AppProject default: must allow nothing"))
  )
