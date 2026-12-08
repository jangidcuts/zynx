import React, { useEffect, useState } from "react";
import { Shield, UserPlus, UserX, HardDrive, CheckCircle2, FileText, Save } from "lucide-react";
import { apiFetch } from "../api";

export default function AdminTab() {
  const [users, setUsers] = useState([]);
  const [system, setSystem] = useState(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [privacyPolicy, setPrivacyPolicy] = useState("");
  const [termsConditions, setTermsConditions] = useState("");
  const [msg, setMsg] = useState("");
  const [legalMsg, setLegalMsg] = useState("");
  const [error, setError] = useState("");

  const loadData = async () => {
    try {
      const [wl, sys, legal] = await Promise.all([
        apiFetch("/api/admin/whitelist"),
        apiFetch("/api/admin/system"),
        apiFetch("/api/legal"),
      ]);
      setUsers(wl.users || []);
      setSystem(sys);
      setPrivacyPolicy(legal.privacy_policy || "");
      setTermsConditions(legal.terms_conditions || "");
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

  return (
    <div className="space-y-4 pb-8">
      <div className="p-4 rounded-3xl card-gradient space-y-1">
        <div className="font-display flex items-center gap-2 text-sm font-bold">
          <Shield className="w-4 h-4" /> Owner Admin Panel
        </div>
        <p className="text-xs opacity-70">
          Yeh panel sirf <b>jangidcuts@gmail.com</b> ko dikhta hai. Yahan se aap friends ki Gmail aur Privacy Policy / Terms sabke liye manage kar sakte hain.
        </p>
      </div>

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
          placeholder="Friend ka naam (Optional)"
          className="w-full input-surface rounded-xl px-3.5 py-2.5 text-xs"
        />
        {msg && <div className="text-xs font-semibold">{msg}</div>}
        {error && <div className="text-xs font-semibold">{error}</div>}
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
          Yahan edit karke Save dabate hi sabhi users ke Login screen par turant update ho jayega.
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
