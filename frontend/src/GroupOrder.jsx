import { useEffect, useState } from "react";

export default function GroupOrder({ apiBase, token, orders, onOrderUpdate }) {
  const initialGroup = new URLSearchParams(window.location.search).get("group") || "";
  const [open, setOpen] = useState(Boolean(initialGroup));
  const [groupId, setGroupId] = useState(initialGroup);
  const [group, setGroup] = useState(null);
  const [dishName, setDishName] = useState("");
  const [price, setPrice] = useState("");
  const [addedBy, setAddedBy] = useState("");
  const [msg, setMsg] = useState("");
  const [streaming, setStreaming] = useState(false);

  useEffect(() => {
    if (!groupId) return;
    fetch(`${apiBase}/api/group-orders/${groupId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setGroup(data);
      })
      .catch(() => {});
  }, [apiBase, groupId]);

  async function createGroup() {
    if (!token) {
      setMsg("Log in first to start a group order.");
      return;
    }
    const res = await fetch(`${apiBase}/api/group-orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.detail || "Could not create group order.");
      return;
    }
    setGroupId(data.group_id);
    setGroup(data);
    const url = `${window.location.origin}${window.location.pathname}?group=${data.group_id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setMsg("Link copied! Share it with friends.");
  }

  async function addItem(e) {
    e.preventDefault();
    if (!groupId || !dishName.trim() || !price) return;
    const res = await fetch(`${apiBase}/api/group-orders/${groupId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dish_name: dishName.trim(),
        price: Number(price),
        quantity: 1,
        added_by: addedBy.trim() || "Friend",
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setGroup(data);
      setDishName("");
      setPrice("");
      setMsg("Added to group order!");
    } else {
      setMsg(data.detail || "Failed to add item.");
    }
  }

  async function streamLatestOrder() {
    const latest = orders?.[0];
    const id = latest?.id || latest?.order_id;
    if (!id || !token || streaming) return;
    setStreaming(true);
    setMsg(`Streaming Order #${id}...`);
    try {
      const res = await fetch(`${apiBase}/api/orders/${id}/events`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (reader) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() || "";
        for (const chunk of parts) {
          const line = chunk.trim();
          if (line.startsWith("data:")) {
            const payload = JSON.parse(line.slice(5).trim());
            onOrderUpdate?.(payload);
            setMsg(`Order #${id}: ${payload.status}`);
          }
        }
      }
    } catch {
      setMsg("Stream ended.");
    } finally {
      setStreaming(false);
    }
  }

  const shareUrl = groupId
    ? `${window.location.origin}${window.location.pathname}?group=${groupId}`
    : "";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          position: "fixed",
          right: "160px",
          bottom: "20px",
          zIndex: 9998,
          background: "#1c1f2e",
          color: "#f5f5f7",
          border: "1px solid rgba(255,255,255,0.18)",
          borderRadius: "999px",
          padding: "12px 16px",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        {open ? "✕ Close Group" : "👥 Group / Track"}
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            right: "20px",
            bottom: "76px",
            width: "340px",
            maxWidth: "calc(100vw - 32px)",
            zIndex: 9998,
            background: "#12131c",
            border: "1px solid rgba(255,255,255,0.14)",
            borderRadius: "16px",
            padding: "14px",
            color: "#f5f5f7",
            boxShadow: "0 16px 40px rgba(0,0,0,0.55)",
            fontSize: "13px",
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: "8px" }}>
            Group Order & Live SSE Tracking
          </div>

          {!groupId ? (
            <button
              type="button"
              onClick={createGroup}
              style={{
                width: "100%",
                background: "#ff5e3a",
                color: "#fff",
                border: "none",
                borderRadius: "8px",
                padding: "8px 12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Start Shared Group Link
            </button>
          ) : (
            <div>
              <div style={{ fontSize: "11px", opacity: 0.8, marginBottom: "6px", wordBreak: "break-all" }}>
                Share link: {shareUrl}
              </div>
              <form onSubmit={addItem} style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "8px" }}>
                <input
                  value={addedBy}
                  onChange={(e) => setAddedBy(e.target.value)}
                  placeholder="Your name"
                  style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #333", background: "#1a1c28", color: "#fff" }}
                />
                <div style={{ display: "flex", gap: "6px" }}>
                  <input
                    value={dishName}
                    onChange={(e) => setDishName(e.target.value)}
                    placeholder="Dish name"
                    style={{ flex: 2, padding: "6px 8px", borderRadius: "6px", border: "1px solid #333", background: "#1a1c28", color: "#fff" }}
                  />
                  <input
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    type="number"
                    placeholder="₹"
                    style={{ flex: 1, padding: "6px 8px", borderRadius: "6px", border: "1px solid #333", background: "#1a1c28", color: "#fff" }}
                  />
                </div>
                <button
                  type="submit"
                  style={{ background: "#ff5e3a", color: "#fff", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 600, cursor: "pointer" }}
                >
                  Add to Group Cart
                </button>
              </form>
              {group?.items?.length > 0 && (
                <div style={{ maxHeight: "120px", overflowY: "auto", marginBottom: "6px" }}>
                  {group.items.map((it, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", padding: "2px 0" }}>
                      <span>{it.dish_name} ({it.added_by})</span>
                      <span>₹{it.line_total}</span>
                    </div>
                  ))}
                  <div style={{ fontWeight: 700, borderTop: "1px solid #333", marginTop: "4px", paddingTop: "4px" }}>
                    Group Total: ₹{group.subtotal}
                  </div>
                </div>
              )}
            </div>
          )}

          {orders?.length > 0 && (
            <button
              type="button"
              onClick={streamLatestOrder}
              disabled={streaming}
              style={{
                width: "100%",
                marginTop: "8px",
                background: "rgba(255,255,255,0.1)",
                color: "#fff",
                border: "1px solid rgba(255,255,255,0.15)",
                borderRadius: "8px",
                padding: "7px 10px",
                cursor: "pointer",
              }}
            >
              {streaming ? "Streaming Live Status..." : "Stream Latest Order (SSE)"}
            </button>
          )}

          {msg && <div style={{ marginTop: "8px", fontSize: "11px", color: "#ffb347" }}>{msg}</div>}
        </div>
      )}
    </>
  );
}
