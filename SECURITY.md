# Security

## What this code can do

- Binance: read the permissions of a key (`GET /sapi/v1/account/apiRestrictions`, deny by default), then read spot balances (`GET /api/v3/account`) of a key that passed the check.
- Binance demo (Spot Testnet): read the balances of a demo key on the demo host, only when the real host does not know the key.
- EVM wallets: read the native balance and USDT/USDC balances (`eth_getBalance`, ERC-20/BEP-20 `balanceOf`) of a public address on Ethereum, BNB Smart Chain, Polygon, Arbitrum One, Optimism and Base, using public RPC endpoints, all networks at once like MetaMask's “All networks” view (the total does not depend on the selected network), and save that public address on the account.
- MetaMask connection: request account access, revoke permissions, switch or add a network. Nothing else.

## What this code cannot do

- Withdraw, transfer, or place orders on Binance.
- Send a transaction from a wallet, or ask for a seed phrase or private key.
- Sign a message (`personal_sign`, `eth_sign`, typed data).

`npm test` checks these statements on the real files.

## Known limits

- This repository covers only the files listed in `SHA256SUMS`. The rest of cointrackr.com is private. See the README for what else sits on the path of a key.
- `/api/version` is served by the site itself. It is a verifiable declaration, not proof from a third party.
- A Binance key sent to a server is trusted to that server. The vault encrypts it at rest (AES-256-GCM, secret from the environment, no default); it does not protect against a server that is already compromised.
- The in-memory rate limiter and the file-based attempt limiter are for a single process.
- `src/lib/security/clientIp.js` is only correct behind one trusted reverse proxy that sets `X-Real-IP`.

## How to create a safe Binance key

1. Binance (desktop) → Account → API Management.
2. Create a system-generated API key.
3. Enable **reading only**. Leave trading, futures, margin, withdrawals and transfers off.
4. Optional: restrict the key to the IP address of the server that will call Binance.
5. You can delete the key in Binance at any time.

## Reporting a vulnerability

Please report privately, and do not open a public issue that contains credentials.

- Use GitHub's private reporting: **Security → Report a vulnerability** on this repository.
- Or write to **info@cointrackr.com**.

We aim to answer within 7 days. If you find a path that can move funds, or a secret in this repository, tell us first and give us time to fix it before any public disclosure.
