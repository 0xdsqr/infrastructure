# Renders everything Argo CD reads from this repo, validates it against the
# schemas in kubernetes-schemas.nix, and enforces the rules in gitops.jq.
{
  callPackage,
  jq,
  kubeconform,
  kustomize,
  runCommand,
  yq-go,
}:
let
  schemas = callPackage ./kubernetes-schemas.nix { };
in
runCommand "infrastructure-gitops-check"
  {
    nativeBuildInputs = [
      jq
      kubeconform
      kustomize
      yq-go
    ];
  }
  ''
    cd ${../..}
    mkdir "$TMPDIR/rendered"

    find gitops -path '*/overlays/*/kustomization.yaml' -o -path 'gitops/clusters/*/kustomization.yaml' |
      sort | while read -r file; do
        directory="$(dirname "$file")"
        kustomize build "$directory" > "$TMPDIR/rendered/''${directory//\//_}.yaml"
      done

    kubeconform -strict -summary -kubernetes-version ${schemas.kubernetesVersion} \
      -schema-location '${schemas}/{{ .Group }}/{{ .ResourceKind }}_{{ .ResourceAPIVersion }}.json' \
      "$TMPDIR/rendered"

    # Where a component can be read from, for the rule on missing directories.
    find gitops/components -type d | jq --raw-input . | jq --slurp . > "$TMPDIR/directories.json"

    yq --no-doc --output-format json --indent 0 '. | {"file": filename, "resource": .}' "$TMPDIR"/rendered/*.yaml |
      jq --slurp --raw-output --slurpfile directories "$TMPDIR/directories.json" \
        --from-file ${./gitops.jq} > "$TMPDIR/problems"
    if [ -s "$TMPDIR/problems" ]; then
      cat "$TMPDIR/problems" >&2
      exit 1
    fi

    touch "$out"
  ''
