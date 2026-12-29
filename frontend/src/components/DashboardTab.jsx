import React, { useEffect, useState } from "react";
import {
  Instagram,
  Youtube,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Clock,
  TrendingUp,
} from "lucide-react";
import { apiFetch } from "../api";
import { ZynxLoader } from "./ZynxLogo";

export default function DashboardTab({ onResumeJobInStudio, onGoStudio, onGoCreate, onGoChat }) {
  const [data, setData] = useState(() => {
    try {
      const cached = localStorage.getItem("zynx_cached_dashboard");
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(() => !localStorage.getItem("zynx_cached_dashboard"));

  const loadDashboard = async () => {
    try {
      const res = await apiFetch("/api/dashboard");
      setData(res);
      try {
        localStorage.setItem("zynx_cached_dashboard", JSON.stringify(res));
      } catch {
        // ignore storage quota
      }
    } catch {
      // ignore poll error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    const timer = setInterval(loadDashboard, 4000);
    return () => clearInterval(timer);
  }, []);

  if (loading && !data) {
    return (
      <div className="py-20 flex flex-col items-center gap-3 text-xs opacity-75 animate-fade-up">
        <ZynxLoader sizeClass="w-9 h-9" />
        Loading Dashboard...
      </div>
    );
  }

  return (
    <div className="space-y-4 md:space-y-5 pb-24 animate-fade-up">
      {/* Top Grid on Tablet/PC: Hero Summary + Active Drafts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Hero Summary Card */}
      <div className="lg:col-span-7 p-5 rounded-3xl card-gradient shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium opacity-70">Today&apos;s Automation Pulse</div>
            <h2 className="font-display text-2xl font-extrabold mt-0.5">
              {data?.posted_today ?? 0} Posts Today
            </h2>
          </div>
          <div className="w-11 h-11 rounded-2xl btn-primary-gradient flex items-center justify-center shadow-lg">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        {/* 3 Stat Tiles */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-2xl input-surface space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] opacity-75">
              <Instagram className="w-3.5 h-3.5" /> Instagram
            </div>
            <div className="font-display text-lg font-bold">{data?.ig_posted_today ?? 0}</div>
            <div className="text-[10px] opacity-60">Reels today</div>
          </div>

          <div className="p-3 rounded-2xl input-surface space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] opacity-75">
              <Youtube className="w-3.5 h-3.5" /> YouTube
            </div>
            <div className="font-display text-lg font-bold">{data?.yt_posted_today ?? 0}</div>
            <div className="text-[10px] opacity-60">Shorts today</div>
          </div>

          <div className="p-3 rounded-2xl input-surface space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] opacity-75">
              <AlertCircle className="w-3.5 h-3.5" /> Failed
            </div>
            <div className="font-display text-lg font-bold">{data?.failed_today ?? 0}</div>
            <div className="text-[10px] opacity-60">All-time: {data?.total_posted_all_time ?? 0}</div>
          </div>
        </div>

        {/* Quick Action Shortcuts */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            onClick={onGoStudio}
            className="py-2.5 px-3 rounded-2xl btn-primary-gradient text-xs font-display font-bold flex items-center justify-center shadow-md"
          >
            Open Studio
          </button>
          <button
            onClick={onGoCreate}
            className="py-2.5 px-3 rounded-2xl btn-secondary-gradient text-xs font-display font-bold flex items-center justify-center gap-1.5"
          >
            + Upload Video
          </button>
        </div>
      </div>

      {/* Active / Draft Background Projects */}
      <div className="lg:col-span-5 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-display text-xs font-bold uppercase tracking-wider opacity-70">
            Active &amp; Saved Drafts
          </h3>
          <span className="text-[11px] opacity-60">Auto-saved in cloud</span>
        </div>

        {!data?.active_draft_jobs?.length ? (
          <div className="p-4 rounded-2xl card-gradient text-xs opacity-75 text-center">
            No pending drafts. Paste a YouTube link in Studio to start a new project!
          </div>
        ) : (
          data.active_draft_jobs.map((job) => {
            const busy = ["queued", "analyzing", "downloading", "rendering", "posting"].includes(job.status);
            return (
              <button
                key={job.id}
                onClick={() => onResumeJobInStudio(job.id)}
                className="w-full text-left p-4 rounded-2xl card-gradient space-y-2 hover:opacity-95 transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold truncate flex-1">
                    {job.video_title || job.youtube_url}
                  </div>
                  <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full btn-primary-gradient font-semibold flex items-center gap-1">
                    {busy ? <ZynxLoader sizeClass="w-3.5 h-3.5" /> : <Clock className="w-3 h-3" />}
                    {busy ? `${job.progress_pct}%` : "Resume"}
                  </span>
                </div>
                {busy && (
                  <div className="w-full h-1.5 rounded-full input-surface overflow-hidden">
                    <div
                      className="h-full btn-primary-gradient transition-all duration-500"
                      style={{ width: `${job.progress_pct || 8}%` }}
                    />
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] opacity-75">
                  <span className="truncate">{job.status_message}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </div>
              </button>
            );
          })
        )}
      </div>
      </div>

      {/* Last Published Card */}
      {data?.last_published && (
        <div className="p-4 rounded-2xl card-gradient space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-display font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Last Published Project
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
              Published
            </span>
          </div>
          <div className="text-xs font-semibold truncate">{data.last_published.video_title}</div>
          <div className="text-[11px] opacity-75">
            Instagram: {data.last_published.ig_count} reels • YouTube: {data.last_published.yt_count} shorts
          </div>
        </div>
      )}

      {/* Recent Errors / AI Chat CTA */}
      {data?.recent_errors?.length > 0 && (
        <div className="p-4 rounded-2xl card-gradient space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" /> Recent Posting Alerts
            </span>
            <button onClick={onGoChat} className="text-[11px] underline font-semibold">
              Ask AI Chat
            </button>
          </div>
          {data.recent_errors.map((er) => (
            <div key={er.id} className="text-[11px] opacity-80 p-2 rounded-xl input-surface">
              <b>{er.youtube_title}:</b> {er.post_error}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
