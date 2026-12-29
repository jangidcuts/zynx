import React, { useEffect, useState } from "react";
import {
  Link2,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Play,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Youtube,
  Instagram,
  Send,
  FileText,
  Clock,
  HardDrive,
} from "lucide-react";
import { apiFetch } from "../api";
import { ZynxLoader } from "./ZynxLogo";
import PreviewModal from "./PreviewModal";

export default function StudioTab({
  settings,
  activeJobId,
  onSelectJobId,
  onGoSettings,
}) {
  const [url, setUrl] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [videoInfo, setVideoInfo] = useState(null);

  const [count, setCount] = useState(settings?.default_clip_count || 10);
  const [minDur, setMinDur] = useState(settings?.default_min_duration || 30);
  const [maxDur, setMaxDur] = useState(settings?.default_max_duration || 60);
  const [showCustom, setShowCustom] = useState(false);

  const [layout, setLayout] = useState(settings?.default_layout || "blur_bg");
  const [facecamCorner, setFacecamCorner] = useState(settings?.default_facecam_corner || "top_left");
  const [captionStyle, setCaptionStyle] = useState(settings?.default_caption_style || "bold_yellow");
  const [logoPos, setLogoPos] = useState(settings?.default_logo_position || "top_right");

  const [jobs, setJobs] = useState([]);
  const [currentJob, setCurrentJob] = useState(null);
  const [currentClips, setCurrentClips] = useState([]);
  const [showPreviewModal, setShowPreviewModal] = useState(false);

  const [platforms, setPlatforms] = useState(["instagram", "youtube"]);
  const [submitting, setSubmitting] = useState(false);
  const [statusBanner, setStatusBanner] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (settings) {
      setCount(settings.default_clip_count || 10);
      setMinDur(settings.default_min_duration || 30);
      setMaxDur(settings.default_max_duration || 60);
      setLayout(settings.default_layout || "blur_bg");
      setFacecamCorner(settings.default_facecam_corner || "top_left");
      setCaptionStyle(settings.default_caption_style || "bold_yellow");
      setLogoPos(settings.default_logo_position || "top_right");
    }
  }, [settings]);

  const loadJobs = async () => {
    try {
      const data = await apiFetch("/api/jobs");
      const list = (data.jobs || []).filter((j) => j.source_type === "youtube");
      setJobs(list);

      const targetId =
        activeJobId ||
        (list.find((j) => j.studio_stage !== "published") || list[0])?.id ||
        null;

      if (targetId && targetId !== activeJobId) {
        onSelectJobId(targetId);
      }
      if (targetId) {
        const d = await apiFetch(`/api/jobs/${targetId}`);
        setCurrentJob(d.job);
        setCurrentClips(d.clips || []);
      } else {
        setCurrentJob(null);
        setCurrentClips([]);
      }
    } catch {
      // ignore poll error
    }
  };

  useEffect(() => {
    loadJobs();
    const timer = setInterval(loadJobs, 3000);
    return () => clearInterval(timer);
  }, [activeJobId]);

  const handleInspectLink = async () => {
    if (!url.trim()) return;
    setError("");
    setInspecting(true);
    setVideoInfo(null);
    try {
      const info = await apiFetch("/api/jobs/inspect", {
        method: "POST",
        body: JSON.stringify({ youtube_url: url.trim() }),
      });
      setVideoInfo(info);
    } catch (err) {
      setError(err.message);
    } finally {
      setInspecting(false);
    }
  };

  const handleStartClips = async (e) => {
    e.preventDefault();
    setError("");
    if (!url.trim()) {
      setError("Please paste a YouTube video or livestream link.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch("/api/jobs", {
        method: "POST",
        body: JSON.stringify({
          youtube_url: url.trim(),
          requested_count: Number(count),
          min_duration: Number(minDur),
          max_duration: Number(maxDur),
          layout,
          facecam_corner: facecamCorner,
          caption_style: captionStyle,
          logo_position: logoPos,
          auto_post: false,
        }),
      });
      setUrl("");
      setVideoInfo(null);
      setStatusBanner("AI Clipping Started! Watch live progress below.");
      setTimeout(() => setStatusBanner(""), 4500);
      onSelectJobId(res.job_id);
      await loadJobs();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateCaptions = async () => {
    if (!currentJob) return;
    setError("");
    try {
      await apiFetch(`/api/jobs/${currentJob.id}/generate-captions`, { method: "POST" });
      await loadJobs();
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePublishSelected = async () => {
    if (!currentJob) return;
    if (platforms.length === 0) {
      setError("Please select at least one platform (Instagram or YouTube).");
      return;
    }
    setError("");
    try {
      await apiFetch(`/api/jobs/${currentJob.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ platforms }),
      });
      await loadJobs();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteJob = async (jobId) => {
    await apiFetch(`/api/jobs/${jobId}`, { method: "DELETE" });
    if (activeJobId === jobId) onSelectJobId(null);
    await loadJobs();
  };

  const togglePlatform = (p) => {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const publishedJobs = jobs.filter((j) => j.studio_stage === "published");
  const isJobBusy = currentJob && ["queued", "analyzing", "downloading", "rendering", "posting"].includes(currentJob.status);
  const captionsDoneCount = currentClips.filter((c) => c.captions_generated === 1).length;

  return (
    <div className="space-y-4 pb-24 animate-fade-up">
      {!settings?.has_gemini_key && (
        <div className="p-4 rounded-2xl card-gradient flex items-center justify-between gap-3">
          <div className="text-xs opacity-85">
            <span className="font-display font-bold block">Gemini AI Key Not Configured</span>
            Ask the Admin to add the shared Gemini API key in the Owner Admin Panel.
          </div>
          <button
            onClick={onGoSettings}
            className="shrink-0 px-3 py-2 rounded-xl btn-primary-gradient font-bold text-xs"
          >
            Settings
          </button>
        </div>
      )}

      {/* TOP OF STUDIO: Paste YouTube Link & Inspect */}
      <form onSubmit={handleStartClips} className="p-4 rounded-3xl card-gradient space-y-3.5 shadow-xl">
        <h2 className="font-display text-base font-bold">
          Studio — Link to Viral Reels
        </h2>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-55" />
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setVideoInfo(null);
              }}
              placeholder="Paste YouTube video / live link..."
              className="w-full input-surface rounded-2xl pl-9 pr-3 py-2.5 text-xs focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleInspectLink}
            disabled={inspecting || !url.trim()}
            className="px-3.5 py-2 rounded-2xl btn-secondary-gradient text-xs font-bold shrink-0 flex items-center gap-1"
          >
            {inspecting ? <ZynxLoader sizeClass="w-4 h-4" /> : "Check Info"}
          </button>
        </div>

        {videoInfo && (
          <div className="p-3 rounded-2xl input-surface flex gap-3 items-center animate-fade-up">
            {videoInfo.thumbnail && (
              <img
                src={videoInfo.thumbnail}
                alt=""
                className="w-20 h-12 object-cover rounded-xl shrink-0"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-bold truncate">{videoInfo.title}</div>
              <div className="flex flex-wrap gap-2 text-[10px] opacity-75">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {videoInfo.duration_label}
                </span>
                <span className="flex items-center gap-1">
                  <HardDrive className="w-3 h-3" /> ~{videoInfo.size_mb} MB
                </span>
                <span>{videoInfo.is_live ? "LIVE" : videoInfo.was_live ? "Livestream VOD" : "Video"}</span>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="opacity-75">Reels Quantity</span>
            <span className="font-bold">{count} Viral Clips</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {[5, 10, 15, 20, 25].map((n) => (
              <button
                type="button"
                key={n}
                onClick={() => setCount(n)}
                className={`py-2 rounded-xl text-xs font-bold transition ${
                  Number(count) === n ? "btn-primary-gradient" : "btn-secondary-gradient opacity-75"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCustom((v) => !v)}
          className="w-full flex items-center justify-between text-xs opacity-75 py-1"
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5" /> Customize Layout / Captions / Logo
          </span>
          {showCustom ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showCustom && (
          <div className="p-3 rounded-2xl input-surface grid grid-cols-2 gap-2">
            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value)}
              className="input-surface rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="blur_bg">9:16 Blur BG</option>
              <option value="split_facecam">Split Facecam</option>
              <option value="center_crop">Center Crop</option>
            </select>
            <select
              value={captionStyle}
              onChange={(e) => setCaptionStyle(e.target.value)}
              className="input-surface rounded-xl px-2.5 py-2 text-xs"
            >
              {(settings?.available_caption_styles || []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
            <select
              value={logoPos}
              onChange={(e) => setLogoPos(e.target.value)}
              className="input-surface rounded-xl px-2.5 py-2 text-xs"
            >
              {(settings?.available_logo_positions || ["top_right", "off"]).map((p) => (
                <option key={p} value={p}>
                  Logo: {p.replace("_", " ").toUpperCase()}
                </option>
              ))}
            </select>
            {layout === "split_facecam" && (
              <select
                value={facecamCorner}
                onChange={(e) => setFacecamCorner(e.target.value)}
                className="input-surface rounded-xl px-2.5 py-2 text-xs"
              >
                <option value="top_left">Cam: Top Left</option>
                <option value="top_right">Cam: Top Right</option>
                <option value="bottom_left">Cam: Bot Left</option>
                <option value="bottom_right">Cam: Bot Right</option>
              </select>
            )}
          </div>
        )}

        {statusBanner && <div className="p-2.5 rounded-xl input-surface text-xs font-semibold">{statusBanner}</div>}
        {error && <div className="p-3 rounded-xl error-banner text-xs font-semibold">{error}</div>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3.5 rounded-2xl btn-primary-gradient font-display font-bold text-xs flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
        >
          {submitting && <ZynxLoader sizeClass="w-4 h-4" />}
          {submitting ? "Starting Background AI..." : "Done — Start AI & Make Clips"}
        </button>
      </form>

      {/* Active / Draft Switcher */}
      {jobs.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {jobs.slice(0, 8).map((j) => (
            <button
              key={j.id}
              onClick={() => onSelectJobId(j.id)}
              className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold max-w-[180px] truncate ${
                currentJob?.id === j.id ? "btn-primary-gradient" : "btn-secondary-gradient opacity-75"
              }`}
            >
              #{j.id} {j.video_title || "Draft"}
            </button>
          ))}
        </div>
      )}

      {/* Active Studio Project Workspace */}
      {currentJob && (
        <div className="p-4 rounded-3xl card-gradient space-y-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] opacity-65">
                Project #{currentJob.id} • {currentJob.requested_count} clips
              </div>
              <div className="text-sm font-bold truncate">
                {currentJob.video_title || currentJob.youtube_url}
              </div>
            </div>
            <button
              onClick={() => handleDeleteJob(currentJob.id)}
              className="p-1.5 opacity-60 hover:opacity-100"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 rounded-2xl input-surface space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold gap-2">
              <span className="flex items-center gap-2">
                {isJobBusy ? (
                  <ZynxLoader sizeClass="w-4 h-4" />
                ) : currentJob.status === "failed" ? (
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>{currentJob.status_message}</span>
              </span>
              <span className="shrink-0 font-bold">{currentJob.progress_pct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#00072D]/40 overflow-hidden">
              <div
                className="h-full btn-primary-gradient transition-all duration-500"
                style={{ width: `${currentJob.progress_pct || 5}%` }}
              />
            </div>
          </div>

          {currentJob.status === "failed" && (
            <div className="p-3 rounded-xl error-banner text-xs font-semibold flex gap-2 items-start">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>Clips could not be made from this link.</p>
                <p className="font-normal opacity-90">
                  {currentJob.error_message || currentJob.status_message || "Unknown error. Try again."}
                </p>
              </div>
            </div>
          )}
          {currentJob.status === "ready" && currentClips.length === 0 && (
            <div className="p-3 rounded-xl error-banner text-xs font-semibold flex gap-2 items-start">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>No clips were found for this video. Try a longer video or change the clip count and length, then try again.</p>
            </div>
          )}

          {currentClips.length > 0 && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => setShowPreviewModal(true)}
                  className="py-3 px-3 rounded-2xl btn-secondary-gradient font-display font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Play className="w-4 h-4" /> View Preview ({currentClips.length})
                </button>

                <button
                  onClick={handleGenerateCaptions}
                  disabled={isJobBusy}
                  className="py-3 px-3 rounded-2xl btn-primary-gradient font-display font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {currentJob.status === "analyzing" ? (
                    <ZynxLoader sizeClass="w-4 h-4" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                  {captionsDoneCount === currentClips.length
                    ? "Regen All Captions"
                    : "Generate Captions"}
                </button>
              </div>

              <div className="text-[11px] opacity-75 text-center">
                Captions ready: <b>{captionsDoneCount}/{currentClips.length}</b> reels
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-3">
                <div className="text-xs font-display font-bold">
                  Publish Reels ({currentClips.length} clips)
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => togglePlatform("instagram")}
                    className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                      platforms.includes("instagram")
                        ? "btn-primary-gradient"
                        : "btn-secondary-gradient opacity-60"
                    }`}
                  >
                    <Instagram className="w-4 h-4" /> Instagram
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePlatform("youtube")}
                    className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                      platforms.includes("youtube")
                        ? "btn-primary-gradient"
                        : "btn-secondary-gradient opacity-60"
                    }`}
                  >
                    <Youtube className="w-4 h-4" /> YouTube
                  </button>
                </div>

                {(currentJob.ig_count > 0 || currentJob.yt_count > 0) && (
                  <div className="p-2.5 rounded-xl input-surface flex justify-around text-xs font-semibold">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      IG: {currentJob.ig_count}/{currentClips.length}
                    </span>
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      YT: {currentJob.yt_count}/{currentClips.length}
                    </span>
                  </div>
                )}

                <button
                  onClick={handlePublishSelected}
                  disabled={isJobBusy}
                  className="w-full py-3.5 rounded-2xl btn-contrast-gradient font-display font-bold text-xs flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
                >
                  {currentJob.status === "posting" ? (
                    <ZynxLoader sizeClass="w-4 h-4" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {currentJob.status === "posting"
                    ? currentJob.status_message
                    : `Publish to ${platforms.join(" & ").toUpperCase()}`}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* BOTTOM OF STUDIO: Published History Feed (scrolls down below Studio workspace) */}
      {publishedJobs.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <div className="text-xs font-display font-bold uppercase tracking-wider opacity-70 px-1">
            Published History ({publishedJobs.length})
          </div>
          {publishedJobs.map((pub) => (
            <div key={pub.id} className="p-3.5 rounded-2xl card-gradient space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] opacity-65">
                  {new Date(pub.updated_at).toLocaleDateString()}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">
                  <CheckCircle2 className="w-3 h-3" /> Published
                </span>
              </div>
              <div className="text-xs font-bold truncate">{pub.video_title}</div>
              <div className="text-[11px] opacity-75">
                Instagram: <b>{pub.ig_count}</b> reels • YouTube: <b>{pub.yt_count}</b> shorts
              </div>
            </div>
          ))}
        </div>
      )}

      {showPreviewModal && (
        <PreviewModal
          jobDetail={currentJob}
          clips={currentClips}
          settings={settings}
          onClose={() => setShowPreviewModal(false)}
          onRefresh={loadJobs}
          onClipsChange={setCurrentClips}
        />
      )}
    </div>
  );
}
