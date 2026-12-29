{
  importNpmLock,
  nodejs_26,
}:
# Every tarball is fetched by the integrity hash in package-lock.json, so there
# is no npmDepsHash to refresh when the lockfile changes.
importNpmLock.buildNodeModules {
  npmRoot = ../..;
  nodejs = nodejs_26;
  derivationArgs = {
    pname = "infrastructure-node-modules";
    npmRebuildFlags = [ "--ignore-scripts" ];
  };
}
