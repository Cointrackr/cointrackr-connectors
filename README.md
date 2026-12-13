# CoinTrackr connectors

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Cointrackr/cointrackr-connectors/badge)](https://scorecard.dev/viewer/?uri=github.com/Cointrackr/cointrackr-connectors)
[![CI](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/ci.yml/badge.svg)](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/ci.yml)
[![Daily check](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/daily-check.yml/badge.svg)](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/daily-check.yml)
[![Last check](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FCointrackr%2Fcointrackr-connectors%2Fstatus%2Flast-check.json)](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/daily-check.yml)

This repository contains **all the code of [cointrackr.com](https://cointrackr.com) that touches your Binance API keys and your wallet addresses**, published byte for byte as it runs on our server.

Ce dépôt contient **tout le code de [cointrackr.com](https://cointrackr.com) qui touche à vos clés API Binance et à vos adresses de portefeuille**, publié à l'octet près, tel qu'il tourne sur notre serveur.

[Français](#français) · [English](#english)

*Binance and MetaMask are trademarks of their owners. This is not an official Binance or MetaMask project.*

---

## Français

### Pourquoi ce dépôt existe

Quand vous donnez une clé API à un site, vous devez pouvoir vérifier ce qu'il en fait. Ici, vous pouvez lire le code qui la reçoit, la contrôle, la range et l'utilise, puis vérifier que **ce même code est celui qui tourne sur cointrackr.com**.

### Ce que ce code fait, et ne fait pas

- **Lecture seule côté Binance.** Deux appels signés seulement : `GET /sapi/v1/account/apiRestrictions` (lire les droits de la clé) et `GET /api/v3/account` (lire les soldes). Aucun ordre, aucun transfert, aucun retrait (`src/app/api/binance-connect/route.js`, `src/lib/binanceKeyPolicy.js`).
- **Une clé qui peut agir est refusée avant tout stockage**, selon la règle « refus par défaut » : retrait, transfert, trading spot/marge, futures, options, portfolio margin, FIX trade, et tout autre droit `enable*` ou `permits*` à `true` (même inconnu aujourd'hui). Droits illisibles ou incomplets : refusé aussi. Seuls `enableReading`, `enableFixReadOnly` et `ipRestrict` peuvent être à `true`.
- **Clés de démonstration (Binance Spot Testnet).** Elles n'existent que sur l'hôte de démo ; il n'est essayé que si l'hôte réel répond « clé inconnue ». Une clé qui peut trader ou retirer existe sur l'hôte réel : elle est refusée et n'atteint jamais l'hôte de démo. Une clé de démo ne contient pas d'argent réel.
- **Clé chiffrée sur le compte, jamais renvoyée au navigateur.** `src/lib/binanceVault.js` : AES-256-GCM, clé dérivée avec HKDF-SHA256, identifiant du compte lié au chiffrement (une valeur copiée sur un autre compte ne s'ouvre pas). Le secret de chiffrement est **obligatoire**, 32 caractères minimum, sans valeur par défaut : sans lui, le serveur répond 503. La base de données ne contient que la valeur chiffrée.
- **Garde-fous.** Session obligatoire, JSON obligatoire, requêtes d'un autre site refusées (`src/lib/security/sameOrigin.js`), 10 essais maximum par 24 h par clé et par compte, comptés *avant* d'appeler Binance (`src/lib/binanceConnectLimit.js`). Les erreurs ne renvoient jamais le texte brut de Binance.
- **MetaMask : adresse publique seulement.** Le site demande l'adresse (`eth_requestAccounts`), lit les soldes sur des RPC publics, sur 6 réseaux EVM (Ethereum, BNB Smart Chain, Polygon, Arbitrum One, Optimism, Base) : la crypto native (ETH, BNB, MATIC) plus USDT et USDC (USDC seulement sur Base), avec `eth_getBalance` et `eth_call` / `balanceOf` (liste dans `src/lib/metamaskScan.js`) et peut enregistrer l'adresse publique sur le compte. Aucune seed, aucune clé privée, **aucune signature, aucune transaction**. Les seules méthodes de portefeuille appelées dans ces fichiers sont : `eth_accounts`, `eth_chainId`, `eth_getBalance`, `eth_requestAccounts`, `wallet_revokePermissions`, `wallet_switchEthereumChain`, `wallet_addEthereumChain` (un test du dépôt le vérifie). Les soldes sont lus sur tous ces réseaux en même temps, comme la vue « All networks » de MetaMask : le total ne dépend pas du réseau sélectionné dans MetaMask, et la fenêtre MetaMask de CoinTrackr montre le détail réseau par réseau. Un changement de réseau dans MetaMask ne change que le solde et le lien d'explorateur de cette fenêtre. Les lectures sont limitées côté serveur (`src/app/api/wallet/balances/route.js`) : résultat gardé 60 s en cache et consulté *avant* le compteur, 60 lectures par minute et par compte (dont 20 lectures forcées au plus), 120 par minute et par IP.

### Ce qui est public, ce qui reste privé, et pourquoi

**Public ici :** les 18 fichiers listés dans [`SHA256SUMS`](SHA256SUMS) (routes Binance et portefeuille, coffre, cookie, limiteur, politique de clé, formulaires Binance et MetaMask, le fichier qui envoie la clé du navigateur au serveur, garde-fous), plus les 2 fichiers qui produisent la page `/api/version` ([`SHA256SUMS.version-endpoint`](SHA256SUMS.version-endpoint)).

**Privé :** le reste du site (design, articles, SEO, comptes, prix). Nous disons franchement ce qui, dans ce reste, se trouve près du chemin d'une clé, pour que vous sachiez quoi vérifier d'autre. **Aucun fichier privé ne reçoit la clé** ; pour le contrôler, cherchez dans le code du site les envois vers `/api/binance-connect` : le seul qui envoie une clé est `src/lib/binanceConnectClient.js` (public) :

| Fichier privé | Rôle | Voit la clé ? |
|---|---|---|
| `src/components/Block1.jsx`, `Block3.jsx` (page d'accueil) | Affichent l'état « connecté » et les soldes renvoyés par la route publique. Le formulaire public envoie la clé lui-même, par le fichier public `src/lib/binanceConnectClient.js` : ces deux fichiers ne reçoivent jamais la clé, seulement la réponse du serveur. | **Non.** |
| `src/components/BinanceConnectModal.jsx` | Ancien formulaire, inutilisé : il n'est importé nulle part et ne fait pas partie du site compilé. | Non (jamais chargé). |
| `src/lib/coingecko-upstream.js` (importé par la route) | Cherche des prix à partir d'identifiants de pièces (reste privé : il ne reçoit que des identifiants de pièces, jamais de clé). | Non. |
| Authentification, `prisma`, base de données | Session ; table `BinanceCredential`. | Non : la base ne contient que la valeur chiffrée. Les outils d'administration ne lisent que des dates. |
| `src/middleware.js` | En-têtes de sécurité, dont la politique CSP. | Non. |
| `LocalStorageSync`, route `user/localstorage` | Synchronisation du navigateur. | Non : ils retirent les anciennes clés (fonction publique `stripBinanceSecrets`). |

Deux limites s'ajoutent, valables pour n'importe quel site :

- **Les scripts de la page.** La page qui affiche le formulaire charge aussi des scripts tiers (mesure d'audience, captcha, connexion Google, éventuellement un chat). Ils tournent dans la même page que le formulaire. Leur liste exacte est dans la politique CSP du site (`src/middleware.js`, privé), visible dans l'en-tête `Content-Security-Policy` de chaque page.
- **Le serveur.** Quiconque contrôle le serveur et son secret de chiffrement peut déchiffrer les clés. Le chiffrement protège la base de données seule, pas un serveur déjà compromis.

Notre conseil, quel que soit le site : créez une clé **lecture seule**, limitée à une adresse IP si possible, et révoquez-la dès que vous n'en avez plus besoin.

### Vérifier que cointrackr.com utilise ce code

Le site publie, à l'adresse `https://cointrackr.com/api/version`, l'empreinte SHA-256 de chacun des 18 fichiers **tels qu'ils sont sur le disque du serveur**, la date de mise en ligne et un numéro de version interne. Comparez-les à ce dépôt :

```sh
git clone https://github.com/Cointrackr/cointrackr-connectors && cd cointrackr-connectors
git checkout v1.0.0                     # la version à vérifier (voir « Releases »)
node scripts/verify-live.mjs            # compare /api/version de cointrackr.com à SHA256SUMS
```

Le script affiche `OK` ou `DIFFERENT` pour chaque fichier. À la main, sans script : `curl -s https://cointrackr.com/api/version` et comparez avec les lignes de `SHA256SUMS`.

Chaque version publiée est ensuite protégée par trois preuves :

1. **Étiquette signée.** Le workflow refuse toute publication dont l'étiquette (`vX.Y.Z`) n'est pas signée et reconnue comme telle par GitHub (`git tag -v vX.Y.Z`).
2. **Contrôle automatique.** Le workflow recalcule les empreintes et lance les tests avant de publier.
3. **Attestation de provenance (Sigstore).** GitHub signe les empreintes dans un registre public. Pour vérifier que `SHA256SUMS` a bien été produit par ce dépôt, à partir de cette étiquette :

   ```sh
   git show v1.0.0:SHA256SUMS > SHA256SUMS
   gh attestation verify SHA256SUMS --repo Cointrackr/cointrackr-connectors
   ```

**Ce que cette vérification prouve, et ce qu'elle ne prouve pas.** Elle prouve que les fichiers sources de ces 18 fichiers, sur le serveur, sont ceux publiés ici. Mais `/api/version` est servi par le site lui-même : c'est une déclaration vérifiable, pas une preuve venant d'un tiers. Le serveur exécute une version *compilée* de ces fichiers, et la compilation n'est pas reproductible par le public (le reste du site est privé). Les bibliothèques utilisées (Next.js, Prisma…) ne sont pas couvertes. Ce dépôt réduit donc la confiance à accorder, il ne la supprime pas.

### Contrôle automatique quotidien

Connecteurs open source et vérifiés automatiquement : chaque jour vers 06h17 UTC, un [workflow GitHub](.github/workflows/daily-check.yml) lance `scripts/verify-live.mjs` et compare ce que `https://cointrackr.com/api/version` déclare avec `SHA256SUMS`. Le badge « Last check » ci-dessus affiche la date du dernier contrôle ; l'historique est dans l'[onglet Actions](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/daily-check.yml).

- Si une empreinte diffère, si un fichier manque ou s'ajoute, ou si le site ne répond pas, le contrôle échoue : le journal affiche, fichier par fichier, l'empreinte attendue (publiée ici) et l'empreinte réelle (déclarée par le site), GitHub envoie un e-mail d'échec et un ticket est ouvert automatiquement (un seul à la fois, refermé tout seul au retour du vert).
- Une différence est normale peu de temps après une mise en ligne, tant que les fichiers publiés ici ne sont pas à jour.
- GitHub arrête les workflows planifiés après 60 jours sans activité sur le dépôt. Chaque contrôle écrit donc un petit commit sur la branche `status` et réactive son propre workflow par l'API : le contrôle continue sans intervention.

**Ce que le contrôle quotidien prouve, et ce qu'il ne prouve pas.**

- Il vérifie : les 18 fichiers de `SHA256SUMS`, c'est-à-dire que les empreintes que le site déclare pour ses fichiers sources sont exactement celles publiées ici.
- Il ne vérifie pas le code compilé : le serveur exécute une version compilée, et le navigateur reçoit du JavaScript minifié. Personne, à l'extérieur, ne peut le comparer à ce dépôt, donc il n'est pas comparé.
- Les empreintes viennent du site lui-même : un serveur compromis pourrait mentir. Le contrôle détecte une dérive (mise en ligne oubliée, fichier modifié), pas un serveur malveillant.
- Il ne couvre pas le reste du site (privé), les bibliothèques, les scripts tiers de la page, ni la configuration du serveur.
- Les 2 fichiers de `SHA256SUMS.version-endpoint` (ceux qui produisent `/api/version`) ne sont pas déclarés par le site : ils sont seulement comparés dans les tests de ce dépôt.
- Le contrôle a lieu une fois par jour : entre deux contrôles, rien n'est surveillé.

### Contenu du dépôt

- `src/` : les fichiers du site, **aux mêmes chemins que dans le site**. Certains importent des modules internes du site (`@/lib/prisma`, session…) : ils sont publiés pour être lus, pas pour tourner seuls.
- `SHA256SUMS`, `SHA256SUMS.version-endpoint` : les empreintes.
- `scripts/verify-live.mjs` : compare un site en ligne à ces empreintes (lancé chaque jour par `daily-check.yml`).
- [`site-package/`](site-package/) : empreinte SHA-256 et signature Sigstore du paquet du site installé (production et staging), et comment les vérifier avec cosign.
- `test/` : `npm ci && npm test` exécute les vrais fichiers (clé en lecture seule, chiffrement, limites, aucune signature ni transaction possible, hôtes Binance autorisés).
- `.github/workflows/` : tests, contrôle quotidien, publication signée avec attestation, OpenSSF Scorecard.
- Quelques commentaires du code sont en persan : ils viennent du développeur d'origine et sont sans effet.

Signaler un problème : voir [SECURITY.md](SECURITY.md). Licence : [MIT](LICENSE).

---

## English

### Why this repository exists

When you give a website an API key, you should be able to check what it does with it. Here you can read the code that receives, checks, stores and uses the key, then verify that **this same code is what runs on cointrackr.com**.

### What this code does, and does not do

- **Read-only on Binance.** Only two signed calls: `GET /sapi/v1/account/apiRestrictions` (read the key's permissions) and `GET /api/v3/account` (read balances). No orders, no transfers, no withdrawals (`src/app/api/binance-connect/route.js`, `src/lib/binanceKeyPolicy.js`).
- **A key that can act is refused before anything is stored**, with a *deny by default* rule: withdrawals, transfers, spot/margin trading, futures, options, portfolio margin, FIX trade, and any other `enable*` or `permits*` flag set to `true` (even one unknown today). Unreadable or incomplete permissions are refused too. Only `enableReading`, `enableFixReadOnly` and `ipRestrict` may be `true`.
- **Demo keys (Binance Spot Testnet).** They only exist on the demo host, which is tried only when the real host says “unknown key”. A key that can trade or withdraw exists on the real host: it is refused and never reaches the demo host. A demo key holds no real money.
- **Key encrypted on the account, never sent back to the browser.** `src/lib/binanceVault.js`: AES-256-GCM, key derived with HKDF-SHA256, account id bound to the ciphertext (a value copied onto another account cannot be opened). The encryption secret is **required**, at least 32 characters, with no default: without it the server answers 503. The database only holds the encrypted value.
- **Guards.** A session is required, JSON is required, cross-site requests are refused (`src/lib/security/sameOrigin.js`), at most 10 attempts per 24 h per key and per account, counted *before* Binance is called (`src/lib/binanceConnectLimit.js`). Errors never return Binance's raw text.
- **MetaMask: public address only.** The site asks for the address (`eth_requestAccounts`), reads balances on public RPCs on 6 EVM networks (Ethereum, BNB Smart Chain, Polygon, Arbitrum One, Optimism, Base): the native coin (ETH, BNB, MATIC) plus USDT and USDC (USDC only on Base), with `eth_getBalance` and `eth_call` / `balanceOf` (list in `src/lib/metamaskScan.js`) and can save the public address on the account. No seed, no private key, **no signature, no transaction**. The only wallet methods called in these files are: `eth_accounts`, `eth_chainId`, `eth_getBalance`, `eth_requestAccounts`, `wallet_revokePermissions`, `wallet_switchEthereumChain`, `wallet_addEthereumChain` (a test in this repository checks it). Balances are read on all these networks at the same time, like MetaMask's “All networks” view: the total does not depend on the network selected in MetaMask, and CoinTrackr's MetaMask window shows the detail network by network. Switching network in MetaMask only changes the balance and the explorer link shown in that window. Reads are limited on the server (`src/app/api/wallet/balances/route.js`): the result is cached for 60 s and the cache is checked *before* the counter, 60 reads per minute per account (at most 20 of them forced refreshes), 120 per minute per IP.

### What is public, what stays private, and why

**Public here:** the 18 files listed in [`SHA256SUMS`](SHA256SUMS) (Binance and wallet routes, vault, cookie, limiter, key policy, the Binance and MetaMask forms, the file that sends the key from the browser to the server, guards), plus the 2 files that produce the `/api/version` page ([`SHA256SUMS.version-endpoint`](SHA256SUMS.version-endpoint)).

**Private:** the rest of the site (design, articles, SEO, accounts, prices). We say plainly which of those files sit near the path of a key, so you know what else to weigh. **No private file receives the key**; to check, look in the site's code for requests to `/api/binance-connect`: the only one that sends a key is `src/lib/binanceConnectClient.js` (public):

| Private file | Role | Sees the key? |
|---|---|---|
| `src/components/Block1.jsx`, `Block3.jsx` (home page) | Show the “connected” state and the balances returned by the public route. The public form sends the key itself, through the public file `src/lib/binanceConnectClient.js`: these two files never receive the key, only the server's answer. | **No.** |
| `src/components/BinanceConnectModal.jsx` | Old form, unused: it is imported nowhere and is not part of the compiled site. | No (never loaded). |
| `src/lib/coingecko-upstream.js` (imported by the route) | Looks up prices from coin identifiers (stays private: it only receives coin identifiers, never a key). | No. |
| Authentication, `prisma`, database | Session; `BinanceCredential` table. | No: the database only holds the encrypted value. Admin tools only read dates. |
| `src/middleware.js` | Security headers, including the CSP. | No. |
| `LocalStorageSync`, `user/localstorage` route | Browser sync. | No: they strip old keys (public function `stripBinanceSecrets`). |

Two more limits apply to any website:

- **Scripts on the page.** The page that shows the form also loads third-party scripts (analytics, captcha, Google sign-in, possibly a chat widget). They run in the same page as the form. The exact list is in the site's CSP (`src/middleware.js`, private), visible in each page's `Content-Security-Policy` header.
- **The server.** Whoever controls the server and its encryption secret can decrypt the keys. Encryption protects the database alone, not an already compromised server.

Our advice for any site: create a **read-only** key, restricted to an IP address if possible, and revoke it when you no longer need it.

### Check that cointrackr.com runs this code

The site publishes, at `https://cointrackr.com/api/version`, the SHA-256 of each of the 18 files **as they are on the server's disk**, the deploy date, and an internal version id. Compare them with this repository:

```sh
git clone https://github.com/Cointrackr/cointrackr-connectors && cd cointrackr-connectors
git checkout v1.0.0                     # the version to check (see “Releases”)
node scripts/verify-live.mjs            # compares cointrackr.com's /api/version with SHA256SUMS
```

The script prints `OK` or `DIFFERENT` for each file. By hand: `curl -s https://cointrackr.com/api/version` and compare with the lines of `SHA256SUMS`.

Each published release is backed by three more proofs:

1. **Signed tag.** The workflow refuses any release whose tag (`vX.Y.Z`) is not signed and marked verified by GitHub (`git tag -v vX.Y.Z`).
2. **Automatic check.** The workflow recomputes the hashes and runs the tests before publishing.
3. **Provenance attestation (Sigstore).** GitHub signs the hashes in a public ledger. To verify that `SHA256SUMS` was produced by this repository from that tag:

   ```sh
   git show v1.0.0:SHA256SUMS > SHA256SUMS
   gh attestation verify SHA256SUMS --repo Cointrackr/cointrackr-connectors
   ```

**What this proves, and what it does not.** It proves that the source files of these 18 files, on the server, are the ones published here. But `/api/version` is served by the site itself: it is a verifiable declaration, not proof from a third party. The server runs a *compiled* version of these files, and the public cannot reproduce that build (the rest of the site is private). The libraries used (Next.js, Prisma…) are not covered. This repository reduces the trust you must give; it does not remove it.

### Daily automatic check

Open-source connectors, automatically verified: every day around 06:17 UTC, a [GitHub workflow](.github/workflows/daily-check.yml) runs `scripts/verify-live.mjs` and compares what `https://cointrackr.com/api/version` declares with `SHA256SUMS`. The "Last check" badge above shows the date of the last check; the history is in the [Actions tab](https://github.com/Cointrackr/cointrackr-connectors/actions/workflows/daily-check.yml).

- If a hash differs, a file is missing or added, or the site cannot be read, the check fails: the log lists, file by file, the expected hash (published here) and the actual hash (declared by the site), GitHub sends a failure e-mail, and an issue is opened automatically (one at a time, closed by itself when the check is green again).
- A difference is normal for a short time after a release, until the files published here are updated.
- GitHub switches scheduled workflows off after 60 days without activity in the repository. Each run therefore pushes a small commit to the `status` branch and re-enables its own workflow through the API, so the check keeps running without any manual step.

**What the daily check proves, and what it does not.**

- It checks: the 18 files of `SHA256SUMS`, that is, that the hashes the site declares for its source files are exactly the ones published here.
- It does not check the compiled code: the server runs a compiled version, and the browser receives minified JavaScript. Nobody outside can compare these with this repository, so they are not compared.
- The hashes come from the site itself: a compromised server could lie. The check detects drift (a forgotten deploy, a modified file), not a malicious server.
- It does not cover the rest of the site (private), the libraries, third-party scripts on the page, or the server configuration.
- The 2 files of `SHA256SUMS.version-endpoint` (the ones that produce `/api/version`) are not declared by the site: they are only compared in this repository's tests.
- The check runs once a day: nothing is watched between two checks.

### Repository layout

- `src/`: the site's files, **at the same paths as in the site**. Some import internal site modules (`@/lib/prisma`, session…): they are published to be read, not to run on their own.
- `SHA256SUMS`, `SHA256SUMS.version-endpoint`: the hashes.
- `scripts/verify-live.mjs`: compares a live site with these hashes (run every day by `daily-check.yml`).
- [`site-package/`](site-package/): SHA-256 and Sigstore signature of the installed site package (production and staging), and how to check them with cosign.
- `test/`: `npm ci && npm test` runs the real files (read-only keys, encryption, limits, no signature or transaction possible, allowed Binance hosts).
- `.github/workflows/`: tests, daily check, signed release with attestation, OpenSSF Scorecard.
- Some code comments are in Persian: they come from the original developer and have no effect.

Report an issue: see [SECURITY.md](SECURITY.md). License: [MIT](LICENSE).
