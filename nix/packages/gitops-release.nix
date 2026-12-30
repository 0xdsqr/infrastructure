{
  gh,
  git,
  lib,
  nix,
  nodejs_26,
  nodeModules,
  runCommand,
  unzip,
  writeShellApplication,
}:
let
  # Node runs the TypeScript as it is, so there is nothing to build.
  source = runCommand "gitops-release-source" { } ''
    mkdir "$out"
    cp ${../../gitops/release}/*.ts "$out"
    echo '{ "type": "module" }' > "$out/package.json"
    ln -s ${nodeModules}/node_modules "$out/node_modules"
  '';

  command =
    name: file:
    writeShellApplication {
      inherit name;
      runtimeInputs = [
        gh
        git
        nix
        nodejs_26
        unzip
      ];
      text = ''exec node ${source}/${file} "$@"'';
    };
in
lib.mapAttrs command {
  gitops-promote = "promote.ts";
  gitops-release-pr = "open-pr.ts";
}
