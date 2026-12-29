import React, { useEffect, useState } from "react";
import { Shield, UserPlus, UserX, HardDrive, CheckCircle2, FileText, Save, KeyRound } from "lucide-react";
import { apiFetch } from "../api";

export default function AdminTab() {
  const [users, setUsers] = useState([]);
  const [system, setSystem] = useState(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [privacyPolicy, setPrivacyPolicy] = useState("");
  const [termsConditions, setTermsConditions] = useState("");
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiStatus, setGeminiStatus] = useState({ configured: false, masked: "" });
  const [geminiMsg, setGeminiMsg] = useState("");
  const [msg, setMsg] = useState("");
  const [legalMsg, setLegalMsg] = useState("");
  const [error, setError] = useState("");

  const loadData = async () => {
    try {
      const [wl, sys, legal, gkey] = await Promise.all([
        apiFetch("/api/admin/whitelist"),
        apiFetch("/api/admin/system"),
        apiFetch("/api/legal"),
        apiFetch("/api/admin/gemini-key").catch(() => null),
      ]);
      setUsers(wl.users || []);
      setSystem(sys);
      setPrivacyPolicy(legal.privacy_policy || "");
      setTermsConditions(legal.terms_conditions || "");
      if (gkey) setGeminiStatus(gkey);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!email.trim()) return;
    try {
      const res = await apiFetch("/api/admin/whitelist", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), display_name: name.trim() }),
      });
      setEmail("");
      setName("");
      setMsg(res.message);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevoke = async (targetEmail) => {
    setError("");
    setMsg("");
    try {
      const res = await apiFetch(`/api/admin/whitelist/${encodeURIComponent(targetEmail)}`, {
        method: "DELETE",
      });
      setMsg(res.message);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveLegal = async (e) => {
    e.preventDefault();
    setLegalMsg("");
    try {
      const res = await apiFetch("/api/admin/legal", {
        method: "PUT",
        body: JSON.stringify({
          privacy_policy: privacyPolicy,
          terms_conditions: termsConditions,
        }),
      });
      setLegalMsg(res.message);
    } catch (err) {
      setLegalMsg(err.message);
    }
  };

  const handleSaveGeminiKey = async (e) => {
    e.preventDefault();
    setGeminiMsg("");
    if (!geminiKey.trim()) return;
    try {
      const res = await apiFetch("/api/admin/gemini-key", {
        method: "PUT",
        body: JSON.stringify({ gemini_api_key: geminiKey.trim() }),
      });
      setGeminiKey("");
      setGeminiStatus({ configured: true, masked: "Active (Saved)" });
      setGeminiMsg(res.message);
      await loadData();
    } catch (err) {
      setGeminiMsg(err.message);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      <div className="p-4 rounded-3xl card-gradient space-y-1">
        <div className="font-display flex items-center gap-2 text-sm font-bold">
          <Shield className="w-4 h-4" /> Owner Admin Panel
        </div>
        <p className="text-xs opacity-70">
          Exclusive to <b>jangidcuts@gmail.com</b>. Manage allowed Gmail accounts, shared Gemini AI key, and Privacy Policy / Terms for all users.
        </p>
      </div>

      {/* Shared Gemini AI Key for ALL users */}
      <form onSubmit={handleSaveGeminiKey} className="p-4 rounded-3xl card-gradient space-y-3">
        <h3 className="font-display text-sm font-bold flex items-center gap-2">
          <KeyRound className="w-4 h-4" /> Shared Gemini AI Key (All Users)
        </h3>
        <div className="text-xs opacity-75">
          {geminiStatus.configured ? (
            <span className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Active Key: {geminiStatus.masked}
            </span>
          ) : (
            "Paste one Gemini API key here — all users will use it for AI Chat, Clips, and Captions."
          )}
        </div>
        <input
          type="password"
          value={geminiKey}
          onChange={(e) => setGeminiKey(e.target.value)}
          placeholder="AIzaSy... (Paste shared Gemini API Key)"
          className="w-full input-surface rounded-xl px-3.5 py-2.5 text-xs"
        />
        {geminiMsg && <div className="text-xs font-semibold">{geminiMsg}</div>}
        <button
          type="submit"
          className="w-full py-3 rounded-xl btn-primary-gradient font-display font-bold text-xs"
        >
          Save Shared Gemini Key
        </button>
      </form>

      <form onSubmit={handleAdd} className="p-4 rounded-3xl card-gradient space-y-3">
        <h3 className="font-display text-sm font-bold flex items-center gap-2">
          <UserPlus className="w-4 h-4" /> Give Access to Friend
        </h3>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="friend@gmail.com"
          className="w-full input-surface rounded-xl px-3.5 py-2.5 text-xs"
        />
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Friend's name (Optional)"
          className="w-full input-surface rounded-xl px-3.5 py-2.5 text-xs"
        />
        {msg && <div className="text-xs font-semibold">{msg}</div>}
        {error && <div className="text-xs font-semibold error-banner rounded-xl p-2.5">{error}</div>}
        <button
          type="submit"
          className="w-full py-3 rounded-xl btn-primary-gradient font-display font-bold text-xs"
        >
          Grant App Access
        </button>
      </form>

      <div className="p-4 rounded-3xl card-gradient space-y-3">
        <h3 className="font-display text-sm font-bold">
          Allowed Gmail Accounts ({users.length})
        </h3>
        <div className="space-y-2">
          {users.map((u) => (
            <div
              key={u.id}
              className="p-3 rounded-2xl input-surface flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold truncate flex items-center gap-1.5">
                  {u.email}
                  {u.is_admin === 1 && (
                    <span className="px-2 py-0.5 rounded-full btn-primary-gradient text-[10px]">
                      ADMIN
                    </span>
                  )}
                </div>
                <div className="text-[11px] opacity-60">
                  {u.display_name || "User"} • {u.is_active === 1 ? "Active" : "Revoked"}
                </div>
              </div>
              {u.is_admin !== 1 && u.is_active === 1 && (
                <button
                  onClick={() => handleRevoke(u.email)}
                  className="px-3 py-1.5 rounded-xl btn-secondary-gradient text-xs font-semibold flex items-center gap-1"
                >
                  <UserX className="w-3.5 h-3.5" /> Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Live Privacy Policy & Terms Editor for ALL users */}
      <form onSubmit={handleSaveLegal} className="p-4 rounded-3xl card-gradient space-y-3">
        <h3 className="font-display text-sm font-bold flex items-center gap-2">
          <FileText className="w-4 h-4" /> Privacy Policy &amp; Terms (All Users)
        </h3>
        <p className="text-[11px] opacity-70">
          Updates here will immediately appear on the Login screen for all users.
        </p>
        <div>
          <label className="text-[11px] opacity-70 block mb-1">Privacy Policy</label>
          <textarea
            rows={4}
            value={privacyPolicy}
            onChange={(e) => setPrivacyPolicy(e.target.value)}
            className="w-full input-surface rounded-xl px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label className="text-[11px] opacity-70 block mb-1">Terms &amp; Conditions</label>
          <textarea
            rows={4}
            value={termsConditions}
            onChange={(e) => setTermsConditions(e.target.value)}
            className="w-full input-surface rounded-xl px-3 py-2 text-xs"
          />
        </div>
        {legalMsg && <div className="text-xs font-semibold">{legalMsg}</div>}
        <button
          type="submit"
          className="w-full py-3 rounded-xl btn-primary-gradient font-display font-bold text-xs flex items-center justify-center gap-1.5"
        >
          <Save className="w-4 h-4" /> Save &amp; Update for All Users
        </button>
      </form>

      {system && (
        <div className="p-4 rounded-3xl card-gradient space-y-2 text-xs opacity-80">
          <div className="font-display font-bold flex items-center gap-1.5">
            <HardDrive className="w-4 h-4" /> Server Health
          </div>
          <div>Storage: {system.data_dir} ({system.free_gb} GB free / {system.total_gb} GB)</div>
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> FFmpeg &amp; yt-dlp active
          </div>
        </div>
      )}
    </div>
  );
}
