import * as Config from "effect/Config"

export const environment = Config.all({
  zoneIds: Config.all({
    dsqrDev: Config.String("CLOUDFLARE_DSQR_DEV_ZONE_ID"),
    fidaraIo: Config.String("CLOUDFLARE_FIDARA_ZONE_ID"),
    tastingswithtayCom: Config.String("CLOUDFLARE_TWT_ZONE_ID"),
  }),
  // Read from the Hetzner stack once that has moved over.
  mailIpv4: Config.String("HETZNER_MAIL_IPV4"),
})
