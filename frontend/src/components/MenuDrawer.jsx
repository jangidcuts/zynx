import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  X,
  Sun,
  Moon,
  UserCheck,
  BarChart3,
  Brain,
  Database,
  Shield,
  Save,
  Trash2,
} from "lucide-react";
import { apiFetch } from "../api";
import ZynxLogo, { ZynxLoader } from "./ZynxLogo";
import AdminTab from "./AdminTab";

export default function MenuDrawer({
  open,
  onClose,
  theme,
  onToggleTheme,
  user,
  onGoTab,
}) {
  const [section, setSection] = useState("menu");
  const [creator, setCreator] = useState({
    channel_name: "",
    channel_niche: "",
    instagram_url: "",
    youtube_url: "",
    other_links: "",
    extra_notes: "",
  });
  const [storage, setStorage] = useState(null);
  const [dashReport, setDashReport] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!open) {
      setSection("menu");
      setMsg("");
    }
  }, [open]);

  const openCreatorProfile = async () => {
    setSection("creator");
    try {
      const res = await apiFetch("/api/creator-profile");
      setCreator(res);
    } catch {
      // ignore
    }
  };

  const openReports = async () => {
    setSection("reports");
    try {
      const res = await apiFetch("/api/dashboard");
      setDashReport(res);
    } catch {
      // ignore
    }
  };

  const openStorage = async () => {
    setSection("storage");
    try {
      const res = await apiFetch("/api/storage");
      setStorage(res);
    } catch {
      // ignore
    }
  };

  const saveCreatorProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      await apiFetch("/api/creator-profile", {
        method: "PUT",
        body: JSON.stringify(creator),
      });
      setMsg("Saved! AI ab aapka Instagram link aur channel info har video mein use karega.");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCleanupNow = async () => {
    setSaving(true);
    try {
      const res = await apiFetch("/api/storage/cleanup", { method: "POST" });
      const fresh = await apiFetch("/api/storage");
      setStorage(fresh);
      setMsg(`Cleaned ${res.removed_projects} old project(s)!`);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div onClick={onClose} className="flex-1 bg-[#00072D]/70 backdrop-blur-sm" />

      {/* Left Drawer with rich solid gradient backdrop; option cards inside stay frosted glass */}
      <div className="w-[86%] max-w-[340px] h-full drawer-surface border-r border-[var(--border-subtle)] flex flex-col shadow-2xl order-first">
        {/* Top-Left BIG BACK Button on Sub-pages, Close on Main Drawer */}
        <div className="nav-gradient border-b px-4 py-3.5 flex items-center justify-between">
          {section !== "menu" ? (
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => setSection("menu")}
                className="px-3 py-2 rounded-2xl btn-secondary-gradient flex items-center gap-1.5 text-xs font-display font-bold tracking-wide"
                aria-label="Back to menu"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>BACK</span>
              </button>
              <span className="font-display text-sm font-bold capitalize">{section}</span>
            </div>
          ) : (
            <>
              <ZynxLogo variant="full" theme={theme} className="h-6" />
              <button onClick={onClose} className="p-2 rounded-xl btn-secondary-gradient">
                <X className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {section === "menu" && (
            <>
              {/* Dark / Light Theme Switch */}
              <div className="p-3.5 rounded-2xl card-gradient flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl btn-primary-gradient flex items-center justify-center shrink-0">
                    {theme === "dark" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                  </div>
                  <div>
                    <div className="text-xs font-bold">App Theme</div>
                    <div className="text-[11px] opacity-65">
                      {theme === "dark" ? "Midnight Cobalt Dark" : "Ice White Light"}
                    </div>
                  </div>
                </div>
                <button
                  onClick={onToggleTheme}
                  className="px-3 py-1.5 rounded-xl btn-primary-gradient text-xs font-bold"
                >
                  {theme === "dark" ? "Light" : "Dark"}
                </button>
              </div>

              <button
                onClick={openCreatorProfile}
                className="w-full p-3.5 rounded-2xl card-gradient flex items-center gap-3 text-left"
              >
                <div className="w-9 h-9 rounded-xl btn-primary-gradient flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold">Creator Profile &amp; Links</div>
                  <div className="text-[11px] opacity-65">
                    Channel info &amp; Instagram link for AI
                  </div>
                </div>
              </button>

              <button
                onClick={openReports}
                className="w-full p-3.5 rounded-2xl card-gradient flex items-center gap-3 text-left"
              >
                <div className="w-9 h-9 rounded-xl btn-primary-gradient flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold">Reports &amp; Analytics</div>
                  <div className="text-[11px] opacity-65">
                    Daily IG/YT posts, failures &amp; stats
                  </div>
                </div>
              </button>

              <button
                onClick={() => {
                  onClose();
                  onGoTab("chat");
                }}
                className="w-full p-3.5 rounded-2xl card-gradient flex items-center gap-3 text-left"
              >
                <div className="w-9 h-9 rounded-xl btn-primary-gradient flex items-center justify-center shrink-0">
                  <Brain className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold">AI Memory &amp; Rules</div>
                  <div className="text-[11px] opacity-65">
                    Manage permanent AI instructions
                  </div>
                </div>
              </button>

              <button
                onClick={openStorage}
                className="w-full p-3.5 rounded-2xl card-gradient flex items-center gap-3 text-left"
              >
                <div className="w-9 h-9 rounded-xl btn-primary-gradient flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold">Cloud Storage &amp; Cleanup</div>
                  <div className="text-[11px] opacity-65">
                    Keeps latest 5 projects, frees older files
                  </div>
                </div>
              </button>

              {user?.is_admin && (
                <button
                  onClick={() => setSection("admin")}
                  className="w-full p-3.5 rounded-2xl card-gradient flex items-center gap-3 text-left border border-[#123499]"
                >
                  <div className="w-9 h-9 rounded-xl btn-primary-gradient flex items-center justify-center shrink-0">
                    <Shield className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">Admin Panel (Owner)</div>
                    <div className="text-[11px] opacity-65">
                      Give Access + Privacy Policy &amp; Terms
                    </div>
                  </div>
                </button>
              )}
            </>
          )}

          {section === "creator" && (
            <form onSubmit={saveCreatorProfile} className="space-y-3">
              <p className="text-[11px] opacity-75">
                AI yahan se aapka Channel Name, niche aur Instagram link padh kar har YouTube description aur caption mein automatic add karega.
              </p>
              <input
                value={creator.channel_name}
                onChange={(e) => setCreator({ ...creator, channel_name: e.target.value })}
                placeholder="Channel Name (e.g. Jangid Cuts)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                value={creator.channel_niche}
                onChange={(e) => setCreator({ ...creator, channel_niche: e.target.value })}
                placeholder="Aapka channel kya karta hai? (e.g. GTA 6 funny moments)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={creator.instagram_url}
                onChange={(e) => setCreator({ ...creator, instagram_url: e.target.value })}
                placeholder="Instagram Link (e.g. https://instagram.com/jangidcuts)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={creator.youtube_url}
                onChange={(e) => setCreator({ ...creator, youtube_url: e.target.value })}
                placeholder="YouTube Channel Link (Optional)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                value={creator.other_links}
                onChange={(e) => setCreator({ ...creator, other_links: e.target.value })}
                placeholder="Discord / Telegram / Other links"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              {msg && <div className="text-xs font-semibold p-2 rounded-xl card-gradient">{msg}</div>}
              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-xl btn-primary-gradient font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Save className="w-4 h-4" /> {saving ? "Saving..." : "Save Creator Profile"}
              </button>
            </form>
          )}

          {section === "reports" && (
            <div className="space-y-2.5 text-xs">
              {!dashReport ? (
                <div className="py-10 flex justify-center">
                  <ZynxLoader sizeClass="w-7 h-7" theme={theme} />
                </div>
              ) : (
                <>
                  <div className="p-3 rounded-2xl card-gradient flex justify-between">
                    <span>Posted Today</span>
                    <b>{dashReport.posted_today}</b>
                  </div>
                  <div className="p-3 rounded-2xl card-gradient flex justify-between">
                    <span>Instagram Today</span>
                    <b>{dashReport.ig_posted_today}</b>
                  </div>
                  <div className="p-3 rounded-2xl card-gradient flex justify-between">
                    <span>YouTube Today</span>
                    <b>{dashReport.yt_posted_today}</b>
                  </div>
                  <div className="p-3 rounded-2xl card-gradient flex justify-between">
                    <span>Failed Today</span>
                    <b>{dashReport.failed_today}</b>
                  </div>
                  <div className="p-3 rounded-2xl card-gradient flex justify-between">
                    <span>Total Published (All-Time)</span>
                    <b>{dashReport.total_posted_all_time}</b>
                  </div>
                </>
              )}
            </div>
          )}

          {section === "storage" && storage && (
            <div className="p-4 rounded-2xl card-gradient space-y-2 text-xs">
              <div className="flex justify-between">
                <span>Your Used Video Space</span>
                <b>{storage.used_mb} MB</b>
              </div>
              <div className="flex justify-between">
                <span>Stored Projects</span>
                <b>{storage.stored_projects} / {storage.keep_latest_limit} max</b>
              </div>
              <div className="flex justify-between">
                <span>Cloud Free Space</span>
                <b>{storage.server_free_gb} GB</b>
              </div>
              <p className="text-[11px] opacity-70 pt-1">
                Latest 5 projects save rehte hain; purani video files automatic delete ho jaati hain (reports database mein hamesha rehte hain).
              </p>
              {msg && <div className="font-semibold">{msg}</div>}
              <button
                onClick={handleCleanupNow}
                disabled={saving}
                className="w-full py-2.5 rounded-xl btn-primary-gradient font-bold text-xs flex items-center justify-center gap-1.5 mt-2"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clean Older Videos Now
              </button>
            </div>
          )}

          {section === "admin" && user?.is_admin && <AdminTab />}
        </div>
      </div>
    </div>
  );
}
