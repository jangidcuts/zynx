import React, { useState } from "react";
import {
  ArrowLeft,
  Trash2,
  RefreshCw,
  Sliders,
  Youtube,
  Instagram,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { apiFetch, fullMediaUrl } from "../api";
import { ZynxLoader } from "./ZynxLogo";

export default function PreviewModal({
  jobDetail,
  clips,
  settings,
  onClose,
  onRefresh,
  onClipsChange,
}) {
  const [busyId, setBusyId] = useState(null);
  const [openStyleId, setOpenStyleId] = useState(null);
  const [toast, setToast] = useState("");

  const notify = (t) => {
    setToast(t);
    setTimeout(() => setToast(""), 3000);
  };

  const updateClipLocal = (id, patch) => {
    onClipsChange(clips.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleDelete = async (clipId) => {
    try {
      await apiFetch(`/api/clips/${clipId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "deleted" }),
      });
      onClipsChange(clips.filter((c) => c.id !== clipId));
      notify("Clip deleted.");
    } catch (err) {
      notify(err.message);
    }
  };

  const handleRegenerateCaption = async (clipId) => {
    setBusyId(clipId);
    try {
      const res = await apiFetch(`/api/clips/${clipId}/regenerate-caption`, { method: "POST" });
      updateClipLocal(clipId, res.clip);
      notify("Fresh caption & hashtags generated!");
    } catch (err) {
      notify(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveText = async (clip) => {
    setBusyId(clip.id);
    try {
      await apiFetch(`/api/clips/${clip.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          youtube_title: clip.youtube_title,
          youtube_description: clip.youtube_description,
          instagram_caption: clip.instagram_caption,
          hashtags: clip.hashtags,
        }),
      });
      notify("Edits saved!");
    } catch (err) {
      notify(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRerender = async (clip) => {
    setBusyId(clip.id);
    try {
      await apiFetch(`/api/clips/${clip.id}/rerender`, {
        method: "POST",
        body: JSON.stringify({
          layout: clip.layout,
          facecam_corner: clip.facecam_corner,
          caption_style: clip.caption_style,
          logo_position: clip.logo_position,
        }),
      });
      await onRefresh();
      notify("Clip re-rendered!");
    } catch (err) {
      notify(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 app-surface flex flex-col max-w-md mx-auto">
      {/* Header with BIG Top-Left BACK Button */}
      <div className="nav-gradient border-b px-4 py-3 flex items-center gap-3">
        <button
          onClick={onClose}
          className="px-3.5 py-2 rounded-2xl btn-secondary-gradient shrink-0 flex items-center gap-1.5 text-xs font-display font-bold tracking-wide"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>BACK</span>
        </button>
        <div className="min-w-0">
          <h3 className="font-display text-sm font-bold">
            Clips Preview ({clips.length})
          </h3>
          <p className="text-[11px] opacity-70 truncate">
            {jobDetail?.video_title || "Studio Project"}
          </p>
        </div>
      </div>

      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl btn-primary-gradient text-xs font-bold shadow-xl">
          {toast}
        </div>
      )}

      {/* Clips Feed */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 pb-16">
        {clips.length === 0 ? (
          <div className="p-8 rounded-3xl card-gradient text-center text-xs opacity-70">
            Is project mein koi clips nahi bachi hain.
          </div>
        ) : (
          clips.map((clip) => (
            <div key={clip.id} className="rounded-3xl card-gradient overflow-hidden shadow-xl">
              <div className="px-4 py-3 flex items-center justify-between border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full btn-primary-gradient text-xs font-bold">
                    Reel #{clip.clip_index}
                  </span>
                  <span className="text-xs font-semibold">
                    Viral {clip.viral_score}/100
                  </span>
                  <span className="text-[11px] opacity-60">{Math.round(clip.duration_sec)}s</span>
                </div>
                <button
                  onClick={() => handleDelete(clip.id)}
                  className="px-2.5 py-1 rounded-xl btn-secondary-gradient text-xs font-semibold flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>

              {/* Vertical Video Preview */}
              <div className="bg-[#00072D] flex justify-center">
                <video
                  key={clip.updated_at}
                  src={fullMediaUrl(clip.video_url)}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full max-w-[270px] aspect-[9/16] bg-[#00072D]"
                />
              </div>

              <div className="p-4 space-y-3">
                {clip.viral_reason && (
                  <div className="text-[11px] opacity-75 italic">
                    AI Viral Pick: {clip.viral_reason}
                  </div>
                )}

                {/* Captions shown right below the reel (with Regenerate button!) */}
                {clip.captions_generated === 1 ? (
                  <div className="p-3 rounded-2xl input-surface space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-display font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" /> AI Captions &amp; Tags
                      </span>
                      <button
                        onClick={() => handleRegenerateCaption(clip.id)}
                        disabled={busyId === clip.id}
                        className="px-2.5 py-1 rounded-xl btn-primary-gradient text-[11px] font-bold flex items-center gap-1"
                      >
                        {busyId === clip.id ? (
                          <ZynxLoader sizeClass="w-3.5 h-3.5" />
                        ) : (
                          <RefreshCw className="w-3 h-3" />
                        )}
                        Regenerate
                      </button>
                    </div>

                    <div>
                      <label className="text-[10px] opacity-65 block mb-0.5">YouTube Title</label>
                      <input
                        value={clip.youtube_title}
                        onChange={(e) => updateClipLocal(clip.id, { youtube_title: e.target.value })}
                        className="w-full input-surface rounded-xl px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] opacity-65 block mb-0.5">Instagram Caption</label>
                      <textarea
                        rows={2}
                        value={clip.instagram_caption}
                        onChange={(e) => updateClipLocal(clip.id, { instagram_caption: e.target.value })}
                        className="w-full input-surface rounded-xl px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] opacity-65 block mb-0.5">
                        YouTube Description (includes your IG links)
                      </label>
                      <textarea
                        rows={2}
                        value={clip.youtube_description}
                        onChange={(e) => updateClipLocal(clip.id, { youtube_description: e.target.value })}
                        className="w-full input-surface rounded-xl px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] opacity-65 block mb-0.5">Hashtags</label>
                      <input
                        value={clip.hashtags}
                        onChange={(e) => updateClipLocal(clip.id, { hashtags: e.target.value })}
                        className="w-full input-surface rounded-xl px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      onClick={() => handleSaveText(clip)}
                      disabled={busyId === clip.id}
                      className="w-full py-2 rounded-xl btn-secondary-gradient text-xs font-bold"
                    >
                      Save Caption Edits
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl input-surface text-[11px] opacity-70 flex items-center justify-between">
                    <span>Captions abhi generate nahi hue hain.</span>
                    <button
                      onClick={() => handleRegenerateCaption(clip.id)}
                      disabled={busyId === clip.id}
                      className="px-2.5 py-1 rounded-lg btn-primary-gradient font-bold text-[11px]"
                    >
                      {busyId === clip.id ? "Generating..." : "Generate This"}
                    </button>
                  </div>
                )}

                {/* Visual Override Accordion */}
                <button
                  onClick={() => setOpenStyleId(openStyleId === clip.id ? null : clip.id)}
                  className="w-full py-2 px-3 rounded-xl input-surface text-xs flex items-center justify-between"
                >
                  <span className="flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5" /> Change Logo Position / Caption / Layout
                  </span>
                  <span className="text-[11px] font-bold">
                    {openStyleId === clip.id ? "Close" : "Edit"}
                  </span>
                </button>

                {openStyleId === clip.id && (
                  <div className="p-3 rounded-2xl input-surface space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] opacity-65">Layout</label>
                        <select
                          value={clip.layout}
                          onChange={(e) => updateClipLocal(clip.id, { layout: e.target.value })}
                          className="w-full input-surface rounded-lg px-2 py-1.5 text-xs"
                        >
                          <option value="blur_bg">9:16 Blur BG</option>
                          <option value="split_facecam">Split Facecam</option>
                          <option value="center_crop">Center Crop</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] opacity-65">Caption Style</label>
                        <select
                          value={clip.caption_style}
                          onChange={(e) => updateClipLocal(clip.id, { caption_style: e.target.value })}
                          className="w-full input-surface rounded-lg px-2 py-1.5 text-xs"
                        >
                          {(settings?.available_caption_styles || []).map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] opacity-65">Logo Position</label>
                        <select
                          value={clip.logo_position}
                          onChange={(e) => updateClipLocal(clip.id, { logo_position: e.target.value })}
                          className="w-full input-surface rounded-lg px-2 py-1.5 text-xs"
                        >
                          {(settings?.available_logo_positions || ["top_right", "off"]).map((p) => (
                            <option key={p} value={p}>
                              {p.replace("_", " ").toUpperCase()}
                            </option>
                          ))}
                        </select>
                      </div>
                      {clip.layout === "split_facecam" && (
                        <div>
                          <label className="text-[10px] opacity-65">Facecam</label>
                          <select
                            value={clip.facecam_corner}
                            onChange={(e) => updateClipLocal(clip.id, { facecam_corner: e.target.value })}
                            className="w-full input-surface rounded-lg px-2 py-1.5 text-xs"
                          >
                            <option value="top_left">Top Left</option>
                            <option value="top_right">Top Right</option>
                            <option value="bottom_left">Bottom Left</option>
                            <option value="bottom_right">Bottom Right</option>
                          </select>
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => handleRerender(clip)}
                      disabled={busyId === clip.id}
                      className="w-full py-2 rounded-xl btn-primary-gradient text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busyId === clip.id ? "animate-spin" : ""}`} />
                      Apply &amp; Re-render Clip
                    </button>
                  </div>
                )}

                {/* Published Status */}
                {(clip.youtube_status || clip.instagram_status) && (
                  <div className="p-2.5 rounded-xl input-surface text-[11px] space-y-1">
                    {clip.instagram_status && (
                      <div className="flex items-center gap-1.5">
                        <Instagram className="w-3.5 h-3.5" /> Instagram: {clip.instagram_status}
                        {clip.instagram_status === "posted" && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </div>
                    )}
                    {clip.youtube_status && (
                      <div className="flex items-center gap-1.5">
                        <Youtube className="w-3.5 h-3.5" /> YouTube: {clip.youtube_status}
                        {clip.youtube_status.startsWith("posted") && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
