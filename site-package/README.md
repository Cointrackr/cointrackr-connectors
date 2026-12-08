# Signed site package: published hashes

[Français](#français) · [English](#english)

| Environment | Commit | Package sha256 | Signed by | Sigstore log (Rekor) |
|---|---|---|---|---|
| staging | `70f2b8ca2c95` | `3e6000ed545b689595f23034add40077592a6587a53bc653ece8a2d0bf35abaf` | `deploy.yml` on branch `feat/signed-package` | [entry 4298175955](https://search.sigstore.dev/?logIndex=4298175955) (08/12/2026 11:04:59 UTC) |

Files for each package, in `site-package/<environment>-<commit>/`:

- `package.tgz.sha256`: the SHA-256 of the package.
- `package.sigstore.json`: the Sigstore signature bundle (certificate + entry in the public log).
- `PACKAGE-MANIFEST.json`: what the package says about itself (commit, target, Next.js build id, Node version, platform, link to the build run).

---

## Français

### De quoi s'agit-il

Le site CoinTrackr est construit **une seule fois** par GitHub Actions, emballé (« paquet » `package.tgz`), puis **signé avec Sigstore** (cosign, sans clé privée stockée : le certificat est délivré pour ce workflow précis). Le serveur vérifie l'empreinte et la signature avant d'installer le paquet tel quel, sans le reconstruire.

Ce dossier publie, pour chaque paquet installé, son empreinte SHA-256 et sa signature. Aujourd'hui : le paquet de **staging** (environnement de test) du commit `70f2b8ca2c95`. Le paquet de production sera ajouté ici quand la production passera à ce mode.

### Vérifier la signature (sans le paquet)

Le code du site est privé, donc le paquet lui-même n'est pas téléchargeable. Vous pouvez quand même vérifier, avec [cosign](https://github.com/sigstore/cosign) (testé avec la v3.1.6), que **cette empreinte** a bien été signée par le workflow `deploy.yml` du dépôt `Cointrackr/cointrackr-site`, pour ce commit :

```sh
cd site-package/staging-70f2b8ca2c95
cosign verify-blob --bundle package.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/Cointrackr/cointrackr-site/\.github/workflows/deploy\.yml@refs/heads/' \
  --certificate-github-workflow-sha 70f2b8ca2c9535df37235710b1de09a2d0152c87 \
  sha256:3e6000ed545b689595f23034add40077592a6587a53bc653ece8a2d0bf35abaf
```

Résultat attendu : `Verified OK`. Si vous avez le paquet, remplacez la dernière ligne par le chemin de `package.tgz`.

L'entrée du registre public est aussi consultable sans outil : [search.sigstore.dev, entrée 4298175955](https://search.sigstore.dev/?logIndex=4298175955). Elle contient la même empreinte et le certificat qui nomme le dépôt, le workflow, la branche et le commit.

### Ce que cela prouve, et ce que cela ne prouve pas

- Cela prouve quel workflow, quelle branche et quel commit ont produit ce paquet, et qu'il n'a pas été modifié ensuite.
- Cela ne prouve pas que le code de ce commit est bon, et la construction n'est pas reproductible à l'identique.
- Pour la production, le serveur n'acceptera qu'un paquet signé depuis la branche `main`.
- Les 18 fichiers des connecteurs restent vérifiés chaque jour par [`daily-check.yml`](../.github/workflows/daily-check.yml), indépendamment de ce dossier.

---

## English

### What this is

The CoinTrackr site is built **once** by GitHub Actions, packed (`package.tgz`), then **signed with Sigstore** (cosign, no stored private key: the certificate is issued to that exact workflow). The server checks the hash and the signature before installing the package as it is, without rebuilding it.

This folder publishes, for each installed package, its SHA-256 and its signature. Today: the **staging** (test environment) package of commit `70f2b8ca2c95`. The production package will be added here when production moves to this mode.

### Verify the signature (without the package)

The site's code is private, so the package itself cannot be downloaded. You can still check, with [cosign](https://github.com/sigstore/cosign) (tested with v3.1.6), that **this hash** was signed by the `deploy.yml` workflow of `Cointrackr/cointrackr-site`, for this commit:

```sh
cd site-package/staging-70f2b8ca2c95
cosign verify-blob --bundle package.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/Cointrackr/cointrackr-site/\.github/workflows/deploy\.yml@refs/heads/' \
  --certificate-github-workflow-sha 70f2b8ca2c9535df37235710b1de09a2d0152c87 \
  sha256:3e6000ed545b689595f23034add40077592a6587a53bc653ece8a2d0bf35abaf
```

Expected: `Verified OK`. If you have the package, replace the last line with the path of `package.tgz`.

The public log entry can also be read without any tool: [search.sigstore.dev, entry 4298175955](https://search.sigstore.dev/?logIndex=4298175955). It holds the same hash and the certificate naming the repository, the workflow, the branch and the commit.

### What this proves, and what it does not

- It proves which workflow, branch and commit produced this package, and that it was not changed afterwards.
- It does not prove that the code of that commit is good, and the build is not reproducible bit for bit.
- For production, the server will only accept a package signed from the `main` branch.
- The 18 connector files are still checked every day by [`daily-check.yml`](../.github/workflows/daily-check.yml), separately from this folder.
