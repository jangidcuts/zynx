import React, { useEffect, useState } from "react";
import {
  Check,
  Trash2,
  Send,
  RefreshCw,
  Sliders,
  Loader2,
  Youtube,
  Instagram,
  CheckCheck,
} from "lucide-react";
import { apiFetch, fullMediaUrl } from "../api";

export default function PreviewTab({ selectedJobId, onSelectJobId, settings }) {
  const [jobs, setJobs] = useState([]);
  const [jobDetail, setJobDetail] = useState(null);
  const [clips, setClips] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyClipId, setBusyClipId] = useState(null);
  const [postingAll, setPostingAll] = useState(false);
  const [openEditorId, setOpenEditorId] = useState(null);
  const [toast, setToast] = useState("");

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadJobsAndDetail = async () => {
    try {
      const list = await apiFetch("/api/jobs");
      const jList = (list.jobs || []).filter((j) => j.clip_count > 0);
      setJobs(jList);
      const targetId = selectedJobId || (jList[0] ? jList[0].id : null);
      if (targetId && targetId !== selectedJobId) onSelectJobId(targetId);
      if (targetId) {
        const d = await apiFetch(`/api/jobs/${targetId}`);
        setJobDetail(d.job);
        setClips(d.clips || []);
      } else {
        setJobDetail(null);
        setClips([]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    setLoading(true);
    loadJobsAndDetail().finally(() => setLoading(false));
  }, [selectedJobId]);

  useEffect(() => {
    if (jobDetail?.status === "posting") {
      const t = setInterval(loadJobsAndDetail, 3000);
      return () => clearInterval(t);
    }
  }, [jobDetail?.status]);

  const updateLocalClip = (id, patch) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleSaveText = async (clip) => {
    setBusyClipId(clip.id);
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
      showToast("Caption & title saved!");
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusyClipId(null);
    }
  };

  const handleRerender = async (clip) => {
    setBusyClipId(clip.id);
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
      await loadJobsAndDetail();
      showToast("Clip re-rendered with new style!");
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusyClipId(null);
    }
  };

  const handleApproveToggle = async (clip) => {
    const nextStatus = clip.status === "approved" ? "ready" : "approved";
    try {
      await apiFetch(`/api/clips/${clip.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      updateLocalClip(clip.id, { status: nextStatus });
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleDeleteClip = async (clipId) => {
    try {
      await apiFetch(`/api/clips/${clipId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "deleted" }),
      });
      setClips((prev) => prev.filter((c) => c.id !== clipId));
      showToast("Clip removed.");
    } catch (err) {
      showToast(err.message);
    }
  };

  const handlePostOne = async (clipId) => {
    setBusyClipId(clipId);
    try {
      const res = await apiFetch(`/api/clips/${clipId}/post`, { method: "POST" });
      await loadJobsAndDetail();
      showToast(res.status === "posted" ? "Posted successfully!" : `Post failed: ${res.error}`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusyClipId(null);
    }
  };

  const handlePostAll = async () => {
    if (!jobDetail) return;
    setPostingAll(true);
    try {
      await apiFetch(`/api/jobs/${jobDetail.id}/post-approved`, { method: "POST" });
      showToast("Posting all clips to connected platforms...");
      await loadJobsAndDetail();
    } catch (err) {
      showToast(err.message);
    } finally {
      setPostingAll(false);
    }
  };

  if (loading && clips.length === 0) {
    return (
      <div className="py-20 flex flex-col items-center text-[#DDE2F6]/65 text-sm gap-2">
        <Loader2 className="w-6 h-6 animate-spin text-[#DDE2F6]" />
        Loading clips...
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#123499] border border-[#DDE2F6]/30 text-[#DDE2F6] text-xs font-bold shadow-xl">
          {toast}
        </div>
      )}

      {jobs.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {jobs.map((j) => (
            <button
              key={j.id}
              onClick={() => onSelectJobId(j.id)}
              className={`shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold border max-w-[200px] truncate ${
                jobDetail?.id === j.id
                  ? "bg-[#123499] border-[#DDE2F6]/30 text-[#DDE2F6]"
                  : "bg-[#051650] border-[#0A2472] text-[#DDE2F6]/60"
              }`}
            >
              #{j.id} {j.video_title || "YouTube Video"}
            </button>
          ))}
        </div>
      )}

      {!jobDetail || clips.length === 0 ? (
        <div className="p-8 rounded-3xl bg-[#051650] border border-[#0A2472] text-center space-y-2">
          <div className="font-display text-sm font-semibold text-[#DDE2F6]">
            Abhi koi generated clips nahi hain
          </div>
          <p className="text-xs text-[#DDE2F6]/65">
            Studio tab mein YouTube link daalein — clips ready hote hi yahan preview dikhega.
          </p>
        </div>
      ) : (
        <>
          <div className="p-4 rounded-2xl bg-[#051650] border border-[#123499] flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[#DDE2F6]">
                {clips.length} Clips Ready • {jobDetail.status_message}
              </div>
              <div className="text-[11px] text-[#DDE2F6]/70">
                Pasand na aane wali clip Delete karo, phir 1 tap mein sab post karo.
              </div>
            </div>
            <button
              onClick={handlePostAll}
              disabled={postingAll || jobDetail.status === "posting"}
              className="shrink-0 px-4 py-2.5 rounded-xl bg-[#DDE2F6] text-[#00072D] font-display font-bold text-xs flex items-center gap-1.5 shadow-lg disabled:opacity-60"
            >
              <CheckCheck className="w-4 h-4" />
              {jobDetail.status === "posting" ? "Posting..." : "Approve & Post All"}
            </button>
          </div>

          <div className="space-y-5">
            {clips.map((clip) => (
              <div
                key={clip.id}
                className="rounded-3xl bg-[#051650] border border-[#0A2472] overflow-hidden shadow-xl"
              >
                <div className="px-4 py-3 flex items-center justify-between border-b border-[#0A2472]">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#123499] text-[#DDE2F6] text-xs font-bold">
                      Clip #{clip.clip_index}
                    </span>
                    <span className="text-xs text-[#DDE2F6] font-semibold">
                      Viral {clip.viral_score}/100
                    </span>
                    <span className="text-[11px] text-[#DDE2F6]/55">
                      {Math.round(clip.duration_sec)}s
                    </span>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#0A2472] text-[#DDE2F6]">
                    {clip.status.toUpperCase()}
                  </span>
                </div>

                <div className="bg-[#00072D] flex justify-center">
                  <video
                    key={clip.updated_at}
                    src={fullMediaUrl(clip.video_url)}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-w-[280px] aspect-[9/16] bg-[#00072D]"
                  />
                </div>

                <div className="p-4 space-y-3">
                  {clip.viral_reason && (
                    <div className="text-[11px] text-[#DDE2F6]/70 italic">
                      AI Hook: {clip.viral_reason}
                    </div>
                  )}

                  <div className="space-y-2">
                    <div>
                      <label className="text-[11px] text-[#DDE2F6]/65 block mb-1">YouTube Title</label>
                      <input
                        value={clip.youtube_title}
                        onChange={(e) => updateLocalClip(clip.id, { youtube_title: e.target.value })}
                        className="w-full bg-[#00072D] border border-[#0A2472] rounded-xl px-3 py-2 text-xs text-[#DDE2F6]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#DDE2F6]/65 block mb-1">Instagram Caption</label>
                      <textarea
                        rows={2}
                        value={clip.instagram_caption}
                        onChange={(e) => updateLocalClip(clip.id, { instagram_caption: e.target.value })}
                        className="w-full bg-[#00072D] border border-[#0A2472] rounded-xl px-3 py-2 text-xs text-[#DDE2F6]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#DDE2F6]/65 block mb-1">Hashtags</label>
                      <input
                        value={clip.hashtags}
                        onChange={(e) => updateLocalClip(clip.id, { hashtags: e.target.value })}
                        className="w-full bg-[#00072D] border border-[#0A2472] rounded-xl px-3 py-2 text-xs text-[#DDE2F6]/85"
                      />
                    </div>
                  </div>

                  <button
                    onClick={() => setOpenEditorId(openEditorId === clip.id ? null : clip.id)}
                    className="w-full py-2 px-3 rounded-xl bg-[#00072D] border border-[#0A2472] text-xs text-[#DDE2F6]/85 flex items-center justify-between"
                  >
                    <span className="flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-[#DDE2F6]" />
                      Change Logo Position / Caption Style / Layout
                    </span>
                    <span className="text-[11px] font-semibold text-[#DDE2F6]">
                      {openEditorId === clip.id ? "Close" : "Edit"}
                    </span>
                  </button>

                  {openEditorId === clip.id && (
                    <div className="p-3 rounded-2xl bg-[#00072D] border border-[#0A2472] space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-[#DDE2F6]/65">Layout</label>
                          <select
                            value={clip.layout}
                            onChange={(e) => updateLocalClip(clip.id, { layout: e.target.value })}
                            className="w-full bg-[#051650] border border-[#0A2472] rounded-lg px-2 py-1.5 text-xs text-[#DDE2F6]"
                          >
                            <option value="blur_bg">9:16 Blur BG</option>
                            <option value="split_facecam">Split Facecam</option>
                            <option value="center_crop">Center Crop</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] text-[#DDE2F6]/65">Caption Style</label>
                          <select
                            value={clip.caption_style}
                            onChange={(e) => updateLocalClip(clip.id, { caption_style: e.target.value })}
                            className="w-full bg-[#051650] border border-[#0A2472] rounded-lg px-2 py-1.5 text-xs text-[#DDE2F6]"
                          >
                            {(settings?.available_caption_styles || []).map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] text-[#DDE2F6]/65">Logo Position</label>
                          <select
                            value={clip.logo_position}
                            onChange={(e) => updateLocalClip(clip.id, { logo_position: e.target.value })}
                            className="w-full bg-[#051650] border border-[#0A2472] rounded-lg px-2 py-1.5 text-xs text-[#DDE2F6]"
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
                            <label className="text-[10px] text-[#DDE2F6]/65">Facecam</label>
                            <select
                              value={clip.facecam_corner}
                              onChange={(e) => updateLocalClip(clip.id, { facecam_corner: e.target.value })}
                              className="w-full bg-[#051650] border border-[#0A2472] rounded-lg px-2 py-1.5 text-xs text-[#DDE2F6]"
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
                        disabled={busyClipId === clip.id}
                        className="w-full py-2 rounded-xl bg-[#123499] text-[#DDE2F6] text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busyClipId === clip.id ? "animate-spin" : ""}`} />
                        Apply &amp; Re-render Clip
                      </button>
                    </div>
                  )}

                  {(clip.youtube_status || clip.instagram_status || clip.post_error) && (
                    <div className="p-2.5 rounded-xl bg-[#00072D] border border-[#0A2472] space-y-1 text-[11px]">
                      {clip.youtube_status && (
                        <div className="flex items-center gap-1.5 text-[#DDE2F6]">
                          <Youtube className="w-3.5 h-3.5" /> YouTube: {clip.youtube_status}
                        </div>
                      )}
                      {clip.instagram_status && (
                        <div className="flex items-center gap-1.5 text-[#DDE2F6]">
                          <Instagram className="w-3.5 h-3.5" /> Instagram: {clip.instagram_status}
                        </div>
                      )}
                      {clip.post_error && <div className="text-[#DDE2F6]/85">{clip.post_error}</div>}
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-2 pt-1">
                    <button
                      onClick={() => handleSaveText(clip)}
                      disabled={busyClipId === clip.id}
                      className="py-2 rounded-xl bg-[#0A2472] text-[#DDE2F6] text-xs font-semibold"
                    >
                      Save Text
                    </button>
                    <button
                      onClick={() => handleApproveToggle(clip)}
                      className={`py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 ${
                        clip.status === "approved"
                          ? "bg-[#DDE2F6] text-[#00072D]"
                          : "bg-[#0A2472] text-[#DDE2F6]"
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" /> {clip.status === "approved" ? "Approved" : "Approve"}
                    </button>
                    <button
                      onClick={() => handlePostOne(clip.id)}
                      disabled={busyClipId === clip.id}
                      className="py-2 rounded-xl bg-[#123499] text-[#DDE2F6] text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" /> Post
                    </button>
                    <button
                      onClick={() => handleDeleteClip(clip.id)}
                      className="py-2 rounded-xl bg-[#00072D] border border-[#0A2472] text-[#DDE2F6]/70 text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Del
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
