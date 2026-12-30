# The JSON schemas of the kinds we use. For a new kind or a newer cluster, change
# the values below, set outputHash to lib.fakeHash, and copy the hash that Nix reports.
{
  cacert,
  curl,
  lib,
  stdenvNoCC,
}:
let
  kubernetesVersion = "1.36.0";

  kubernetes = "https://raw.githubusercontent.com/yannh/kubernetes-json-schema/d1c4696e4196b30341bd6831f1eaead0585ce936/v${kubernetesVersion}-standalone-strict";
  customResources = "https://raw.githubusercontent.com/datreeio/CRDs-catalog/30883252474b5f2f5eba6a187d7bdc40da0678da";

  # Named as in the catalogs: <kind>-<group>-<version> and <group>/<kind>_<version>.
  schemas =
    lib.mapAttrs (_: file: "${kubernetes}/${file}.json") {
      "apps/deployment_v1" = "deployment-apps-v1";
      "networking.k8s.io/networkpolicy_v1" = "networkpolicy-networking-v1";
      "policy/poddisruptionbudget_v1" = "poddisruptionbudget-policy-v1";
      "rbac.authorization.k8s.io/clusterrole_v1" = "clusterrole-rbac-v1";
      "rbac.authorization.k8s.io/clusterrolebinding_v1" = "clusterrolebinding-rbac-v1";
      "rbac.authorization.k8s.io/role_v1" = "role-rbac-v1";
      "rbac.authorization.k8s.io/rolebinding_v1" = "rolebinding-rbac-v1";
      "v1/configmap_v1" = "configmap-v1";
      "v1/namespace_v1" = "namespace-v1";
      "v1/serviceaccount_v1" = "serviceaccount-v1";
    }
    // lib.genAttrs [
      "argoproj.io/application_v1alpha1"
      "argoproj.io/applicationset_v1alpha1"
      "argoproj.io/appproject_v1alpha1"
      "cilium.io/ciliumnetworkpolicy_v2"
      "external-secrets.io/clustersecretstore_v1"
      "external-secrets.io/externalsecret_v1"
      "gateway.envoyproxy.io/envoyproxy_v1alpha1"
      "gateway.networking.k8s.io/backendtlspolicy_v1"
      "gateway.networking.k8s.io/gateway_v1"
      "gateway.networking.k8s.io/gatewayclass_v1"
      "gateway.networking.k8s.io/httproute_v1"
      "generators.external-secrets.io/vaultdynamicsecret_v1alpha1"
      "metallb.io/ipaddresspool_v1beta1"
      "metallb.io/l2advertisement_v1beta1"
    ] (file: "${customResources}/${file}.json");
in
stdenvNoCC.mkDerivation {
  name = "kubernetes-schemas-${kubernetesVersion}";
  passthru = { inherit kubernetesVersion; };

  nativeBuildInputs = [
    cacert
    curl
  ];

  buildCommand = lib.concatStringsSep "\n" (
    lib.mapAttrsToList (file: url: ''
      curl --fail --silent --show-error --location --retry 3 --create-dirs \
        --output "$out/${file}.json" ${url}
    '') schemas
  );

  outputHashMode = "recursive";
  outputHash = "sha256-WJYWX6+pp1bpafyugdvK93adatHi81dV86LD81fXm6g=";
}
