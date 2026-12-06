// Public MetaMask address(es) saved on the CoinTrackr ACCOUNT, so the wallet holdings show
// up on any device after sign-in without reconnecting MetaMask. Public addresses only:
// no signature, no transaction, nothing secret is ever stored here.

import { getAddress, isAddress } from "ethers";

export const MAX_WALLETS_PER_USER = 10;
export const WALLET_CHAINS = ["evm"];

// "0x..." (any case) -> EIP-55 checksum address, or null when not a valid EVM address.
export function normalizeEvmAddress(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(s)) return null;
  try {
    if (!isAddress(s.toLowerCase())) return null;
    return getAddress(s.toLowerCase());
  } catch {
    return null;
  }
}

export function cleanLabel(raw) {
  if (typeof raw !== "string") return null;
  // one short line, no control / invisible characters
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").trim().slice(0, 40);
  return s || null;
}

const PUBLIC = { address: true, chain: true, label: true, createdAt: true, updatedAt: true };

export async function listWallets(prisma, userId) {
  return prisma.walletAddress.findMany({ where: { userId }, select: PUBLIC, orderBy: { updatedAt: "desc" } });
}

// Saves (or refreshes) one address on the account. { ok: true, wallet } | { ok: false, code }
export async function saveWallet(prisma, userId, { address, chain = "evm", label } = {}) {
  const addr = normalizeEvmAddress(address);
  if (!addr) return { ok: false, code: "INVALID_ADDRESS" };
  if (!WALLET_CHAINS.includes(chain)) return { ok: false, code: "INVALID_CHAIN" };
  const existing = await prisma.walletAddress.findUnique({ where: { userId_address: { userId, address: addr } }, select: { id: true } });
  if (!existing) {
    const count = await prisma.walletAddress.count({ where: { userId } });
    if (count >= MAX_WALLETS_PER_USER) return { ok: false, code: "TOO_MANY_WALLETS" };
  }
  const data = { chain, ...(label !== undefined ? { label: cleanLabel(label) } : {}) };
  const wallet = await prisma.walletAddress.upsert({
    where: { userId_address: { userId, address: addr } },
    create: { userId, address: addr, ...data },
    update: { ...data, updatedAt: new Date() },
    select: PUBLIC,
  });
  return { ok: true, wallet };
}

// address given -> removes that one; otherwise removes every address of the account.
export async function removeWallets(prisma, userId, address) {
  if (address !== undefined && address !== null && address !== "") {
    const addr = normalizeEvmAddress(address);
    if (!addr) return { ok: false, code: "INVALID_ADDRESS" };
    const r = await prisma.walletAddress.deleteMany({ where: { userId, address: addr } });
    return { ok: true, removed: r.count };
  }
  const r = await prisma.walletAddress.deleteMany({ where: { userId } });
  return { ok: true, removed: r.count };
}
