import React, { useEffect, useRef, useState } from "react";
import { App as CapApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import {
  LayoutDashboard,
  MessageSquare,
  PlusCircle,
  Clapperboard,
  Settings,
  Menu,
  User,
} from "lucide-react";

import { apiFetch, getAuthToken, isNativeApp, setAuthToken } from "./api";
import { playStartupAmbientSound } from "./utils/sound";
import ZynxLogo from "./components/ZynxLogo";
import LoginScreen from "./components/LoginScreen";
import DashboardTab from "./components/DashboardTab";
import ChatTab from "./components/ChatTab";
import CreateTab from "./components/CreateTab";
import StudioTab from "./components/StudioTab";
import SettingsTab from "./components/SettingsTab";
import MenuDrawer from "./components/MenuDrawer";
import ProfileSheet from "./components/ProfileSheet";

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem("zynx_cached_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [settings, setSettings] = useState(null);
  const [sessionReady, setSessionReady] = useState(() => Boolean(localStorage.getItem("zynx_cached_user")));
  const [authError, setAuthError] = useState("");

  // Default Home Tab = Dashboard
  const [tab, setTab] = useState("dashboard");
  const visitedTabsRef = useRef(new Set(["dashboard"]));
  const seenTab = (name) => {
    if (name === tab) visitedTabsRef.current.add(name);
    return visitedTabsRef.current.has(name);
  };
  const [activeStudioJobId, setActiveStudioJobId] = useState(null);

  // Dark / Light Theme (default: light, persisted in localStorage, 5-color Midnight Cobalt system)
  const [theme, setTheme] = useState(() => {
    if (!localStorage.getItem("zynx_theme_v2")) {
      localStorage.setItem("zynx_theme_v2", "1");
      localStorage.setItem("zynx_theme", "light");
      return "light";
    }
    return localStorage.getItem("zynx_theme") || "light";
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Startup splash plays strictly ONCE per cold app launch
  const [splashDone, setSplashDone] = useState(false);
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);
  const [cameFromSplash, setCameFromSplash] = useState(true);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      localStorage.setItem("zynx_theme", next);
      return next;
    });
  };

  const loadSession = async () => {
    const token = getAuthToken();
    if (!token) {
      localStorage.removeItem("zynx_cached_user");
      setUser(null);
      setSessionReady(true);
      return;
    }
    try {
      const [me, set] = await Promise.all([
        apiFetch("/api/auth/me"),
        apiFetch("/api/settings"),
      ]);
      localStorage.setItem("zynx_cached_user", JSON.stringify(me.user));
      setUser(me.user);
      setAvatarFailed(false);
      setSettings(set);
      setAuthError("");
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        localStorage.removeItem("zynx_cached_user");
        setAuthToken("");
        setUser(null);
        setAuthError(err.message);
      }
    } finally {
      setSessionReady(true);
    }
  };

  const refreshSettings = async () => {
    try {
      const set = await apiFetch("/api/settings");
      setSettings(set);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    playStartupAmbientSound();
    const splashTimer = setTimeout(() => setMinSplashElapsed(true), 600);

    const params = new URLSearchParams(window.location.search);
    const webToken = params.get("login_token");
    if (webToken) {
      setAuthToken(webToken);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    loadSession();

    let listener;
    if (isNativeApp()) {
      listener = CapApp.addListener("appUrlOpen", async ({ url }) => {
        try {
          await Browser.close();
        } catch {
          // already closed
        }
        if (url.startsWith("gtaai://login")) {
          const u = new URL(url);
          const tk = u.searchParams.get("token");
          if (tk) {
            setAuthToken(tk);
            await loadSession();
          }
        } else if (url.startsWith("gtaai://oauth-done")) {
          await refreshSettings();
        }
      });
    }

    return () => {
      clearTimeout(splashTimer);
      if (listener) listener.then((h) => h.remove());
    };
  }, []);

  // Android hardware/gesture back button: close drawer/profile or return to Dashboard instead of closing app
  useEffect(() => {
    if (!isNativeApp()) return;
    const backSub = CapApp.addListener("backButton", () => {
      if (profileOpen) {
        setProfileOpen(false);
      } else if (drawerOpen) {
        setDrawerOpen(false);
      } else if (tab !== "dashboard") {
        setTab("dashboard");
      } else {
        CapApp.minimizeApp();
      }
    });
    return () => {
      backSub.then((h) => h.remove());
    };
  }, [profileOpen, drawerOpen, tab]);

  useEffect(() => {
    if (!splashDone && minSplashElapsed && sessionReady) {
      setSplashDone(true);
      setCameFromSplash(false);
    }
  }, [splashDone, minSplashElapsed, sessionReady]);

  const themeClass = theme === "light" ? "theme-light" : "theme-dark";

  // Phase 1: Cold Launch Splash Screen
  if (!splashDone) {
    return (
      <div
        className={`${themeClass} fixed inset-0 app-surface flex flex-col items-center justify-center overflow-hidden`}
      >
        <div className="relative z-10 flex flex-col items-center animate-logo-reveal">
          <ZynxLogo variant="full" theme={theme} className="h-14" />
        </div>
      </div>
    );
  }

  // Phase 2b: Login / Sign Up
  if (!user) {
    return (
      <div className={themeClass}>
        <LoginScreen
          theme={theme}
          errorMsg={authError}
          onClearError={() => setAuthError("")}
          onLoginSuccess={async () => {
            setCameFromSplash(false);
            await loadSession();
          }}
          fromSplash={cameFromSplash}
        />
      </div>
    );
  }

  // Exact 5 Bottom Navigation Tabs in user-specified order
  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "chat", label: "AI Chat", icon: MessageSquare },
    { id: "create", label: "Create", icon: PlusCircle },
    { id: "studio", label: "Studio", icon: Clapperboard },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <div className={`${themeClass} min-h-screen app-surface`}>
      <div className="min-h-screen w-full max-w-md md:max-w-3xl lg:max-w-6xl mx-auto flex flex-col">
        {/* Top Floating Glass Pill Bar: Left = Menu Drawer + Exact Zynx Ai Logo | Right = Profile Button */}
        <header className="sticky top-0 z-30 px-3 md:px-6 pt-3">
          <div className="nav-gradient border rounded-[24px] px-3.5 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => setDrawerOpen(true)}
                className="p-2 rounded-2xl btn-secondary-gradient"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <ZynxLogo variant="full" theme={theme} className="h-7" />
            </div>

            <button
              onClick={() => setProfileOpen(true)}
              className="flex items-center gap-2 p-1 pr-3 rounded-full btn-secondary-gradient"
              aria-label="Open profile"
            >
              {user.picture && !avatarFailed ? (
                <img
                  src={user.picture}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-7 h-7 rounded-full object-cover"
                />
              ) : (
                <div className="w-7 h-7 rounded-full btn-primary-gradient flex items-center justify-center text-xs font-bold">
                  <User className="w-4 h-4" />
                </div>
              )}
              <span className="text-[11px] font-semibold max-w-[75px] truncate">
                {user.name?.split(" ")[0] || "Profile"}
              </span>
            </button>
          </div>
        </header>

        {/* Main Content: a tab mounts the first time it is opened and then stays mounted,
            so switching tabs never loses input, scroll or live state. Startup only mounts Dashboard. */}
        <main className="flex-1 p-4 md:px-6">
          {seenTab("dashboard") && (
            <div className={tab === "dashboard" ? "block" : "hidden"}>
              <DashboardTab
                onResumeJobInStudio={(jobId) => {
                  setActiveStudioJobId(jobId);
                  setTab("studio");
                }}
                onGoStudio={() => setTab("studio")}
                onGoCreate={() => setTab("create")}
                onGoChat={() => setTab("chat")}
              />
            </div>
          )}
          {seenTab("chat") && (
            <div className={tab === "chat" ? "block" : "hidden"}>
              <ChatTab />
            </div>
          )}
          {seenTab("create") && (
            <div className={tab === "create" ? "block" : "hidden"}>
              <CreateTab settings={settings} />
            </div>
          )}
          {seenTab("studio") && (
            <div className={tab === "studio" ? "block" : "hidden"}>
              <StudioTab
                settings={settings}
                activeJobId={activeStudioJobId}
                onSelectJobId={setActiveStudioJobId}
                onGoSettings={() => setTab("settings")}
              />
            </div>
          )}
          {seenTab("settings") && (
            <div className={tab === "settings" ? "block" : "hidden"}>
              <SettingsTab settings={settings} onRefreshSettings={refreshSettings} />
            </div>
          )}
        </main>

        {/* Floating Frosted-Glass Pill Bottom Navigation Bar */}
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-20px)] max-w-[440px] md:max-w-xl lg:max-w-2xl z-30">
          <nav className="nav-gradient border rounded-[28px] px-1.5 py-1.5 grid grid-cols-5 gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const isCreate = item.id === "create";
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`min-w-0 px-1 flex flex-col items-center justify-center gap-0.5 md:gap-1 py-2 md:py-3 rounded-[22px] transition text-center ${
                    active ? "btn-primary-gradient shadow-md" : "opacity-75 hover:opacity-100"
                  }`}
                >
                  <Icon className={isCreate ? "w-6 h-6 md:w-7 md:h-7 shrink-0" : "w-5 h-5 md:w-6 md:h-6 shrink-0"} />
                  <span className="text-[10px] md:text-xs leading-tight font-semibold tracking-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Left 3-Line Menu Drawer */}
        <MenuDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          theme={theme}
          onToggleTheme={toggleTheme}
          user={user}
          onGoTab={(t) => setTab(t)}
        />

        {/* Right Profile Sheet */}
        <ProfileSheet
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          user={user}
          onRefreshUser={loadSession}
          onLogout={() => {
            setProfileOpen(false);
            localStorage.removeItem("zynx_cached_user");
            setAuthToken("");
            setCameFromSplash(false);
            setUser(null);
          }}
        />
      </div>
    </div>
  );
}
