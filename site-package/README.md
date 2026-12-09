# Signed site package: published hashes

[Français](#français) · [English](#english)

| Environment | Commit | Package sha256 | Signed by | Sigstore log (Rekor) |
|---|---|---|---|---|
| **production (current)** | `0beb3ac6746e` | `85fba149b7be91bd8c568ba9062f68979b45c88ffc8e15895ad647093fa9b7ba` | `deploy.yml` on branch `main` | [entry 4308744996](https://search.sigstore.dev/?logIndex=4308744996) (09/12/2026 11:44:13 UTC) |
| production (previous, history) | `943fbde4e4c3` | `bed3a0b0132762b038cbff43ff03a99ff514c3048eb659ce11e00b4db19e09df` | `deploy.yml` on branch `main` | [entry 4306091555](https://search.sigstore.dev/?logIndex=4306091555) (09/12/2026 08:42:19 UTC) |
| production (previous, history) | `d3564c55d3c8` | `6f6dabdc75a36d99bb100b5961dc4676b3588124eb84a7334ca6b867be97a37b` | `deploy.yml` on branch `main` | [entry 4301001026](https://search.sigstore.dev/?logIndex=4301001026) (08/12/2026 20:13:40 UTC) |
| production (previous, history) | `f266019ec81b` | `93a0f6c87ccd27fe97bca7393a6b2e48a74a0d6652461695d6797561d9be70fe` | `deploy.yml` on branch `main` | [entry 4299578370](https://search.sigstore.dev/?logIndex=4299578370) (08/12/2026 15:16:49 UTC) |
| staging (history) | `70f2b8ca2c95` | `3e6000ed545b689595f23034add40077592a6587a53bc653ece8a2d0bf35abaf` | `deploy.yml` on branch `feat/signed-package` | [entry 4298175955](https://search.sigstore.dev/?logIndex=4298175955) (08/12/2026 11:04:59 UTC) |

FR : la ligne « production (current) » est le paquet que fait tourner cointrackr.com aujourd'hui (build Next.js `wFhulUVwlietcb7U8Y8YP`, exécution de build [48294030666](https://github.com/Cointrackr/cointrackr-site/actions/runs/48294030666)). Les lignes plus anciennes restent comme historique : ce furent des paquets en service, ils ne le sont plus.

EN: the "production (current)" line is the package cointrackr.com runs now (Next.js build id `wFhulUVwlietcb7U8Y8YP`, build run [48294030666](https://github.com/Cointrackr/cointrackr-site/actions/runs/48294030666)). The older lines stay as history: they were the package in service at one time, and are no longer.

Files for each package, in `site-package/<environment>-<commit>/`:

- `package.tgz.sha256`: the SHA-256 of the package.
- `package.sigstore.json`: the Sigstore signature bundle (certificate + entry in the public log).
- `PACKAGE-MANIFEST.json`: what the package says about itself (commit, target, Next.js build id, Node version, platform, link to the build run).

---

## Français

### De quoi s'agit-il

Le site CoinTrackr est construit **une seule fois** par GitHub Actions, emballé (« paquet » `package.tgz`), puis **signé avec Sigstore** (cosign, sans clé privée stockée : le certificat est délivré pour ce workflow précis). Le serveur vérifie l'empreinte et la signature avant d'installer le paquet tel quel, sans le reconstruire.

Ce dossier publie, pour chaque paquet installé, son empreinte SHA-256 et sa signature. Aujourd'hui, la **production** (cointrackr.com) fait tourner le paquet du commit `0beb3ac6746e` (installé le 09/12/2026). Les paquets de production précédents (`943fbde4e4c3`, `d3564c55d3c8`, `f266019ec81b`) et le paquet de **staging** (environnement de test) du commit `70f2b8ca2c95` restent publiés comme historique.

### Vérifier la signature (sans le paquet)

Le code du site est privé, donc le paquet lui-même n'est pas téléchargeable. Vous pouvez quand même vérifier, avec [cosign](https://github.com/sigstore/cosign) (testé avec la v3.1.6), que **cette empreinte** a bien été signée par le workflow `deploy.yml` du dépôt `Cointrackr/cointrackr-site`, pour ce commit :

```sh
cd site-package/prod-0beb3ac6746e
cosign verify-blob --bundle package.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/Cointrackr/cointrackr-site/\.github/workflows/deploy\.yml@refs/heads/main$' \
  --certificate-github-workflow-sha 0beb3ac6746ee115a1a1b5e2891e6f2de1e54a80 \
  sha256:85fba149b7be91bd8c568ba9062f68979b45c88ffc8e15895ad647093fa9b7ba
```

Résultat attendu : `Verified OK`. Pour les paquets de production précédents, ou celui de staging, utilisez le dossier correspondant avec son empreinte et son commit (voir le tableau). Exemple pour `f266019ec81b` :

```sh
cd site-package/prod-f266019ec81b
cosign verify-blob --bundle package.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/Cointrackr/cointrackr-site/\.github/workflows/deploy\.yml@refs/heads/main$' \
  --certificate-github-workflow-sha f266019ec81b061b06e03f0005b1587ed1c25610 \
  sha256:93a0f6c87ccd27fe97bca7393a6b2e48a74a0d6652461695d6797561d9be70fe
```

Si vous avez le paquet, remplacez la dernière ligne par le chemin de `package.tgz`.

L'entrée du registre public est aussi consultable sans outil : [search.sigstore.dev, entrée 4308744996](https://search.sigstore.dev/?logIndex=4308744996) (production actuelle). Elle contient la même empreinte et le certificat qui nomme le dépôt, le workflow, la branche et le commit.

### Ce que cela prouve, et ce que cela ne prouve pas

- Cela prouve quel workflow, quelle branche et quel commit ont produit ce paquet, et qu'il n'a pas été modifié ensuite.
- Cela ne prouve pas que le code de ce commit est bon, et la construction n'est pas reproductible à l'identique.
- Pour la production, le serveur n'accepte qu'un paquet signé depuis la branche `main` (c'est le cas du paquet actuel).
- Les 18 fichiers des connecteurs restent vérifiés chaque jour par [`daily-check.yml`](../.github/workflows/daily-check.yml), indépendamment de ce dossier.

---

## English

### What this is

The CoinTrackr site is built **once** by GitHub Actions, packed (`package.tgz`), then **signed with Sigstore** (cosign, no stored private key: the certificate is issued to that exact workflow). The server checks the hash and the signature before installing the package as it is, without rebuilding it.

This folder publishes, for each installed package, its SHA-256 and its signature. Today, **production** (cointrackr.com) runs the package of commit `0beb3ac6746e` (installed on 09/12/2026). The previous production packages (`943fbde4e4c3`, `d3564c55d3c8`, `f266019ec81b`) and the **staging** (test environment) package of commit `70f2b8ca2c95` stay published as history.

### Verify the signature (without the package)

The site's code is private, so the package itself cannot be downloaded. You can still check, with [cosign](https://github.com/sigstore/cosign) (tested with v3.1.6), that **this hash** was signed by the `deploy.yml` workflow of `Cointrackr/cointrackr-site`, for this commit:

```sh
cd site-package/prod-0beb3ac6746e
cosign verify-blob --bundle package.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/Cointrackr/cointrackr-site/\.github/workflows/deploy\.yml@refs/heads/main$' \
  --certificate-github-workflow-sha 0beb3ac6746ee115a1a1b5e2891e6f2de1e54a80 \
  sha256:85fba149b7be91bd8c568ba9062f68979b45c88ffc8e15895ad647093fa9b7ba
```

Expected: `Verified OK`. For the previous production packages, or the staging one, use its own folder, hash and commit (see the table). Example for `f266019ec81b`:

```sh
cd site-package/prod-f266019ec81b
cosign verify-blob --bundle package.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/Cointrackr/cointrackr-site/\.github/workflows/deploy\.yml@refs/heads/main$' \
  --certificate-github-workflow-sha f266019ec81b061b06e03f0005b1587ed1c25610 \
  sha256:93a0f6c87ccd27fe97bca7393a6b2e48a74a0d6652461695d6797561d9be70fe
```

If you have the package, replace the last line with the path of `package.tgz`.

The public log entry can also be read without any tool: [search.sigstore.dev, entry 4308744996](https://search.sigstore.dev/?logIndex=4308744996) (current production). It holds the same hash and the certificate naming the repository, the workflow, the branch and the commit.

### What this proves, and what it does not

- It proves which workflow, branch and commit produced this package, and that it was not changed afterwards.
- It does not prove that the code of that commit is good, and the build is not reproducible bit for bit.
- For production, the server only accepts a package signed from the `main` branch (the current package was).
- The 18 connector files are still checked every day by [`daily-check.yml`](../.github/workflows/daily-check.yml), separately from this folder.
