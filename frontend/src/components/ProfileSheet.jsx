import React, { useState } from "react";
import { ArrowLeft, Camera, User, KeyRound, Mail, LogOut, Save, Eye, EyeOff } from "lucide-react";
import { apiFetch } from "../api";

export default function ProfileSheet({ open, onClose, user, onRefreshUser, onLogout }) {
  const [name, setName] = useState(user?.name || "");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpNewPass, setOtpNewPass] = useState("");

  const [showCurPass, setShowCurPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showOtpPass, setShowOtpPass] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  if (!open) return null;

  const handleAvatarUpload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setSaving(true);
    setMsg("");
    try {
      const form = new FormData();
      form.append("file", f);
      await apiFetch("/api/auth/avatar", { method: "POST", body: form });
      await onRefreshUser();
      setMsg("Profile photo updated!");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveName = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      await apiFetch("/api/auth/profile", {
        method: "PUT",
        body: JSON.stringify({ name }),
      });
      await onRefreshUser();
      setMsg("Display name updated!");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      const res = await apiFetch("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ current_password: curPass, new_password: newPass }),
      });
      setCurPass("");
      setNewPass("");
      await onRefreshUser();
      setMsg(res.message || "Password saved!");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSendOtp = async () => {
    setSaving(true);
    setMsg("");
    try {
      const res = await apiFetch("/api/auth/password/send-code", { method: "POST" });
      setOtpSent(true);
      setMsg(res.message);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetWithOtp = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      const res = await apiFetch("/api/auth/password/reset-with-code", {
        method: "POST",
        body: JSON.stringify({ code: otpCode, new_password: otpNewPass }),
      });
      setOtpCode("");
      setOtpNewPass("");
      setOtpSent(false);
      await onRefreshUser();
      setMsg(res.message);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 app-surface flex flex-col max-w-md mx-auto animate-fade-up">
      {/* Full-Screen Top Header with BIG Top-Left BACK Button */}
      <div className="nav-gradient border-b px-4 py-3 flex items-center gap-3">
        <button
          onClick={onClose}
          className="px-3.5 py-2 rounded-2xl btn-secondary-gradient shrink-0 flex items-center gap-1.5 text-xs font-display font-bold tracking-wide"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>BACK</span>
        </button>
        <h2 className="font-display text-base font-bold">Profile Settings</h2>
      </div>

      {/* Full-Screen Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 pb-12">
        {/* Avatar Card */}
        <div className="p-5 rounded-3xl card-gradient flex flex-col items-center text-center space-y-3">
          <div className="relative">
            {user?.picture && !imgFailed ? (
              <img
                src={user.picture}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-24 h-24 rounded-full object-cover border-2 border-[#DDE2F6]/30 shadow-xl"
              />
            ) : (
              <div className="w-24 h-24 rounded-full btn-primary-gradient flex items-center justify-center font-display text-3xl font-bold shadow-xl">
                {user?.email?.[0]?.toUpperCase()}
              </div>
            )}
            <label className="absolute bottom-0 right-0 w-8 h-8 rounded-full btn-contrast-gradient flex items-center justify-center cursor-pointer shadow-lg">
              <Camera className="w-4 h-4" />
              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
            </label>
          </div>
          <div>
            <div className="font-display text-base font-bold">{user?.name || "Creator"}</div>
            <div className="text-xs opacity-70">{user?.email}</div>
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-2xl card-gradient text-xs font-semibold text-center">{msg}</div>
        )}

        {/* Change Name */}
        <form onSubmit={handleSaveName} className="p-4 rounded-3xl card-gradient space-y-2.5">
          <div className="text-xs font-display font-bold flex items-center gap-1.5">
            <User className="w-4 h-4" /> Change Name
          </div>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your Name"
              className="flex-1 input-surface rounded-xl px-3 py-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl btn-primary-gradient text-xs font-bold flex items-center gap-1"
            >
              <Save className="w-3.5 h-3.5" /> Save
            </button>
          </div>
        </form>

        {/* Create / Change Password */}
        <form onSubmit={handleSavePassword} className="p-4 rounded-3xl card-gradient space-y-2.5">
          <div className="text-xs font-display font-bold flex items-center gap-1.5">
            <KeyRound className="w-4 h-4" />
            {user?.has_password ? "Change Password" : "Create Password"}
          </div>
          {user?.has_password && (
            <div className="relative">
              <input
                type={showCurPass ? "text" : "password"}
                required
                value={curPass}
                onChange={(e) => setCurPass(e.target.value)}
                placeholder="Current Password"
                className="w-full input-surface rounded-xl pl-3 pr-10 py-2.5 text-xs"
              />
              <button
                type="button"
                onClick={() => setShowCurPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 opacity-70"
              >
                {showCurPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          )}
          <div className="relative">
            <input
              type={showNewPass ? "text" : "password"}
              required
              minLength={6}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="New Password (min 6 characters)"
              className="w-full input-surface rounded-xl pl-3 pr-10 py-2.5 text-xs"
            />
            <button
              type="button"
              onClick={() => setShowNewPass((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 opacity-70"
            >
              {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl btn-primary-gradient text-xs font-bold"
          >
            {user?.has_password ? "Update Password" : "Create Password"}
          </button>
        </form>

        {/* Change Password via Email Verification Code */}
        <div className="p-4 rounded-3xl card-gradient space-y-2.5">
          <div className="text-xs font-display font-bold flex items-center gap-1.5">
            <Mail className="w-4 h-4" /> Reset / Change Password via Email Code
          </div>
          <p className="text-[11px] opacity-70">
            Request a 6-digit verification code on your Gmail ({user?.email}) to change your password.
          </p>
          {!otpSent ? (
            <button
              type="button"
              onClick={handleSendOtp}
              disabled={saving}
              className="w-full py-2.5 rounded-xl btn-secondary-gradient text-xs font-bold"
            >
              Send Verification Code to Gmail
            </button>
          ) : (
            <form onSubmit={handleResetWithOtp} className="space-y-2.5">
              <input
                type="text"
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Enter 6-digit code from Gmail"
                className="w-full input-surface rounded-xl px-3 py-2.5 text-xs"
              />
              <div className="relative">
                <input
                  type={showOtpPass ? "text" : "password"}
                  required
                  minLength={6}
                  value={otpNewPass}
                  onChange={(e) => setOtpNewPass(e.target.value)}
                  placeholder="New Password"
                  className="w-full input-surface rounded-xl pl-3 pr-10 py-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowOtpPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 opacity-70"
                >
                  {showOtpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl btn-primary-gradient text-xs font-bold"
              >
                Verify Code &amp; Change Password
              </button>
            </form>
          )}
        </div>

        {/* Logout */}
        <button
          onClick={onLogout}
          className="w-full py-3.5 rounded-2xl btn-secondary-gradient text-xs font-display font-bold flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" /> Logout from Zynx Ai
        </button>
      </div>
    </div>
  );
}
