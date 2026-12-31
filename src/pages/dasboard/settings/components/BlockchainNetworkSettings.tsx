import React, { useEffect, useState } from "react";
import { Globe, Loader2, Save, AlertTriangle } from "lucide-react";
import { toast } from "react-toastify";
import { updateGlobalSettings } from "../../../../services/admin.settings.service";
import type { GlobalPlatformSettings } from "../../../../types/settings.types";

interface Props {
  initialMode?: GlobalPlatformSettings["blockchainNetworkMode"];
  onSaved: () => void;
}

export const BlockchainNetworkSettings: React.FC<Props> = ({ initialMode, onSaved }) => {
  const [mode, setMode] = useState<"mainnet" | "testnet">(initialMode || "mainnet");
  const [saving, setSaving] = useState(false);

  useEffect(() => setMode(initialMode || "mainnet"), [initialMode]);

  const save = async () => {
    setSaving(true);
    try {
      await updateGlobalSettings({ blockchainNetworkMode: mode });
      toast.success(`Wallet network switched to ${mode === "mainnet" ? "live mainnet" : "test network"}`);
      onSaved();
    } catch (error) {
      console.error("Failed to update blockchain network mode:", error);
      toast.error("Failed to switch wallet network");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10">
            <Globe className="h-5 w-5 text-cyan-400" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Blockchain Network</h3>
            <p className="mt-1 max-w-2xl text-xs text-slate-400">
              Select which chain environment all customer wallets use for live balance reads.
            </p>
          </div>
        </div>
        <button onClick={save} disabled={saving || mode === (initialMode || "mainnet")} className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save network
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {(["mainnet", "testnet"] as const).map((option) => (
          <button key={option} type="button" onClick={() => setMode(option)} className={`rounded-xl border p-4 text-left transition ${mode === option ? "border-cyan-500/40 bg-cyan-500/10" : "border-slate-800 bg-slate-950/40 hover:border-slate-700"}`}>
            <p className="text-sm font-semibold text-white">{option === "mainnet" ? "Live network (Mainnet)" : "Test network (Testnet / Devnet)"}</p>
            <p className="mt-1 text-xs text-slate-400">{option === "mainnet" ? "Reads real BTC, ETH, BNB, and SOL balances." : "Reads test-chain balances; test coins have no real-world value."}</p>
          </button>
        ))}
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <p className="text-xs text-amber-100/80">
          This setting affects every customer. Bitcoin testnet needs a separate testnet address; existing Bitcoin mainnet addresses will be shown as unavailable in test mode. Ethereum and BNB use Sepolia and BSC Testnet; Solana uses Devnet.
        </p>
      </div>
    </section>
  );
};
