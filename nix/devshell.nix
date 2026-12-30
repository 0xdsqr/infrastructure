{
  nodeModules,
  pkgs,
  treefmtWrapper,
}:
pkgs.mkShell {
  packages = with pkgs; [
    git
    importNpmLock.hooks.linkNodeModulesHook
    jq
    kubectl
    nodejs_26
    treefmtWrapper
  ];

  # linkNodeModulesHook links ./node_modules to this store path, so nobody runs
  # `npm install`. To change dependencies, edit package.json and run
  # `npm install --package-lock-only`.
  npmDeps = nodeModules;

  shellHook = ''
    linkNodeModulesHook

    echo "infrastructure dev shell"
    echo "  node: $(node --version)"
    echo "  npm:  $(npm --version)"
  '';
}
