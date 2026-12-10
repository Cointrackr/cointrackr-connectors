# Contributing

Thanks for taking the time to look at the CoinTrackr connectors. This repository publishes, byte for byte, the code of [cointrackr.com](https://cointrackr.com) that handles Binance API keys and wallet addresses. Because of that, a few rules are stricter than in most projects.

## Report a bug

Open a [GitHub issue](https://github.com/Cointrackr/cointrackr-connectors/issues). Please include:

- what you did, what you expected, and what happened;
- the file concerned (one of the files listed in `SHA256SUMS`), if you know it;
- for a hash mismatch, the output of `node scripts/verify-live.mjs`.

**Never paste an API key, an API secret, a seed phrase or a private key in an issue**, even a demo key.

## Report a security issue

Do **not** open a public issue. Follow [SECURITY.md](SECURITY.md): use **Security → Report a vulnerability** on this repository, or write to **info@cointrackr.com**.

## Propose a change

1. Fork the repository and create a branch from `main`.
2. Make your change and run the checks (Node.js 20.6 or later):

   ```sh
   npm ci
   npm test                # runs the real connector files (read-only keys, encryption, limits, no signature or transaction)
   npm run verify:files    # the files must match SHA256SUMS and SHA256SUMS.version-endpoint
   ```

3. Keep the hashes consistent: if you change a file listed in `SHA256SUMS` or `SHA256SUMS.version-endpoint`, update its line in that file (`sha256sum <path>`) in the same pull request.
4. Open a pull request against `main` and explain why the change is needed. The CI runs the same checks on Node.js 20 and 22; both must pass before a merge.

Commits on `main` must be signed (branch protection). Maintainers review every pull request before it is merged.

## Changes to connector files

The 18 files in `SHA256SUMS` must stay **byte-identical with what runs on cointrackr.com**. Every day, a [public check](.github/workflows/daily-check.yml) compares the hashes the site declares at `https://cointrackr.com/api/version` with `SHA256SUMS`.

So a change to a connector file is not merged on its own: we first ship it in a cointrackr.com release, then merge it here so the published files and the live site match again. Accepted changes may therefore wait until the next site release.

Documentation, tests and workflows can be merged at any time.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE) of this repository.
