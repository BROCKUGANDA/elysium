# Deployment

## Local (Anvil)

Prerequisites: Node ≥ 22, pnpm, PostgreSQL 17, Redis, Foundry (`anvil`, `forge`).

```bash
pnpm install
pnpm db:local:init
pnpm db:migrate
pnpm chain:local
pnpm seed:local
pnpm dev
```

Web `http://localhost:3000`, API `http://localhost:4000`, worker as a separate process.

## Arena host (Hetzner · elysium.aiazimara.com)

The arena runs on **Elysium testnet (chain 99801)** on the Hetzner host. The OVH VPS was unreachable at deployment time, so the user selected Hetzner. A local Anvil deployment remains available for development and E2E tests.

| Item | Value |
|---|---|
| Repository checkout | `/opt/elysium` |
| Compose file | `docker-compose.deploy.yml` |
| Web | `https://elysium.aiazimara.com` |
| API | `https://elysium-api.aiazimara.com` |
| DNS | Proxied CNAMEs to Cloudflare Tunnel `6ace2f55-9f96-458c-8655-e6d60462f51f.cfargotunnel.com` |
| Tunnel ingress | `elysium.aiazimara.com → http://elysium-web:3000`, `elysium-api.aiazimara.com → http://elysium-api:4000` |
| Shared Docker network | `portfolio_portfolio` |
| Chain | Elysium testnet 99801 via Alchemy RPC (`elysium-anvil` is kept only for local development) |
| Database / cache | PostgreSQL 16 and Redis 7 Compose services; the live database is `elysium_testnet` |
| Deployments | `deployments/99801.json` (testnet, committed) and `deployments/31337.json` (local devnet) |

### Services

`elysium-db`, `elysium-redis`, `elysium-anvil`, `elysium-migrate` (one-shot), `elysium-deploy` (one-shot), `elysium-api`, `elysium-worker`, `elysium-web`.

The app containers reuse the existing `node:22-bookworm-slim` image with the repository bind-mounted at `/app`; no per-app image is built. Contract artifacts and Foundry dependencies are copied into `/opt/elysium/packages/contracts/{out,lib}` before deployment.

### Operations

```bash
cd /opt/elysium
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs -f elysium-api
docker compose -f docker-compose.deploy.yml restart elysium-web
docker compose -f docker-compose.deploy.yml run --rm elysium-migrate
docker compose -f docker-compose.deploy.yml run --rm elysium-deploy
```

Day-2 restarts must use `restart` (or `docker start`), never `up -d <service>`: the long-running services depend on the one-shot `elysium-deploy` with `service_completed_successfully`, so `up` re-runs it, and a failing deploy job leaves the API and worker stopped.

Rebuild after a code update:

```bash
cd /opt/elysium && git pull
set -a && . ./.env && set +a
pnpm install --frozen-lockfile
pnpm build
docker compose -f docker-compose.deploy.yml run --rm elysium-migrate   # only when the schema changed
docker compose -f docker-compose.deploy.yml restart elysium-api elysium-worker elysium-web
```

Do not run `pnpm db:migrate` on the host shell: `DATABASE_URL` points at the Compose service name `elysium-db`, which only resolves inside the Compose network. The one-shot `elysium-migrate` service runs the migration in-network.

Contract addresses are read from the `elysium-deployments` named volume mounted at `/app/deployments`, not from the checkout. After changing `deployments/<chainId>.json`, copy it into a running container and restart the consumers:

```bash
docker compose -f docker-compose.deploy.yml exec -T elysium-api sh -c 'cat > /app/deployments/99801.json' < deployments/99801.json
docker compose -f docker-compose.deploy.yml restart elysium-api elysium-worker
```

### Environment

`.env` lives only on the server (mode `0600`) and is never committed. It contains the public URLs, internal database/Redis/RPC URLs, session and CSRF secrets, the local attestor key, and the Postgres password for Compose. `NEXT_PUBLIC_*` values are inlined at build time, so the web app must be rebuilt after changing the public API URL.

### RPC providers

`ELYSIUM_TESTNET_RPC_URL` and `ELYSIUM_MAINNET_RPC_URL` hold provider endpoints (for example Alchemy) without changing the active chain. Verify them with:

```bash
pnpm rpc:check
```

It prints the chain id and head block for each configured endpoint and fails on a chain-id mismatch (testnet 99801, mainnet 99901). The active `ELYSIUM_RPC_URL` remains authoritative for the running stack. Alchemy's free tier caps `eth_getLogs` at 10 blocks, so set `CHAIN_LOG_RANGE=10` for that provider; the worker walks the backlog in chunks and persists its cursor after each chunk.

### Elysium testnet

To deploy against real testnet:

1. Fund a deployer key with testnet HYPE from `https://elysium.kinetiq.xyz/testnet-faucet`.
2. Set `DEPLOYER_PRIVATE_KEY`, `CHAIN_ENV=testnet`, `ELYSIUM_RPC_URL=https://testnet-rpc.elysium.kinetiq.xyz`.
3. Run `pnpm deploy:testnet`; it verifies `eth_chainId = 99801` before sending and writes `deployments/99801.json` only after real receipts.
4. Restart API/worker and rebuild web.

Never point the mainnet configuration at production without `ALLOW_MAINNET=true` plus legal, custody, compliance and independent audit sign-off.
