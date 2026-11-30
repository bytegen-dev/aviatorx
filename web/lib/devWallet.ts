import {
  BaseSignerWalletAdapter,
  WalletNotConnectedError,
  WalletReadyState,
  isVersionedTransaction,
  type SupportedTransactionVersions,
  type WalletName,
} from "@solana/wallet-adapter-base";
import { Keypair, type PublicKey, type Transaction, type VersionedTransaction } from "@solana/web3.js";

/**
 * A wallet for trying the app on a LOCAL test chain, without installing a wallet extension.
 *
 * Safety:
 *  - It refuses to exist unless the RPC endpoint is localhost (see isLocalRpc), so it can't be
 *    used against devnet or mainnet by accident.
 *  - There is no key in the source code. On first use it creates a fresh throwaway keypair in
 *    this browser's localStorage (key "aviatorx.devWallet"). Never put a real key there.
 *
 * It's wired up in app/providers.tsx, which also tops it up from the local chain's faucet.
 */

export const isLocalRpc = (endpoint: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(endpoint);

export const DevWalletName = "Local Dev Wallet" as WalletName<"Local Dev Wallet">;
const STORAGE_KEY = "aviatorx.devWallet";

const ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#000"/><text x="32" y="40" font-family="monospace" font-size="22" font-weight="700" text-anchor="middle" fill="#fff">dev</text></svg>'
  );

function loadKeypair(): Keypair {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved)));
  } catch {
    /* fall through and make a new one */
  }
  const fresh = Keypair.generate();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(fresh.secretKey)));
  } catch {
    /* works without storage, the key just won't survive a reload */
  }
  return fresh;
}

export class DevWalletAdapter extends BaseSignerWalletAdapter {
  name = DevWalletName;
  url = "https://github.com/bytegen-dev/aviatorx";
  icon = ICON;
  supportedTransactionVersions: SupportedTransactionVersions = new Set(["legacy", 0]);

  private _keypair: Keypair | null = null;
  private _connecting = false;

  constructor(endpoint: string) {
    super();
    if (!isLocalRpc(endpoint)) throw new Error("The dev wallet only works with a local RPC endpoint.");
  }

  get publicKey(): PublicKey | null {
    return this._keypair?.publicKey ?? null;
  }
  get connecting() {
    return this._connecting;
  }
  get readyState() {
    return WalletReadyState.Loadable;
  }

  async connect() {
    if (this.connected || this.connecting) return;
    this._connecting = true;
    try {
      // Real wallets connect asynchronously (a round trip to the extension). Do the same, otherwise in
      // React's dev double-mount the "connect" event can fire while the listeners are briefly detached.
      await new Promise((resolve) => setTimeout(resolve, 0));
      this._keypair = loadKeypair();
      this.emit("connect", this._keypair.publicKey);
    } finally {
      this._connecting = false;
    }
  }

  async disconnect() {
    this._keypair = null;
    this.emit("disconnect");
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(transaction: T): Promise<T> {
    if (!this._keypair) throw new WalletNotConnectedError();
    if (isVersionedTransaction(transaction)) transaction.sign([this._keypair]);
    else transaction.partialSign(this._keypair);
    return transaction;
  }

  async signAllTransactions<T extends Transaction | VersionedTransaction>(transactions: T[]): Promise<T[]> {
    return Promise.all(transactions.map((t) => this.signTransaction(t)));
  }
}
