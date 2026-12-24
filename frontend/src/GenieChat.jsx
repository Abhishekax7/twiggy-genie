import { useEffect, useRef, useState } from "react";

export default function GenieChat({ apiBase, token, onCartUpdate }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Hi! Ask me in English or Hinglish (e.g. 'kuch spicy aur veg dikhao under 300'), or tap the mic to order by voice.",
      trace: [],
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  function startVoice() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Voice input isn't supported in this browser. Try Chrome or Safari.");
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || "";
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.start();
  }

  async function sendMessage(e) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    if (!token) {
      setMessages((m) => [
        ...m,
        { role: "assistant", text: "Please log in first to chat with Genie.", trace: [] },
      ]);
      return;
    }

    const history = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.text }));

    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "", trace: [] }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch(`${apiBase}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Request failed");

      const fullReply = data.reply || "Done!";
      const trace = data.tool_trace || [];
      if (data.cart && onCartUpdate) onCartUpdate(data.cart);

      // Stream reply smoothly into the UI
      let idx = 0;
      const step = Math.max(2, Math.ceil(fullReply.length / 28));
      const timer = setInterval(() => {
        idx += step;
        const partial = fullReply.slice(0, idx);
        setMessages((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = { role: "assistant", text: partial, trace };
          return copy;
        });
        if (idx >= fullReply.length) clearInterval(timer);
      }, 20);
    } catch (err) {
      setMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = {
          role: "assistant",
          text: `Error: ${err.message}`,
          trace: [],
        };
        return copy;
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          position: "fixed",
          right: "20px",
          bottom: "20px",
          zIndex: 9999,
          background: "linear-gradient(135deg, #ff5e3a, #ff2a68)",
          color: "#fff",
          border: "none",
          borderRadius: "999px",
          padding: "12px 18px",
          fontWeight: 700,
          cursor: "pointer",
          boxShadow: "0 8px 24px rgba(255, 42, 104, 0.35)",
        }}
      >
        {open ? "✕ Close Genie" : "✨ Ask Genie"}
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            right: "20px",
            bottom: "76px",
            width: "360px",
            maxWidth: "calc(100vw - 32px)",
            height: "460px",
            maxHeight: "70vh",
            zIndex: 9999,
            background: "#12131c",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: "16px",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 16px 40px rgba(0,0,0,0.55)",
            color: "#f5f5f7",
          }}
        >
          <div
            style={{
              padding: "12px 16px",
              background: "rgba(255,255,255,0.04)",
              borderBottom: "1px solid rgba(255,255,255,0.08)",
              fontWeight: 700,
              fontSize: "14px",
            }}
          >
            Twiggy Genie • Hinglish & Voice Ready
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            {messages.map((m, i) => (
              <div
                key={i}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%",
                  background:
                    m.role === "user"
                      ? "linear-gradient(135deg, #ff5e3a, #ff2a68)"
                      : "rgba(255,255,255,0.08)",
                  padding: "9px 12px",
                  borderRadius: "12px",
                  fontSize: "13px",
                  lineHeight: 1.45,
                }}
              >
                <div style={{ whiteSpace: "pre-wrap" }}>
                  {(m.text || (loading ? "Thinking..." : ""))
                    .split(/(\*\*.*?\*\*)/g)
                    .map((part, idx) =>
                      part.startsWith("**") && part.endsWith("**") ? (
                        <strong key={idx}>{part.slice(2, -2)}</strong>
                      ) : (
                        part
                      )
                    )}
                </div>
                {m.trace && m.trace.length > 0 && (
                  <details style={{ marginTop: "6px", fontSize: "11px", opacity: 0.85 }}>
                    <summary style={{ cursor: "pointer" }}>
                      Tool trace ({m.trace.length})
                    </summary>
                    <ul style={{ margin: "4px 0 0 14px", padding: 0 }}>
                      {m.trace.map((t, j) => (
                        <li key={j}>
                          <code>{t.tool}</code>
                          {typeof t.result_count === "number" ? ` (${t.result_count})` : ""}
                          {t.ok === true ? " ✓" : t.ok === false ? " ✕" : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={sendMessage}
            style={{
              display: "flex",
              gap: "6px",
              padding: "10px",
              borderTop: "1px solid rgba(255,255,255,0.08)",
              background: "rgba(255,255,255,0.02)",
            }}
          >
            <button
              type="button"
              onClick={startVoice}
              title="Voice order"
              style={{
                background: listening ? "#ff2a68" : "rgba(255,255,255,0.1)",
                color: "#fff",
                border: "none",
                borderRadius: "8px",
                padding: "0 10px",
                cursor: "pointer",
              }}
            >
              {listening ? "●" : "🎤"}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Order by text or voice..."
              style={{
                flex: 1,
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: "8px",
                padding: "8px 10px",
                color: "#fff",
                fontSize: "13px",
              }}
            />
            <button
              type="submit"
              disabled={loading}
              style={{
                background: "#ff5e3a",
                color: "#fff",
                border: "none",
                borderRadius: "8px",
                padding: "0 12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Send
            </button>
          </form>
        </div>
      )}
    </>
  );
}
