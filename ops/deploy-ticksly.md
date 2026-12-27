# The hub on Ticksly's Kubernetes (production)

Ticksly-specific runbook for TCK-3182: `https://app.harnessly.ru` and `https://<id>.run.harnessly.ru`. The general
way to run a hub is [deploy.md](../docs/hub/deploy.md); this page is what is different here. The text is in English like the rest of
`docs/hub/`; names of paths and records are exact.

## Where things live

| What | Where |
| --- | --- |
| Code, CI, image | GitLab `harnessly/harnessly` (`.gitlab-ci.yml`), image `registry.ticksly.ru/harnessly/harnessly/hub` (Dockerfile target `hub`) |
| Deploy | `ticksly/platform/k8s-infra`: `environments/harnessly-hub/prod/values.yaml` (chart `charts/microservice`) and the Argo CD application `manual/argocd-apps/prod/harnessly-hub.yaml` (listed in that folder's `kustomization.yaml`) |
| Cluster | the main (Moscow) cluster, namespace `harnessly` (its own, fenced off from Ticksly, see [Isolation](#isolation)), release `harnessly-hub`; one replica, `Recreate`, no replica in Saint Petersburg |
| Database | `harnessly-hub-postgres` (chart Postgres, Postgres 16, one copy on a Longhorn volume, nightly restic backup and a daily restore check), database `harnessly` |
| Certificates | cert-manager, ClusterIssuer `letsencrypt-dns` (DNS-01 through the Selectel DNS webhook), secrets `harnessly-hub-tls` and `harnessly-hub-run-tls` |
| Secrets | OpenBao, store `bao-prod`, via External Secrets (below) |

Production settings (all in the values file, none in the image):

| Variable | Value |
| --- | --- |
| `HUB_PUBLIC_URL` | `https://app.harnessly.ru` |
| `HUB_RUNTIME_DOMAIN` | `run.harnessly.ru` (same site as the hub, see [the residual risk](#the-machines-domain-is-on-the-hubs-site)) |
| `HUB_ALLOW_SAME_SITE_RUNTIME` | `"1"`: without it the hub refuses to start with this runtime domain in the cloud edition |
| `HUB_EDITION` | `cloud` |
| `HUB_ORGS` | `on`: the cloud edition does not start with `off` |
| `HUB_ACCESS_ENFORCE` | `on`: the cloud edition does not start with `off` or `warn` |
| `HUB_RESOURCE_ACCESS` | `on`: the cloud edition does not start without it |
| `HUB_SIGNUP` | `invite` |
| `HUB_ADMIN_EMAILS` | `gebodiksch@gmail.com` |
| `HUB_SSH` | `off` (the hub never logs into servers; no data volume) |
| `HUB_TRUSTED_PROXIES` | `10.10.0.0/16`: the cluster's pod CIDR (Cilium `cluster-pool`), which holds the `ingress-nginx` controller pods (`10.10.0.95`, `10.10.1.188` on 2026-10-25). The range is wider than the controller, so the chart's `networkPolicy` lets only the `ingress` namespace reach the hub's pod: no other pod can send `X-Forwarded-For` to it. The controller sees a person's own address (Service `externalTrafficPolicy: Local` and the PROXY protocol, both checked on 2026-10-25). Re-check the range with `kubectl -n kube-system get cm cilium-config -o jsonpath='{.data.cluster-pool-ipv4-cidr}'` if the cluster is rebuilt |
| `HUB_DATABASE_URL` | built by an ExternalSecret (template) from `harnessly-hub/postgres`, `sslmode=disable` inside the cluster |
| `HUB_SECRET_KEY` | not set: it only seals the SSH keys of spaces, and SSH is off. Set it (`openssl rand -base64 32`, a fifth OpenBao path) before ever turning `HUB_SSH` on, because the pod has no data volume for a key file |

Mail goes through the same Selectel SMTP account as Ticksly's own mail (`prod/selectel/smtp`, host
`smtp.mail.selcloud.ru:1126`, STARTTLS) and from the same verified sender: `HUB_MAIL_FROM` is
`Harnessly <report@ticksly.ru>`. `harnessly-hub/smtp` holds the URL built from that account.

## Isolation

The hub hosts strangers and their machines, so it must not reach anything of Ticksly. It lives in its own namespace
`harnessly`, and the Argo CD application `harnessly-isolation` (`manual/harnessly/prod` in k8s-infra) puts one
NetworkPolicy on every pod of it:

- out: the cluster DNS, the namespace's own pods (the hub and its Postgres), and the internet as `0.0.0.0/0` minus the
  private ranges and the public address of the ingress (`45.131.97.188`, which from inside the cluster leads straight
  to Ticksly's sites). With Cilium, a CIDR rule never matches pods or nodes of the cluster, so no Ticksly pod, Service or
  node is reachable;
- in: `ingress-nginx`, `monitoring` (the Postgres exporter) and the namespace's own pods.

The pod has no service account token. The only secrets in the namespace are the hub's own (`harnessly-hub/*`), the
registry pull secret and the backup repository of its database. Check the fence after any change:

```sh
# a throwaway pod in the namespace: Ticksly must time out, the internet must answer
kubectl -n harnessly run fence-check --rm -i --restart=Never --image=busybox:1.36 -- \
  sh -c 'wget -qO- -T 3 http://email-service.ticksly-prod.svc.cluster.local || echo blocked; wget -qO- -T 5 https://ya.ru >/dev/null && echo internet'
```

## The machines' domain is on the hub's site

`app.harnessly.ru` and `run.harnessly.ru` share the registrable domain `harnessly.ru` (it is not on the public suffix
list), so for a browser they are **one site**: every `<id>.run.harnessly.ru` is a sibling of `app.harnessly.ru`.
`SameSite=Strict` does not separate siblings. That is why the hub, with `HUB_EDITION=cloud`, does not start with this
domain unless `HUB_ALLOW_SAME_SITE_RUNTIME: "1"` is in the values; the first release here sets it and accepts the risk
that is left, written down so that it is a decision and not an oversight:

- Closed by the hub: every cookie it sets is `__Host-` prefixed (`__Host-hl_session`, `__Host-hl_oauth`,
  `__Host-hl_run`), so a machine's script cannot plant a sign-in state or a machine session in a person's browser, and
  requests to a machine's page from another page are refused (`cross_site`) unless they are a person's navigation.
- Left: the browser treats a machine's page and the hub as same-site, so it attaches the person's cookies to requests
  that a machine's script makes to `app.harnessly.ru` and to the other machines. The hub's API refuses every write that
  is not `same-origin` (`Sec-Fetch-Site: same-site` counts as refused) and sends no CORS headers, so the script can
  neither change anything through the API nor read an answer; what is not covered is a GET with an effect, a browser
  without Fetch Metadata (only the `Origin` check is left), and a script that fills the browser's cookie jar for
  `harnessly.ru` with junk until the hub answers 400 to that person (cookie bombing; the person clears the cookies).
  Who can connect a machine here? Only people the administrator invited (`HUB_SIGNUP=invite`), and only members of a
  space see its machines. Treat every connected machine as a script that the people who open it run in their browser.
- The fix is a registrable domain of its own for machines (for example `harnessly-run.ru`, to be registered by the owner
  of `harnessly.ru`): register it, delegate it to Selectel, add the wildcard record `*.<domain>` and a wildcard certificate
  (`harnessly-hub-run-tls`), change `HUB_RUNTIME_DOMAIN`, and remove `HUB_ALLOW_SAME_SITE_RUNTIME`. Machines then get new
  addresses; a person opens them again from the hub.

## OpenBao secrets to create (names only)

Store `bao-prod`, engine `prod/` (so the full path is `prod/harnessly-hub/postgres`, three levels, keys in `lower_snake_case`; give each secret `custom_metadata` `owner`, `purpose`, `task` = TCK-3182, `rotate`, as the `secrets` skill asks). Create all of them before the first sync; the GitHub and Yandex keys may be empty
strings until the people below hand over the real values (the hub shows a way to sign in only when both halves are
set). The SMTP URL may not: the hub does not start without it (https, cloud edition).

| Path | Keys | Notes |
| --- | --- | --- |
| `harnessly-hub/postgres` | `username`, `password` | the database owner (the first start creates it); the password is letters and digits only, because it goes into the connection URL as is |
| `harnessly-hub/github` | `client_id`, `client_secret` | GitHub OAuth app, may start empty |
| `harnessly-hub/yandex` | `client_id`, `client_secret` | Yandex ID app, may start empty |
| `harnessly-hub/smtp` | `url` | `smtps://user:password@host:465` or `smtp://user:password@host:587`; required, sign-in codes and invitations are only mailed |

Already there and reused: `docker-registry/gitlab` (image pull), `backup/db` in `bao-platform` (restic repository of the
Postgres backup).

## DNS records at Selectel (zone `harnessly.ru`)

Do not touch the apex `harnessly.ru`. Target is the Moscow ingress balancer, `45.131.97.188` (`clusters/zones.json`).

| Name | Type | Value | TTL |
| --- | --- | --- | --- |
| `app.harnessly.ru` | A | `45.131.97.188` | 300 |
| `*.run.harnessly.ru` | A | `45.131.97.188` | 300 |

Nothing else is created by hand: the `_acme-challenge` records are written and removed by cert-manager through the
Selectel API. Two things must already be true, check them before the first sync:

1. The zone `harnessly.ru` is delegated to the Selectel name servers at the registrar (otherwise Let's Encrypt cannot see
   the challenge records).
2. The account behind OpenBao `platform/selectel/dns` (the `selectel-dns-credentials` secret of cert-manager) is the
   account that holds the zone `harnessly.ru`. If the zone is in another Selectel project, add that project's
   credentials to the issuer; otherwise the challenge ends in `zone not found`.

## Steps

1. **Merge requests**
   - harnessly (this repo): `.gitlab-ci.yml`, `service.yaml`, this page. Merge only when the pipeline is green.
   - k8s-infra: `environments/harnessly-hub/prod/values.yaml`, `manual/argocd-apps/prod/harnessly-hub.yaml`, one line in
     `manual/argocd-apps/prod/kustomization.yaml`. It must land before the first release: the release bridge
     (`scripts/ci/update-release-values.sh`) reads the tag from the values file and writes it into the application.
     The values start with `replicaCount: 0` and tag `0.0.0`.
2. **OpenBao**: create the four paths above.
3. **DNS**: create the two records above.
4. **First release**: merge to `main` in harnessly; semantic-release cuts the semver tag; the promotion job publishes
   `registry.ticksly.ru/harnessly/harnessly/hub:<semver>`; run the manual bridge `harnessly-hub-gitops-production`, which
   writes the tag into k8s-infra.
5. **Start**: in k8s-infra set `replicaCount: 1` in the values file (the bridge changes only the tag). Argo CD brings up
   Postgres, the hub and the ingress; cert-manager issues both certificates (a minute or two).
6. **Check** (read-only):
   ```sh
   kubectl -n harnessly get pods,ingress,certificate | grep harnessly-hub
   kubectl -n harnessly get externalsecret | grep harnessly-hub          # all SecretSynced
   kubectl -n harnessly logs deploy/harnessly-hub | head                 # config accepted, database migrated
   curl -fsS https://app.harnessly.ru/healthz
   curl -fsS https://app.harnessly.ru/readyz
   curl -fsS https://app.harnessly.ru/dl/manifest.json | head -c 300
   curl -sI https://anything.run.harnessly.ru/                              # the hub answers on the wildcard host
   ```
7. **First sign-in**: open `https://app.harnessly.ru` with `gebodiksch@gmail.com` (the administrator; no invitation is
   needed, and with the administrator named nobody else can create an account before it has signed in). The code comes by
   mail: **SMTP must be configured before the first sign-in**, because the hub does not start without `HUB_SMTP_URL`
   here (https, cloud edition). Never take a code or an invitation link from the log or from the shared Elasticsearch
   index (`ticksly-logs-app`, kept two weeks, readable by many): a code there is a sign-in as that person. Do not set
   `HUB_MAIL_LOG=allow` in production. Then connect a machine and open it at `https://<id>.run.harnessly.ru`.
8. **Announce** the release to C-level only after the above passes end to end.

## What people still have to provide

- **GitHub OAuth app** (GitHub, Settings, Developer settings, OAuth Apps): Homepage URL `https://app.harnessly.ru`,
  Authorization callback URL `https://app.harnessly.ru/api/auth/oauth/github/callback`. Client id and secret go to
  `harnessly-hub/github`.
- **Yandex ID app** ([oauth.yandex.ru](https://oauth.yandex.ru), platform «Веб-сервисы»): Callback URI
  `https://app.harnessly.ru/api/auth/oauth/yandex/callback`; permissions: login and email. ID and password go to
  `harnessly-hub/yandex` as `client_id` and `client_secret`.
- **Terms link** (optional): a page for `HUB_TERMS_URL`.

After a value changes in OpenBao the secret is refreshed within an hour and Reloader restarts the hub by itself (the four Secrets carry `ticksly.ru/reload` and the pod the `secret.reloader.stakater.com/reload` annotation); machines reconnect within seconds. Changing `username` or `password` of `harnessly-hub/postgres` does **not** change the database's own password (it is set on first start only): change it in Postgres first, or the hub stops connecting.

## Operating

- **Replicas.** A release may run more than one replica only as [replicas.md](../docs/hub/replicas.md) describes: `HUB_REPLICAS=on`
  with `HUB_REPLICA_ADDR` (the pod IP), `HUB_REPLICA_SECRET` from OpenBao, the replicas' port `8041` reachable from the
  hub's pods only and not from the ingress, readiness on `/readyz`, `RollingUpdate` with `maxUnavailable: 0`, a PDB,
  and no data volume (the key files from a Secret). Without all of it keep one replica with `Recreate`: a second pod
  on the same RWO volume does not start, and one without the flag splits the machines' links and the event streams.
  `ticksly-hub` (`hub.ticksly.ru`, `environments/ticksly-hub/prod/values.yaml`) runs two replicas this way since
  HRN-1250; `harnessly-hub` is still one.
- **Upgrade** = a new tag from the bridge. One replica: the pod is replaced (`Recreate`), short downtime. Two: the new
  pod comes up and is ready before an old one stops; the old one drains (not ready, machines asked to redial) and
  nobody sees a 5xx.
- **Rollback**: the bridge's rollback job. The database migrations are forward-only: before a release that changes the
  schema, take a manual backup (the nightly job is enough for a normal release).
- **Image version** shows as `dev` in the hub's build info: the shared candidate build passes no `VERSION` build argument.
- **Not monitored yet**: add `https://app.harnessly.ru/readyz` to `manual/monitoring/heartbeat.yml` of k8s-infra once DNS
  is live (adding it earlier pages the duty person for a name that does not exist).

## Sites (waiting for the content domain)

The cloud hub publishes sites only with its own content domain, so it ships with `HARNESSLY_SITES_DOMAIN` unset: the
«Сайты» section and the «Опубликовать» button stay hidden and nothing is routed. Do not use `harnessly.ru` or
`run.harnessly.ru` for it: the browser must keep site and hub on different registrable domains. When the domain is bought:

1. **DNS**: `*.<sites domain>` A `45.131.97.188` (and the apex, which answers the 404 page with the complaint link).
2. **Certificate**: a wildcard `*.<sites domain>` with the same DNS-01 issuer as `*.run.harnessly.ru` (the zone must be in
   the Selectel account of `platform/selectel/dns`).
3. **Bucket**: an S3 bucket for the sites' files (`sites.s3.*` in the chart; the keys go to OpenBao and the hub's Secret
   as `HARNESSLY_SITES_S3_ACCESS_KEY` / `HARNESSLY_SITES_S3_SECRET_KEY`). Without it the files go to the data volume.
4. **Values** in k8s-infra `environments/harnessly-hub/prod/values.yaml`: `sitesDomain: <sites domain>`,
   `sites.abuseUrl`, the bucket. The chart adds the wildcard host to the ingress.
5. **Check**: `hub check-config` prints `sites: subdomain …`; deploy a folder with `harnessly site deploy` and open it.

This page is the preparation; nothing in k8s-infra changes until the domain exists.
