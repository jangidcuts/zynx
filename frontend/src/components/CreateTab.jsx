import React, { useEffect, useState } from "react";
import {
  UploadCloud,
  Send,
  RefreshCw,
  Instagram,
  Youtube,
  CheckCircle2,
  Film,
} from "lucide-react";
import { apiFetch, fullMediaUrl } from "../api";
import { ZynxLoader } from "./ZynxLogo";

export default function CreateTab({ settings }) {
  const [videoFile, setVideoFile] = useState(null);
  const [title, setTitle] = useState("");
  const [formatVertical, setFormatVertical] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [manualJobs, setManualJobs] = useState([]);
  const [jobId, setJobId] = useState(null);
  const [job, setJob] = useState(null);
  const [clip, setClip] = useState(null);
  const [platforms, setPlatforms] = useState(["instagram", "youtube"]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const loadManualJobs = async (preferredId = null) => {
    try {
      const data = await apiFetch("/api/jobs");
      const list = (data.jobs || []).filter((j) => j.source_type === "manual");
      setManualJobs(list);
      const targetId = preferredId || jobId || list[0]?.id || null;
      if (targetId && targetId !== jobId) {
        setJobId(targetId);
      }
    } catch {
      // ignore
    }
  };

  const pollJob = async (id) => {
    try {
      const res = await apiFetch(`/api/jobs/${id}`);
      setJob(res.job);
      setClip((res.clips && res.clips[0]) || null);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadManualJobs();
  }, []);

  useEffect(() => {
    if (!jobId) return;
    pollJob(jobId);
    const t = setInterval(() => {
      pollJob(jobId);
      loadManualJobs(jobId);
    }, 2500);
    return () => clearInterval(t);
  }, [jobId]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!videoFile) {
      setMsg("Please select a video from your device first.");
      return;
    }
    setMsg("");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("video", videoFile);
      form.append("title", title.trim() || videoFile.name.replace(/\.[^.]+$/, ""));
      form.append("format_vertical", String(formatVertical));
      form.append("layout", settings?.default_layout || "blur_bg");
      form.append("logo_position", settings?.default_logo_position || "top_right");

      const res = await apiFetch("/api/jobs/manual-upload", { method: "POST", body: form });
      setJobId(res.job_id);
      setVideoFile(null);
      setTitle("");
      setMsg("Video uploaded! AI is processing in the background — you can switch tabs freely.");
      await loadManualJobs(res.job_id);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleRegenerateCaption = async () => {
    if (!clip) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/clips/${clip.id}/regenerate-caption`, { method: "POST" });
      setClip((prev) => ({ ...prev, ...res.clip }));
      setMsg("New caption & hashtags generated!");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndPublish = async () => {
    if (!clip || !jobId) return;
    if (platforms.length === 0) {
      setMsg("Please select at least one platform.");
      return;
    }
    setBusy(true);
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
      await apiFetch(`/api/jobs/${jobId}/publish`, {
        method: "POST",
        body: JSON.stringify({ platforms }),
      });
      setMsg("Publishing started! Live status will appear below.");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePlatform = (p) => {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pb-24 animate-fade-up items-start">
      <div className="lg:col-span-6 p-5 rounded-3xl card-gradient space-y-4 shadow-xl">
        <div>
          <h2 className="font-display text-base font-bold flex items-center gap-2">
            <Film className="w-4 h-4" /> Create &amp; Upload Single Video
          </h2>
          <p className="text-xs opacity-70 mt-0.5">
            Upload any video from your device — AI will generate captions &amp; hashtags and post directly to Instagram/YouTube.
          </p>
        </div>

        <form onSubmit={handleUpload} className="space-y-3">
          <label className="block p-5 rounded-2xl input-surface border-dashed text-center cursor-pointer space-y-2">
            <UploadCloud className="w-8 h-8 mx-auto opacity-80" />
            <div className="text-xs font-semibold">
              {videoFile ? videoFile.name : "Tap to Choose Video (MP4 / MOV, max 250 MB)"}
            </div>
            <input
              type="file"
              accept="video/*"
              onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
              className="hidden"
            />
          </label>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Video topic / title (Optional — AI will auto-detect)"
            className="w-full input-surface rounded-xl px-3.5 py-2.5 text-xs"
          />

          <div className="flex items-center justify-between p-3 rounded-2xl input-surface">
            <div>
              <div className="text-xs font-semibold">Convert 9:16 + Add My Logo</div>
              <div className="text-[11px] opacity-65">Turn OFF if the video is already in 9:16 Reel/Short format</div>
            </div>
            <button
              type="button"
              onClick={() => setFormatVertical((v) => !v)}
              className={`w-11 h-6 rounded-full relative transition ${
                formatVertical ? "btn-primary-gradient" : "btn-secondary-gradient"
              }`}
            >
              <span
                className={`absolute top-0.5 w-5 h-5 rounded-full bg-[#DDE2F6] transition-all ${
                  formatVertical ? "left-5" : "left-0.5"
                }`}
              />
            </button>
          </div>

          <button
            type="submit"
            disabled={uploading}
            className="w-full py-3.5 rounded-2xl btn-primary-gradient font-display font-bold text-xs flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
          >
            {uploading && <ZynxLoader sizeClass="w-4 h-4" />}
            {uploading ? "Uploading & AI Analyzing..." : "Upload & Generate AI Captions"}
          </button>
        </form>
      </div>

      {msg && (
        <div className="lg:col-span-12 p-3 rounded-2xl card-gradient text-xs font-semibold text-center">{msg}</div>
      )}

      {manualJobs.length > 0 && (
        <div className="lg:col-span-12 flex gap-2 overflow-x-auto no-scrollbar">
          {manualJobs.slice(0, 8).map((mj) => (
            <button
              key={mj.id}
              type="button"
              onClick={() => setJobId(mj.id)}
              className={`shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold transition ${
                mj.id === jobId ? "btn-primary-gradient" : "card-gradient opacity-80"
              }`}
            >
              {mj.video_title || `Upload #${mj.id}`} ({mj.progress_pct}%)
            </button>
          ))}
        </div>
      )}

      {job && (
        <div className="lg:col-span-6 p-4 rounded-3xl card-gradient space-y-3">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>{job.status_message}</span>
            <span>{job.progress_pct}%</span>
          </div>
          <div className="w-full h-2 rounded-full input-surface overflow-hidden">
            <div
              className="h-full btn-primary-gradient transition-all duration-500"
              style={{ width: `${job.progress_pct}%` }}
            />
          </div>

          {clip && (
            <div className="space-y-3 pt-2">
              <div className="rounded-2xl bg-[#00072D] flex justify-center overflow-hidden">
                <video
                  src={fullMediaUrl(clip.video_url)}
                  controls
                  playsInline
                  className="w-full max-w-[260px] aspect-[9/16]"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">AI Captions &amp; Tags</span>
                <button
                  onClick={handleRegenerateCaption}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-xl btn-secondary-gradient text-xs font-semibold flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} /> Regenerate
                </button>
              </div>

              <input
                value={clip.youtube_title}
                onChange={(e) => setClip({ ...clip, youtube_title: e.target.value })}
                placeholder="YouTube Title"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                value={clip.instagram_caption}
                onChange={(e) => setClip({ ...clip, instagram_caption: e.target.value })}
                placeholder="Instagram Caption"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                value={clip.youtube_description}
                onChange={(e) => setClip({ ...clip, youtube_description: e.target.value })}
                placeholder="YouTube Description (with Instagram link)"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={clip.hashtags}
                onChange={(e) => setClip({ ...clip, hashtags: e.target.value })}
                placeholder="Hashtags"
                className="w-full input-surface rounded-xl px-3 py-2 text-xs"
              />

              {/* Platform Selection */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => togglePlatform("instagram")}
                  className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                    platforms.includes("instagram") ? "btn-primary-gradient" : "btn-secondary-gradient opacity-65"
                  }`}
                >
                  <Instagram className="w-4 h-4" /> Instagram
                </button>
                <button
                  type="button"
                  onClick={() => togglePlatform("youtube")}
                  className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                    platforms.includes("youtube") ? "btn-primary-gradient" : "btn-secondary-gradient opacity-65"
                  }`}
                >
                  <Youtube className="w-4 h-4" /> YouTube
                </button>
              </div>

              <button
                onClick={handleSaveAndPublish}
                disabled={busy || job.status === "posting"}
                className="w-full py-3.5 rounded-2xl btn-contrast-gradient font-display font-bold text-xs flex items-center justify-center gap-2 shadow-lg"
              >
                {job.status === "posting" ? (
                  <ZynxLoader sizeClass="w-4 h-4" />
                ) : job.studio_stage === "published" ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {job.studio_stage === "published" ? "Published!" : "Publish Selected Platforms"}
              </button>
            </div>
          )}
        </div>
      )}
      {!job && (
        <div className="hidden lg:flex lg:col-span-6 p-6 rounded-3xl card-gradient flex-col items-center justify-center text-center space-y-2 min-h-[260px] opacity-80">
          <Film className="w-8 h-8 opacity-75" />
          <div className="font-display text-sm font-bold">Live Preview &amp; AI Captions</div>
          <p className="text-xs opacity-70 max-w-xs">
            Upload a video on the left to see live upload progress, 9:16 preview, and AI-generated Instagram/YouTube captions here.
          </p>
        </div>
      )}
    </div>
  );
}
