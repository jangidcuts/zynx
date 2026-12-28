import React, { useEffect, useState } from "react";
import {
  KeyRound,
  Youtube,
  Instagram,
  Upload,
  Trash2,
  Save,
  CheckCircle2,
  HelpCircle,
  X,
} from "lucide-react";
import { apiFetch, getAuthToken, getServerUrl, openExternalAuthUrl } from "../api";
import { ZynxLoader } from "./ZynxLogo";

const LOGO_GRID = [
  ["top_left", "Top Left"],
  ["top_center", "Top Center"],
  ["top_right", "Top Right"],
  ["middle_left", "Mid Left"],
  ["center", "Center"],
  ["middle_right", "Mid Right"],
  ["bottom_left", "Bot Left"],
  ["off", "OFF"],
  ["bottom_right", "Bot Right"],
];

export default function SettingsTab({ settings, onRefreshSettings }) {
  const [geminiKey, setGeminiKey] = useState("");
  const [layout, setLayout] = useState(settings?.default_layout || "blur_bg");
  const [facecamCorner, setFacecamCorner] = useState(settings?.default_facecam_corner || "top_left");
  const [captionStyle, setCaptionStyle] = useState(settings?.default_caption_style || "bold_yellow");
  const [logoPos, setLogoPos] = useState(settings?.default_logo_position || "top_right");
  const [autoPost, setAutoPost] = useState(Boolean(settings?.auto_post_enabled));
  const [clipCount, setClipCount] = useState(settings?.default_clip_count || 10);

  const [showGeminiGuide, setShowGeminiGuide] = useState(false);
  const [showManualIg, setShowManualIg] = useState(false);
  const [manualIgId, setManualIgId] = useState("");
  const [manualIgToken, setManualIgToken] = useState("");
  const [manualIgName, setManualIgName] = useState("");

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState("");
  const [msg, setMsg] = useState("");

  const loadLogoPreview = async () => {
    if (!settings?.has_logo) {
      setLogoPreviewUrl("");
      return;
    }
    try {
      const resp = await fetch(`${getServerUrl()}/api/settings/logo/file?t=${Date.now()}`, {
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      if (resp.ok) {
        const blob = await resp.blob();
        setLogoPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      }
    } catch {
      // ignore preview fetch error
    }
  };

  useEffect(() => {
    loadLogoPreview();
  }, [settings?.has_logo]);

  const notify = (t) => {
    setMsg(t);
    setTimeout(() => setMsg(""), 3500);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          ...(geminiKey.trim() ? { gemini_api_key: geminiKey.trim() } : {}),
          default_layout: layout,
          default_facecam_corner: facecamCorner,
          default_caption_style: captionStyle,
          default_logo_position: logoPos,
          auto_post_enabled: autoPost,
          default_clip_count: Number(clipCount),
        }),
      });
      setGeminiKey("");
      await onRefreshSettings();
      notify("Default Settings Saved!");
    } catch (err) {
      notify(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadingLogo(true);
    const form = new FormData();
    form.append("file", f);
    try {
      await apiFetch("/api/settings/logo", { method: "POST", body: form });
      await onRefreshSettings();
      await loadLogoPreview();
      notify("Logo uploaded successfully!");
    } catch (err) {
      notify(err.message);
    } finally {
      setUploadingLogo(false);
      e.target.value = "";
    }
  };

  const handleDeleteLogo = async () => {
    setUploadingLogo(true);
    try {
      await apiFetch("/api/settings/logo", { method: "DELETE" });
      setLogoPreviewUrl("");
      await onRefreshSettings();
      notify("Logo removed successfully.");
    } catch (err) {
      notify(err.message);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleConnectYouTube = async () => {
    try {
      const data = await apiFetch("/api/oauth/youtube/start");
      await openExternalAuthUrl(data.auth_url);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleConnectInstagram = async () => {
    try {
      const data = await apiFetch("/api/oauth/instagram/start");
      await openExternalAuthUrl(data.auth_url);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleSaveManualIg = async () => {
    if (!manualIgId.trim() || !manualIgToken.trim()) return;
    try {
      await apiFetch("/api/oauth/manual-instagram", {
        method: "POST",
        body: JSON.stringify({
          ig_user_id: manualIgId.trim(),
          access_token: manualIgToken.trim(),
          username: manualIgName.trim() || "Instagram Account",
        }),
      });
      setShowManualIg(false);
      setManualIgId("");
      setManualIgToken("");
      await onRefreshSettings();
      notify("Instagram connected!");
    } catch (err) {
      notify(err.message);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pb-24 animate-fade-up items-start">
      {msg && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl btn-primary-gradient text-xs font-bold shadow-xl">
          {msg}
        </div>
      )}

      <div className="space-y-5">

      {/* 1. Own Gemini AI API Key */}
      <div className="p-4 rounded-3xl card-gradient space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <KeyRound className="w-4 h-4" /> Your Free Gemini AI Key
          </h3>
          <button
            onClick={() => setShowGeminiGuide(true)}
            className="text-xs flex items-center gap-1 font-semibold underline"
          >
            <HelpCircle className="w-3.5 h-3.5" /> 1-Min Guide
          </button>
        </div>

        <div className="text-xs opacity-75">
          {settings?.has_gemini_key ? (
            <span className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Encrypted Gemini Key Saved (Only yours!)
            </span>
          ) : (
            "Har user apni khud ki free Gemini key dalega taaki kisi aur ki limit use na ho."
          )}
        </div>

        <input
          type="password"
          value={geminiKey}
          onChange={(e) => setGeminiKey(e.target.value)}
          placeholder={settings?.has_gemini_key ? "Paste new key to replace..." : "AIzaSy... (Paste your Gemini API Key)"}
          className="w-full input-surface rounded-xl px-3.5 py-2.5 text-xs"
        />
      </div>

      {/* 2. 1-Click Social Accounts */}
      <div className="p-4 rounded-3xl card-gradient space-y-3">
        <h3 className="font-display text-sm font-bold">Connected Posting Accounts</h3>
        <p className="text-[11px] opacity-70">
          Sirf aapke khud ke accounts connect honge — kisi doosre user ko access nahi milega.
        </p>

        <div className="p-3 rounded-2xl input-surface flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Youtube className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold">YouTube Shorts</div>
              <div className="text-[11px] opacity-65 truncate">
                {settings?.youtube ? `Connected: ${settings.youtube.account_name}` : "Not connected"}
              </div>
            </div>
          </div>
          {settings?.youtube ? (
            <button
              onClick={async () => {
                await apiFetch("/api/oauth/youtube", { method: "DELETE" });
                onRefreshSettings();
              }}
              className="px-3 py-1.5 rounded-xl btn-secondary-gradient text-xs font-semibold"
            >
              Disconnect
            </button>
          ) : (
            <button
              onClick={handleConnectYouTube}
              className="px-3.5 py-1.5 rounded-xl btn-primary-gradient text-xs font-bold"
            >
              1-Click Connect
            </button>
          )}
        </div>

        <div className="p-3 rounded-2xl input-surface space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Instagram className="w-5 h-5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold">Instagram Reels</div>
                <div className="text-[11px] opacity-65 truncate">
                  {settings?.instagram ? `Connected: ${settings.instagram.account_name}` : "Not connected (Creator/Business)"}
                </div>
              </div>
            </div>
            {settings?.instagram ? (
              <button
                onClick={async () => {
                  await apiFetch("/api/oauth/instagram", { method: "DELETE" });
                  onRefreshSettings();
                }}
                className="px-3 py-1.5 rounded-xl btn-secondary-gradient text-xs font-semibold"
              >
                Disconnect
              </button>
            ) : (
              <button
                onClick={handleConnectInstagram}
                className="px-3.5 py-1.5 rounded-xl btn-primary-gradient text-xs font-bold"
              >
                1-Click Connect
              </button>
            )}
          </div>
          {!settings?.instagram && (
            <button
              onClick={() => setShowManualIg((v) => !v)}
              className="text-[11px] opacity-70 underline"
            >
              {showManualIg ? "Hide Manual Token" : "Already have Meta Token? Paste manually"}
            </button>
          )}
          {showManualIg && (
            <div className="space-y-2 pt-1">
              <input
                value={manualIgName}
                onChange={(e) => setManualIgName(e.target.value)}
                placeholder="Username (e.g. @my_gaming_page)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={manualIgId}
                onChange={(e) => setManualIgId(e.target.value)}
                placeholder="Instagram User ID (ig_user_id)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <input
                type="password"
                value={manualIgToken}
                onChange={(e) => setManualIgToken(e.target.value)}
                placeholder="Meta Access Token"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <button
                onClick={handleSaveManualIg}
                className="w-full py-2 rounded-xl btn-primary-gradient text-xs font-bold"
              >
                Save Instagram Token
              </button>
            </div>
          )}
        </div>
      </div>
      </div>

      {/* 3. Default Clip & Branding Settings */}
      <div className="p-4 rounded-3xl card-gradient space-y-4">
        <div>
          <h3 className="font-display text-sm font-bold">Default Video &amp; Caption Settings</h3>
          <p className="text-[11px] opacity-70">
            Ek baar set karo — har video mein AI automatically yahi defaults use karega.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] opacity-70 block mb-1">Default Layout (9:16)</label>
            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value)}
              className="w-full input-surface rounded-xl px-3 py-2.5 text-xs"
            >
              <option value="blur_bg">9:16 Blur Background</option>
              <option value="split_facecam">Split Facecam + Gameplay</option>
              <option value="center_crop">Full Center Crop</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] opacity-70 block mb-1">Default Caption Style</label>
            <select
              value={captionStyle}
              onChange={(e) => setCaptionStyle(e.target.value)}
              className="w-full input-surface rounded-xl px-3 py-2.5 text-xs"
            >
              {(settings?.available_caption_styles || []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {layout === "split_facecam" && (
          <div>
            <label className="text-[11px] opacity-70 block mb-1">Facecam Corner Position</label>
            <select
              value={facecamCorner}
              onChange={(e) => setFacecamCorner(e.target.value)}
              className="w-full input-surface rounded-xl px-3 py-2.5 text-xs"
            >
              <option value="top_left">Top Left</option>
              <option value="top_right">Top Right</option>
              <option value="bottom_left">Bottom Left</option>
              <option value="bottom_right">Bottom Right</option>
            </select>
          </div>
        )}

        <div className="p-3.5 rounded-2xl input-surface space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {settings?.has_logo && logoPreviewUrl && (
                <img
                  src={logoPreviewUrl}
                  alt="Uploaded Logo"
                  className="w-11 h-11 rounded-xl object-contain bg-[#00072D]/60 border border-[var(--border-subtle)] p-1 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold">Your Channel Logo (Optional)</div>
                <div className="text-[11px] opacity-65 truncate">
                  {uploadingLogo
                    ? "Uploading logo..."
                    : settings?.has_logo
                    ? "Logo uploaded — clips par lagega"
                    : "No logo — bina logo ke post hoga"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="px-3 py-1.5 rounded-xl btn-primary-gradient text-xs font-bold cursor-pointer flex items-center gap-1.5">
                {uploadingLogo ? <ZynxLoader sizeClass="w-3.5 h-3.5" /> : <Upload className="w-3.5 h-3.5" />}
                {uploadingLogo ? "Uploading..." : settings?.has_logo ? "Change" : "Upload"}
                <input type="file" accept="image/*" onChange={handleLogoUpload} disabled={uploadingLogo} className="hidden" />
              </label>
              {settings?.has_logo && !uploadingLogo && (
                <button
                  type="button"
                  onClick={handleDeleteLogo}
                  className="px-2.5 py-1.5 rounded-xl btn-secondary-gradient text-xs font-semibold flex items-center gap-1"
                  title="Remove logo"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] opacity-70 mb-2">Default Logo Position:</div>
            <div className="grid grid-cols-3 gap-1.5">
              {LOGO_GRID.map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => setLogoPos(key)}
                  className={`py-2 rounded-xl text-[11px] font-semibold transition ${
                    logoPos === key ? "btn-primary-gradient" : "btn-secondary-gradient opacity-70"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] opacity-70 block mb-1">Default Clips Per Video</label>
            <input
              type="number"
              min={1}
              max={40}
              value={clipCount}
              onChange={(e) => setClipCount(e.target.value)}
              className="w-full input-surface rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-center justify-between input-surface rounded-xl px-3 py-2">
            <span className="text-xs font-medium">Auto-Post</span>
            <button
              type="button"
              onClick={() => setAutoPost((v) => !v)}
              className={`w-11 h-6 rounded-full transition relative ${
                autoPost ? "btn-primary-gradient" : "btn-secondary-gradient"
              }`}
            >
              <span
                className={`absolute top-0.5 w-5 h-5 rounded-full bg-[#DDE2F6] transition-all ${
                  autoPost ? "left-5" : "left-0.5"
                }`}
              />
            </button>
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full py-3.5 rounded-2xl btn-primary-gradient font-display font-bold text-sm flex items-center justify-center gap-2 shadow-lg"
        >
          <Save className="w-4 h-4" />
          {saving ? "Saving..." : "Save Default Settings"}
        </button>
      </div>

      {showGeminiGuide && (
        <div className="fixed inset-0 z-50 bg-[#00072D]/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card-gradient rounded-3xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Free Gemini AI Key (1 Min)</h3>
              <button onClick={() => setShowGeminiGuide(false)}>
                <X className="w-5 h-5 opacity-75" />
              </button>
            </div>
            <ol className="text-xs opacity-85 space-y-2 list-decimal pl-4 leading-relaxed">
              <li>Apne browser mein <b>aistudio.google.com/apikey</b> kholein.</li>
              <li>Apne personal Gmail se login karein (₹0 free, koi card nahi chahiye).</li>
              <li><b>&ldquo;Create API Key&rdquo;</b> button dabayein aur key copy kar lein.</li>
              <li>Yahan Settings mein paste karke <b>Save Default Settings</b> dabayein.</li>
            </ol>
            <button
              onClick={() => setShowGeminiGuide(false)}
              className="w-full py-2.5 rounded-xl btn-primary-gradient text-xs font-bold"
            >
              Samajh Gaya!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
