import { useEffect, useMemo, useState } from "react";
import "./App.css";
import GenieChat from "./GenieChat";
import GroupOrder from "./GroupOrder";

const API_BASE =
  import.meta.env.VITE_API_BASE_URL || "https://twiggy-genie-1ped.onrender.com";

const ORDER_STEPS = ["placed", "preparing", "out_for_delivery", "delivered"];

function formatCurrency(val) {
  const num = Number(val);
  if (Number.isNaN(num)) return "—";
  return `₹${num.toFixed(0)}`;
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("tg_token") || "");
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState("restaurants");
  const [loading, setLoading] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Auth
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");

  // Demo JWT prefs
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState("peanut");
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState(500);

  // Data
  const [restaurants, setRestaurants] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [dietFilter, setDietFilter] = useState("all");
  const [selectedRestaurant, setSelectedRestaurant] = useState(null);
  const [menu, setMenu] = useState([]);
  const [cart, setCart] = useState(null);
  const [preview, setPreview] = useState(null);
  const [orders, setOrders] = useState([]);
  const [busyId, setBusyId] = useState(null);

  function notify(message, type = "ok") {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && Date.now() - prev.id >= 2900 ? null : prev));
    }, 3000);
  }

  async function api(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detailMsg = typeof data.detail === "string"
      ? data.detail
      : data.detail
      ? JSON.stringify(data.detail)
      : data.message || `Request failed (${res.status})`;
    throw new Error(detailMsg);
    }
    return data;
  }

  function saveToken(newToken, nextUser = null) {
    localStorage.setItem("tg_token", newToken);
    setToken(newToken);
    if (nextUser) setUser(nextUser);
  }

  function logout() {
    localStorage.removeItem("tg_token");
    setToken("");
    setUser(null);
    setCart(null);
    setOrders([]);
    setPreview(null);
    setSelectedRestaurant(null);
    setMenu([]);
    notify("Signed out safely.");
  }

  async function loadInitialData() {
    if (!token) return;
    setLoading(true);
    try {
      const [profileRes, restRes, cartRes, ordersRes] = await Promise.allSettled([
        api("/api/profile"),
        api("/api/restaurants"),
        api("/api/cart"),
        api("/api/orders"),
      ]);
      if (profileRes.status === "fulfilled") setUser(profileRes.value);
      if (restRes.status === "fulfilled") {
        const list = Array.isArray(restRes.value)
          ? restRes.value
          : restRes.value.restaurants || restRes.value.items || [];
        setRestaurants(list);
      }
      if (cartRes.status === "fulfilled") setCart(cartRes.value?.cart || cartRes.value);
      if (ordersRes.status === "fulfilled") {
        const list = Array.isArray(ordersRes.value)
          ? ordersRes.value
          : ordersRes.value.orders || ordersRes.value.items || [];
        setOrders(list);
      }
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function handleEvalLogin(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet,
          allergens: allergens
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          city,
          budget: Number(budget) || 500,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.detail || "Could not create demo token");
      saveToken(data.token, data.user || null);
      notify("Guardrails active — welcome to Twiggy Genie!");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const endpoint = authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        authMode === "signup"
          ? { name, email, password, diet, city, budget: Number(budget) || 500 }
          : { email, password };
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Authentication failed");
      const nextToken = data.token || data.access_token;
      if (!nextToken) throw new Error("No token returned by server");
      saveToken(nextToken, data.user || null);
      notify("Authenticated!");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function openRestaurant(rest) {
    setSelectedRestaurant(rest);
    setMenuLoading(true);
    try {
      const id = rest.id || rest.restaurant_id;
      const data = await api(`/api/restaurants/${id}/menu`);
      const list = Array.isArray(data) ? data : data.menu || data.items || data.dishes || [];
      setMenu(list);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setMenuLoading(false);
    }
  }

  async function addToCart(dish) {
    const dishId = dish.id || dish.dish_id;
    setBusyId(dishId);
    try {
      await api("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: String(dishId), quantity: 1 }),
      });
      const updated = await api("/api/cart");
      console.log("GET /api/cart:", updated);
      setCart(updated?.cart || updated);
      setPreview(null);
      notify(`Added ${dish.name} to cart`);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  }

  async function clearCart() {
    setLoading(true);
    try {
      await api("/api/cart", { method: "DELETE" });
      setCart({ items: [], total: 0 });
      setPreview(null);
      notify("Cart cleared");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function previewOrder() {
    setLoading(true);
    try {
      const data = await api("/api/orders/preview", { method: "POST" });
      setPreview(data);
      notify("Guardrail check & pricing updated");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function placeOrder() {
    setLoading(true);
    try {
      const res = await api("/api/orders", {
      method: "POST",
      body: JSON.stringify(
        preview?.confirmation_id ? { confirmation_id: preview.confirmation_id } : {}
      ),
    });
      if (res && (res.ok === false || res.blocked)) {
        notify(res.error || "Order blocked by guardrail.", "error");
        return;
      }
      setPreview(null);
      notify("Order confirmed & sent to kitchen!");
      await loadInitialData();
      setTab("orders");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function cancelOrder(orderId) {
    setBusyId(orderId);
    try {
      await api(`/api/orders/${orderId}/cancel`, { method: "POST" });
      notify(`Order #${orderId} cancelled`);
      await loadInitialData();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  }

  const cartObj = cart?.cart || cart;
  const cartItems = Array.isArray(cartObj) ? cartObj : cartObj?.items || [];
  const activeBudget = Number(user?.budget ?? budget ?? 500);
  const cartTotal = useMemo(() => {
    if (cart?.subtotal != null) return Number(cart.subtotal);
    if (cart?.total != null) return Number(cart.total);
    return cartItems.reduce(
      (sum, i) => sum + Number(i.line_total ?? i.subtotal ?? Number(i.unit_price ?? i.price ?? 0) * Number(i.quantity || 1)),
      0
    );
  }, [cart, cartItems]);
  const budgetPct = Math.min(100, activeBudget > 0 ? Math.round((cartTotal / activeBudget) * 100) : 0);

  const filteredRestaurants = useMemo(() => {
    return restaurants.filter((r) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return `${r.name || ""} ${r.cuisine || ""} ${r.city || ""}`.toLowerCase().includes(q);
    });
  }, [restaurants, searchQuery]);

  const filteredMenu = useMemo(() => {
    return menu.filter((d) => {
      const matchesDiet =
        dietFilter === "all" || (d.veg_type || d.diet || "").toLowerCase().replace(/[-_\s]+/g, "") === dietFilter.toLowerCase().replace(/[-_\s]+/g, "");
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q || `${d.name || ""} ${d.description || ""}`.toLowerCase().includes(q);
      return matchesDiet && matchesQuery;
    });
  }, [menu, dietFilter, searchQuery]);

  const userAllergens = Array.isArray(user?.allergens)
    ? user.allergens
    : allergens
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean);

  if (!token) {
    return (
      <div className="shell">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />

        {toast && (
          <div className={`toast ${toast.type}`}>
            <span className="toast-dot" />
            {toast.message}
          </div>
        )}

        <main className="auth-stage">
          <header className="hero-header">
            <div className="brand-pill">
              <span className="pulse-dot" />
              AI-GUARDRAILED COMMERCE • LIVE ON RENDER
            </div>
            <h1 className="hero-title">
              Twiggy <span className="gradient-text">Genie</span>
            </h1>
            <p className="hero-sub">
              Next-gen autonomous food ordering backed by JWT guardrails, real-time allergen
              filtering, MCP tool routing, and Postgres.
            </p>
            <div className="hero-metrics">
              <div className="metric-chip">
                <strong>18</strong>
                <span>API Routes</span>
              </div>
              <div className="metric-chip">
                <strong>JWT</strong>
                <span>Guardrails</span>
              </div>
              <div className="metric-chip">
                <strong>MCP</strong>
                <span>Ready</span>
              </div>
            </div>
          </header>

          <section className="auth-grid">
            <div className="glass-card highlight-card">
              <div className="card-head">
                <span className="kicker">INSTANT SANDBOX</span>
                <h2>Launch Demo Session</h2>
                <p className="muted">
                  Mints a live signed JWT via <code>/api/eval/token</code> with hard diet &amp;
                  budget guardrails enforced on every order.
                </p>
              </div>

              <form onSubmit={handleEvalLogin} className="form-stack">
                <div className="form-row">
                  <label>
                    Diet Preference
                    <select value={diet} onChange={(e) => setDiet(e.target.value)}>
                      <option value="veg">🥗 Veg</option>
                      <option value="non-veg">🍗 Non-Veg</option>
                      <option value="vegan">🌱 Vegan</option>
                    </select>
                  </label>
                  <label>
                    City
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Bengaluru"
                    />
                  </label>
                </div>

                <div className="form-row">
                  <label>
                    Allergens (comma-separated)
                    <input
                      value={allergens}
                      onChange={(e) => setAllergens(e.target.value)}
                      placeholder="peanut, gluten"
                    />
                  </label>
                  <label>
                    Budget Limit (₹)
                    <input
                      type="number"
                      min="100"
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                    />
                  </label>
                </div>

                <button type="submit" className="btn btn-glow" disabled={loading}>
                  {loading ? "Connecting to Engine..." : "Launch Demo Session →"}
                </button>
              </form>
            </div>

            <div className="glass-card">
              <div className="card-head">
                <span className="kicker">STANDARD AUTH</span>
                <h2>{authMode === "login" ? "Sign In" : "Create Account"}</h2>
                <p className="muted">
                  Persist your profile, saved orders, and custom preferences in Neon Postgres.
                </p>
              </div>

              <form onSubmit={handleAuthSubmit} className="form-stack">
                {authMode === "signup" && (
                  <label>
                    Full Name
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aarav Sharma"
                      required
                    />
                  </label>
                )}
                <label>
                  Email Address
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                  />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                  />
                </label>
                <button type="submit" className="btn btn-glass" disabled={loading}>
                  {loading
                    ? "Authenticating..."
                    : authMode === "login"
                    ? "Sign In"
                    : "Create Account"}
                </button>
              </form>

              <button
                type="button"
                className="link-btn"
                onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")}
              >
                {authMode === "login"
                  ? "New here? Create an account →"
                  : "← Back to Sign In"}
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="shell">
      <div className="orb orb-1" />
      <div className="orb orb-2" />

      {toast && (
        <div className={`toast ${toast.type}`}>
          <span className="toast-dot" />
          {toast.message}
        </div>
      )}

      <header className="nav-bar">
        <div className="nav-brand">
          <div className="logo-mark">TG</div>
          <div>
            <h1>
              Twiggy <span className="gradient-text">Genie</span>
            </h1>
            <div className="nav-meta">
              <span className="pulse-dot" />
              <span>{user?.city || city}</span>
              <span>•</span>
              <span className="chip-inline">{user?.diet || diet}</span>
              {userAllergens.length > 0 && (
                <>
                  <span>•</span>
                  <span className="chip-inline warn">no {userAllergens.join(", ")}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <nav className="nav-tabs">
          <button
            className={`tab-btn ${tab === "restaurants" ? "active" : ""}`}
            onClick={() => setTab("restaurants")}
          >
            Explore
          </button>
          <button
            className={`tab-btn ${tab === "cart" ? "active" : ""}`}
            onClick={() => setTab("cart")}
          >
            Cart <span className="count-pill">{cartItems.length}</span>
          </button>
          <button
            className={`tab-btn ${tab === "orders" ? "active" : ""}`}
            onClick={() => setTab("orders")}
          >
            Orders <span className="count-pill">{orders.length}</span>
          </button>
          <button className="btn btn-subtle" onClick={logout}>
            Logout
          </button>
        </nav>
      </header>

      <main className="workspace">
        {/* Top Budget & Status Telemetry Bar */}
        <section className="telemetry-strip">
          <div className="telemetry-info">
            <span className="kicker">LIVE BUDGET GUARDRAIL</span>
            <div className="telemetry-values">
              <strong>{formatCurrency(cartTotal)}</strong>
              <span className="muted">of {formatCurrency(activeBudget)} max</span>
            </div>
          </div>
          <div className="budget-track">
            <div
              className={`budget-fill ${
                budgetPct >= 100 ? "danger" : budgetPct >= 75 ? "warn" : ""
              }`}
              style={{ width: `${budgetPct}%` }}
            />
          </div>
          <div className="telemetry-pct">{budgetPct}%</div>
        </section>

        {tab === "restaurants" && (
          <>
            <section className="search-bar-wrap">
              <input
                className="search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search restaurants, cuisines, or dishes..."
              />
              <div className="filter-pills">
                {["all", "veg", "non-veg", "vegan"].map((f) => (
                  <button
                    key={f}
                    className={`filter-pill ${dietFilter === f ? "active" : ""}`}
                    onClick={() => setDietFilter(f)}
                  >
                    {f === "all" ? "All Dishes" : f}
                  </button>
                ))}
              </div>
            </section>

            <div className="explore-grid">
              <section className="glass-card">
                <div className="section-head">
                  <h2>Restaurants</h2>
                  <span className="muted">{filteredRestaurants.length} live</span>
                </div>

                {loading && restaurants.length === 0 ? (
                  <div className="skeleton-stack">
                    <div className="skeleton-item" />
                    <div className="skeleton-item" />
                    <div className="skeleton-item" />
                  </div>
                ) : filteredRestaurants.length === 0 ? (
                  <div className="empty-state">No restaurants match your search.</div>
                ) : (
                  <div className="card-list">
                    {filteredRestaurants.map((r) => {
                      const id = r.id || r.restaurant_id;
                      const isActive =
                        (selectedRestaurant?.id || selectedRestaurant?.restaurant_id) === id;
                      return (
                        <button
                          key={id}
                          className={`rest-card ${isActive ? "active" : ""}`}
                          onClick={() => openRestaurant(r)}
                        >
                          <div className="rest-avatar">
                            {(r.name || "R").slice(0, 1).toUpperCase()}
                          </div>
                          <div className="rest-info">
                            <strong>{r.name}</strong>
                            <span className="muted">
                              {r.cuisine || r.city || "Curated Kitchen"}
                            </span>
                          </div>
                          {r.rating && <span className="rating-badge">★ {r.rating}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="glass-card">
                <div className="section-head">
                  <h2>
                    {selectedRestaurant ? selectedRestaurant.name : "Curated Menu"}
                  </h2>
                  {selectedRestaurant && (
                    <span className="muted">{filteredMenu.length} dishes</span>
                  )}
                </div>

                {menuLoading ? (
                  <div className="skeleton-stack">
                    <div className="skeleton-item" />
                    <div className="skeleton-item" />
                    <div className="skeleton-item" />
                  </div>
                ) : !selectedRestaurant ? (
                  <div className="empty-state">
                    Select any restaurant on the left to inspect its live, guardrail-checked menu.
                  </div>
                ) : filteredMenu.length === 0 ? (
                  <div className="empty-state">No dishes match the active filters.</div>
                ) : (
                  <div className="dish-grid">
                    {filteredMenu.map((dish) => {
                      const id = dish.id || dish.dish_id;
                      const isBusy = busyId === id;
                      const conflicts = Array.isArray(dish.allergen_conflicts)
                        ? dish.allergen_conflicts
                        : [];
                      const dietBlocked = dish.diet_compatible === false;
                      const isBlocked = dietBlocked || conflicts.length > 0;
                      const blockReason = dietBlocked
                        ? "Diet blocked"
                        : conflicts.length > 0
                        ? `Contains ${conflicts.join(", ")}`
                        : "";
                      return (
                        <div key={id} className={`dish-card ${isBlocked ? "blocked" : ""}`}>
                          <div className="dish-top">
                            <div>
                              <span
                                className={`diet-dot ${
                                  (dish.veg_type || dish.diet || "").toLowerCase() === "veg"
                                    ? "veg"
                                    : (dish.veg_type || dish.diet || "").toLowerCase() === "vegan"
                                    ? "vegan"
                                    : "nonveg"
                                }`}
                              />
                              <strong>{dish.name}</strong>
                            </div>
                            <span className="price-tag">{formatCurrency(dish.price)}</span>
                          </div>
                          {dish.description && (
                            <p className="dish-desc">{dish.description}</p>
                          )}
                          <div className="dish-footer">
                            {isBlocked ? (
                              <span className="tag tag-blocked">⚠ {blockReason}</span>
                            ) : (
                              <span className="tag">{dish.veg_type || dish.diet || "chef special"}</span>
                            )}
                            <button
                              className="btn btn-add"
                              disabled={isBusy || isBlocked}
                              onClick={() => addToCart(dish)}
                            >
                              {isBlocked ? "Blocked" : isBusy ? "Adding..." : "+ Add"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {tab === "cart" && (
          <section className="glass-card">
            <div className="section-head wrap">
              <div>
                <h2>Your Smart Cart</h2>
                <p className="muted">
                  Run a live guardrail preview before placing your order.
                </p>
              </div>
              <div className="btn-row">
                <button
                  className="btn btn-glass"
                  onClick={previewOrder}
                  disabled={cartItems.length === 0 || loading}
                >
                  Run Preview
                </button>
                <button
                  className="btn btn-glow"
                  onClick={placeOrder}
                  disabled={cartItems.length === 0 || loading}
                >
                  Place Order →
                </button>
                <button
                  className="btn btn-subtle"
                  onClick={clearCart}
                  disabled={cartItems.length === 0 || loading}
                >
                  Clear
                </button>
              </div>
            </div>

            {cartItems.length === 0 ? (
              <div className="empty-state">
                Your cart is empty. Head to <strong>Explore</strong> to add dishes.
              </div>
            ) : (
              <div className="cart-list">
                {cartItems.map((item, idx) => (
                  <div key={item.dish_id || item.id || idx} className="cart-row">
                    <div>
                      <strong>
                        {item.name || item.dish_name || `Dish #${item.dish_id}`}
                      </strong>
                      <div className="muted">Qty: {item.quantity ?? 1}</div>
                    </div>
                    <strong className="price-tag">
                      {formatCurrency(item.line_total ?? item.unit_price ?? item.subtotal ?? item.price)}
                    </strong>
                  </div>
                ))}
                <div className="cart-summary">
                  <span>Estimated Total</span>
                  <strong>{formatCurrency(cartTotal)}</strong>
                </div>
              </div>
            )}

            {preview && (
              <div className="preview-box">
                <div className="kicker">ORDER PREVIEW &amp; GUARDRAIL OUTPUT</div>
                <pre>{JSON.stringify(preview, null, 2)}</pre>
              </div>
            )}
          </section>
        )}

        {tab === "orders" && (
          <section className="glass-card">
            <div className="section-head">
              <h2>Live Orders</h2>
              <button className="btn btn-subtle" onClick={loadInitialData}>
                Refresh
              </button>
            </div>

            {orders.length === 0 ? (
              <div className="empty-state">No orders placed yet.</div>
            ) : (
              <div className="orders-list">
                {orders.map((order) => {
                  const id = order.id || order.order_id;
                  const statusStr = (order.status || "placed").toLowerCase();
                  const isCancelled = statusStr === "cancelled";
                  const stepIdx = Math.max(0, ORDER_STEPS.indexOf(statusStr));

                  return (
                    <div key={id} className="order-card">
                      <div className="order-top">
                        <div>
                          <strong>Order #{id}</strong>
                          <div className="muted">
                            Total: {formatCurrency(order.total)}
                          </div>
                        </div>
                        <div className="btn-row">
                          <span className={`status-pill ${isCancelled ? "danger" : "ok"}`}>
                            {order.status || "placed"}
                          </span>
                          {!isCancelled && (
                            <button
                              className="btn btn-subtle"
                              disabled={busyId === id}
                              onClick={() => cancelOrder(id)}
                            >
                              {busyId === id ? "Cancelling..." : "Cancel"}
                            </button>
                          )}
                        </div>
                      </div>

                      {!isCancelled && (
                        <div className="timeline">
                          {ORDER_STEPS.map((step, i) => (
                            <div
                              key={step}
                              className={`timeline-step ${i <= stepIdx ? "done" : ""}`}
                            >
                              <span className="timeline-dot" />
                              <span className="timeline-label">
                                {step.replaceAll("_", " ")}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {cartItems.length > 0 && tab === "restaurants" && (
        <div className="floating-cart">
          <div>
            <strong>{cartItems.length} item(s)</strong>
            <span className="muted"> • {formatCurrency(cartTotal)}</span>
          </div>
          <button className="btn btn-glow small" onClick={() => setTab("cart")}>
            View Cart →
          </button>
        </div>
      )}
      <GroupOrder apiBase={API_BASE} token={token} orders={orders} onOrderUpdate={(u) => setOrders((prev) => prev.map((o) => (o.id || o.order_id) === (u.id || u.order_id) ? { ...o, ...u } : o))} />
      <GenieChat apiBase={API_BASE} token={token} onCartUpdate={(c) => setCart(c)} />
    </div>
  );
}
