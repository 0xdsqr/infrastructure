import type { FirewallProps, ServerProps } from "@alchemy.run/hetzner"

const labels = { role: "mail", provider: "hetzner", stack: "mail" }

const home = {
  ipv4: "98.156.203.63/32",
  ipv6: "2603:8080:7000:4c14:7400:4c92:47a4:6f56/128",
}

const mailServicePorts = ["25", "80", "443", "465", "587", "993", "4190"]

export const mailServer = {
  name: "mail-vps",
  // Changing the type, location or image would replace the server.
  serverType: "cpx11",
  location: "ash",
  image: "ubuntu-24.04",
  // No Alchemy setup script or deploy key: NixOS manages this machine.
  bootstrap: false,
  enableIpv4: true,
  enableIpv6: true,
  deleteProtection: false,
  labels: { ...labels, os: "bootstrap-linux" },
} satisfies ServerProps

/** Installed only when a server is created. */
export const sshKeyName = "dsqr-homelab"

export const mailHostname = "mx.dsqr.dev"

export const mailFirewall = {
  name: "mail-vps-ssh",
  labels,
  rules: [
    {
      direction: "in",
      protocol: "tcp",
      port: "22",
      sourceIps: [home.ipv4],
      description: "SSH from home IPv4",
    },
    {
      direction: "in",
      protocol: "tcp",
      port: "22",
      sourceIps: [home.ipv6],
      description: "SSH from home IPv6",
    },
    ...mailServicePorts.map((port) => ({
      direction: "in" as const,
      protocol: "tcp" as const,
      port,
      sourceIps: ["0.0.0.0/0", "::/0"],
      description: `mail service tcp/${port}`,
    })),
  ],
} satisfies FirewallProps
