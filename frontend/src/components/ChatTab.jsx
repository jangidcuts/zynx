import React, { useEffect, useRef, useState } from "react";
import { Brain, ImagePlus, Send, Trash2, Plus, X, BarChart3 } from "lucide-react";
import { apiFetch } from "../api";
import { ZynxLoader } from "./ZynxLogo";

export default function ChatTab() {
  const [messages, setMessages] = useState([]);
  const [memories, setMemories] = useState([]);
  const [input, setInput] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState("");
  const [sending, setSending] = useState(false);
  const [showMemories, setShowMemories] = useState(false);
  const [newMemory, setNewMemory] = useState("");
  const [error, setError] = useState("");
  const bottomRef = useRef(null);

  const loadHistory = async () => {
    try {
      const data = await apiFetch("/api/chat/history");
      setMessages(data.messages || []);
      setMemories(data.memories || []);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleImagePick = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setImageFile(f);
    setImagePreview(URL.createObjectURL(f));
  };

  const handleSend = async (customText) => {
    const text = (customText ?? input).trim();
    if (!text && !imageFile) return;
    setError("");
    setSending(true);

    const optimisticMsg = {
      id: Date.now(),
      role: "user",
      content: text || "(Sent an image)",
      has_image: Boolean(imageFile),
      localPreview: imagePreview,
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setInput("");

    try {
      const form = new FormData();
      form.append("message", text || "Is image ko dekho aur yaad rakho.");
      if (imageFile) form.append("image", imageFile);

      setImageFile(null);
      setImagePreview("");

      const res = await apiFetch("/api/chat/send", {
        method: "POST",
        body: form,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: res.reply,
          newMemories: res.new_memories || [],
        },
      ]);
      if (res.new_memories?.length) {
        await loadHistory();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleAddMemory = async () => {
    if (!newMemory.trim()) return;
    try {
      await apiFetch("/api/chat/memories", {
        method: "POST",
        body: JSON.stringify({ memory_text: newMemory.trim() }),
      });
      setNewMemory("");
      await loadHistory();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteMemory = async (id) => {
    try {
      await apiFetch(`/api/chat/memories/${id}`, { method: "DELETE" });
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearChat = async () => {
    await apiFetch("/api/chat/history", { method: "DELETE" });
    setMessages([]);
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-185px)] md:h-[calc(100dvh-195px)] w-full max-w-4xl mx-auto animate-fade-up">
      <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="font-display text-sm font-bold flex items-center gap-1.5">
            <Brain className="w-4 h-4" /> AI Assistant &amp; Reports
          </h2>
          <p className="text-[11px] opacity-65">
            {memories.length} permanent rules saved in AI memory
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowMemories(true)}
            className="px-3 py-1.5 rounded-xl btn-primary-gradient text-xs font-semibold flex items-center gap-1"
          >
            <Brain className="w-3.5 h-3.5" /> Memory ({memories.length})
          </button>
          {messages.length > 0 && (
            <button
              onClick={handleClearChat}
              className="p-1.5 rounded-xl btn-secondary-gradient"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar py-2.5 shrink-0">
        {[
          "Aaj ki report batao: kitni videos post hui, kitni fail, aur kya error aaya?",
          "Mere YouTube channel aur recent videos par kitne views aa rahe hain?",
          "Clips ko aur viral banane ke liye kya improve karein?",
        ].map((q) => (
          <button
            key={q}
            onClick={() => handleSend(q)}
            disabled={sending}
            className="shrink-0 px-3 py-1.5 rounded-full card-gradient text-[11px] flex items-center gap-1.5 active:scale-95"
          >
            <BarChart3 className="w-3 h-3" />
            {q.slice(0, 38)}...
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 py-2 pr-1">
        {messages.length === 0 && (
          <div className="p-5 rounded-3xl card-gradient text-center space-y-2 my-6">
            <Brain className="w-8 h-8 mx-auto" />
            <div className="font-display text-sm font-semibold">Zynx AI Assistant Ready Hai</div>
            <p className="text-xs opacity-70 leading-relaxed">
              Yahan aap YouTube views &amp; daily post reports pooch sakte ho, screenshots bhej kar AI ko samjha sakte ho — aur jo bhi samjhaoge AI permanently yaad rakhega!
            </p>
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                m.role === "user"
                  ? "btn-primary-gradient rounded-br-sm"
                  : "card-gradient rounded-bl-sm"
              }`}
            >
              {m.localPreview && (
                <img
                  src={m.localPreview}
                  alt="upload"
                  className="rounded-xl max-h-44 mb-2 border border-white/20"
                />
              )}
              {!m.localPreview && m.has_image && (
                <div className="text-[10px] opacity-80 mb-1">[Image attached]</div>
              )}
              {m.content}
              {m.newMemories?.length > 0 && (
                <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] text-[10px] opacity-85">
                  Saved to Memory: {m.newMemories.join(" • ")}
                </div>
              )}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="px-3.5 py-2.5 rounded-2xl card-gradient text-xs opacity-80 flex items-center gap-2">
              <ZynxLoader sizeClass="w-4 h-4" /> AI soch raha hai...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="text-xs card-gradient rounded-xl p-2.5 mb-2">
          {error}
        </div>
      )}

      {imagePreview && (
        <div className="flex items-center gap-2 p-2 card-gradient rounded-xl mb-2">
          <img src={imagePreview} alt="preview" className="w-10 h-10 object-cover rounded-lg" />
          <span className="text-xs flex-1 truncate">{imageFile?.name}</span>
          <button
            onClick={() => {
              setImageFile(null);
              setImagePreview("");
            }}
            className="p-1 opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex items-center gap-2.5 pt-2 pb-1">
        <label className="p-3.5 rounded-2xl card-gradient cursor-pointer active:scale-95 shrink-0">
          <ImagePlus className="w-5 h-5" />
          <input type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
        </label>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="AI se poochein ya screenshot bhej kar samjhayein..."
          className="flex-1 input-surface rounded-2xl px-4 py-3.5 text-sm focus:outline-none"
        />
        <button
          onClick={() => handleSend()}
          disabled={sending}
          className="p-3.5 rounded-2xl btn-primary-gradient active:scale-95 disabled:opacity-60 shrink-0"
        >
          <Send className="w-5 h-5" />
        </button>
      </div>

      {showMemories && (
        <div className="fixed inset-0 z-50 bg-[#00072D]/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="card-gradient rounded-3xl w-full max-w-md max-h-[80vh] flex flex-col p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <Brain className="w-4 h-4" /> AI Permanent Memory
              </h3>
              <button onClick={() => setShowMemories(false)}>
                <X className="w-5 h-5 opacity-75" />
              </button>
            </div>
            <p className="text-xs opacity-75">
              AI har video clip aur chat mein in rules ko hamesha yaad rakhega.
            </p>
            <div className="flex gap-2">
              <input
                value={newMemory}
                onChange={(e) => setNewMemory(e.target.value)}
                placeholder="e.g. GTA police chase clips ko priority dena"
                className="flex-1 input-surface rounded-xl px-3 py-2 text-xs"
              />
              <button
                onClick={handleAddMemory}
                className="px-3 py-2 rounded-xl btn-primary-gradient text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {memories.length === 0 ? (
                <div className="text-xs opacity-60 text-center py-6">
                  Abhi koi memory rule saved nahi hai.
                </div>
              ) : (
                memories.map((mem) => (
                  <div
                    key={mem.id}
                    className="p-3 rounded-xl input-surface flex items-start justify-between gap-2"
                  >
                    <span className="text-xs leading-relaxed">{mem.memory_text}</span>
                    <button
                      onClick={() => handleDeleteMemory(mem.id)}
                      className="opacity-60 hover:opacity-100 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
