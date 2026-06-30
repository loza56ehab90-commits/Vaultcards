import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  serverTimestamp,
} from "firebase/firestore";
import { auth } from "./firebase";

/* ═══════════════════════════════════════════════════════════════════════
   VAULTCARDS — with Firebase Authentication + Firestore
   ───────────────────────────────────────────────────────────────────────
   PASTE YOUR FIREBASE CONFIG BELOW (Firebase Console → Project Settings
   → General → Your apps → SDK setup and configuration).

   Auth: real Firebase Email/Password accounts — Firebase manages the
         credentials, password hashing, and session tokens for you.
   Data: each user gets a Firestore document at users/{uid} holding
         { name, email, createdAt } — this is their "profile".
   Session: handled automatically by onAuthStateChanged, which persists
            across refreshes via Firebase's own local storage — no
            custom session/expiry logic needed.
   ═══════════════════════════════════════════════════════════════════════ */

const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

// Avoids "Firebase App already exists" errors on hot-reload.
const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);

const db = getFirestore(firebaseApp);

// ── CONSTANTS ────────────────────────────────────────────────────────────────

const PRODUCTS = [
  { id: 1, name: "Steam Wallet", platform: "Steam / PC Gaming", emoji: "🎮", bg: "#1b2838", cat: "gaming", values: [5, 10, 20, 50, 100], region: "Global" },
  { id: 2, name: "PlayStation Network", platform: "PS4 / PS5 / PSP", emoji: "🎮", bg: "#003087", cat: "console", values: [10, 20, 50, 100], region: "US/EU/UK" },
  { id: 3, name: "Google Play", platform: "Android / Chrome OS", emoji: "📱", bg: "#0f9d58", cat: "mobile", values: [5, 10, 25, 50, 100], region: "Global" },
  { id: 4, name: "Apple App Store", platform: "iOS / macOS", emoji: "🍎", bg: "#1c1c1e", cat: "mobile", values: [15, 25, 50, 100], region: "Global" },
  { id: 5, name: "Xbox Gift Card", platform: "Xbox / Windows / PC", emoji: "🕹️", bg: "#107c10", cat: "console", values: [10, 25, 50, 100], region: "US/EU" },
  { id: 6, name: "Nintendo eShop", platform: "Switch / 3DS", emoji: "🔴", bg: "#e4000f", cat: "console", values: [10, 20, 35, 50], region: "US/EU/JP" },
  { id: 7, name: "Steam Points", platform: "Steam Store", emoji: "⭐", bg: "#c6d4df", cat: "points", values: [1.49, 2.99, 4.99, 9.99], region: "Global" },
  { id: 8, name: "PlayStation Stars", platform: "PS Loyalty Program", emoji: "⭐", bg: "#00439c", cat: "points", values: [5, 10, 20, 50], region: "US/EU" },
  { id: 9, name: "Roblox", platform: "Roblox Platform", emoji: "🧱", bg: "#e2231a", cat: "gaming", values: [5, 10, 25, 50], region: "Global" },
  { id: 10, name: "Xbox Game Pass", platform: "Xbox / PC Monthly", emoji: "🎯", bg: "#0e7a0d", cat: "gaming", values: [9.99, 14.99, 29.99], region: "US/UK/AU" },
  { id: 11, name: "Fortnite V-Bucks", platform: "Epic Games / Fortnite", emoji: "💠", bg: "#1d3461", cat: "gaming", values: [7.99, 15.99, 23.99, 79.99], region: "Global" },
  { id: 12, name: "iTunes / Apple TV", platform: "Apple Entertainment", emoji: "🎵", bg: "#fc3c44", cat: "mobile", values: [15, 30, 50], region: "Global" },
];
const CATEGORIES = ["all", "gaming", "mobile", "points", "console"];
const FEATURES = [
  { icon: "⚡", name: "Instant Delivery", desc: "Gift codes delivered within seconds of payment confirmation.", tag: "Functional" },
  { icon: "🎛️", name: "Flexible Values", desc: "Preset denominations for any supported card type.", tag: "Functional" },
  { icon: "📡", name: "Automated Tracking", desc: "Real-time order status with timestamped audit trail.", tag: "Functional" },
  { icon: "🔌", name: "API Integration", desc: "REST API, Webhooks, OAuth2 and full documentation.", tag: "Functional" },
  { icon: "🌍", name: "Region Selection", desc: "Cards in 50+ regional markets, auto-detect or manual.", tag: "Functional" },
  { icon: "🛡️", name: "Fraud Prevention", desc: "AI fraud scoring, fingerprinting, velocity checks, 3DS.", tag: "Non-Functional" },
  { icon: "✅", name: "Error Prevention", desc: "Live form validation, email checks, confirmation prompts.", tag: "Non-Functional" },
  { icon: "📱", name: "Mobile Wallet Compatible", desc: "Pay via Apple Pay, Google Pay, or Samsung Pay.", tag: "Non-Functional" },
  { icon: "📈", name: "Scalability", desc: "Auto-scaling cloud infrastructure with zero downtime.", tag: "Non-Functional" },
];
const REGIONS = ["United States (USD)", "United Kingdom (GBP)", "European Union (EUR)", "Egypt (EGP)", "Australia (AUD)", "Canada (CAD)", "Saudi Arabia (SAR)", "UAE (AED)", "Turkey (TRY)", "Global"];

// ── AUTH UTILITIES ───────────────────────────────────────────────────────────
// Firebase Auth handles credentials & sessions. We only need a small helper
// to read/write each user's profile document in Firestore (users/{uid}).

async function writeUserProfile(uid, { name, email }) {
  await setDoc(doc(db, "users", uid), {
    name,
    email: email.toLowerCase(),
    createdAt: serverTimestamp(),
  });
}

async function readUserProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

// Maps raw Firebase error codes to friendly messages for the UI.
function friendlyAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/email-already-in-use") return "An account with that email already exists.";
  if (code === "auth/invalid-email") return "Enter a valid email address.";
  if (code === "auth/weak-password") return "Password should be at least 6 characters.";
  if (code === "auth/user-not-found") return "No account found with that email.";
  if (code === "auth/wrong-password" || code === "auth/invalid-credential") return "Incorrect email or password.";
  if (code === "auth/too-many-requests") return "Too many attempts. Please wait and try again.";
  if (code === "auth/network-request-failed") return "Network error — check your connection.";
  return "Something went wrong. Please try again.";
}

// ── CUSTOM HOOK: useAuth ─────────────────────────────────────────────────────

function useAuth() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // onAuthStateChanged fires immediately with the current session (if any)
  // and again on every sign-in/sign-out. Firebase persists the session
  // itself (localStorage under the hood) — no manual expiry logic needed.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        const profile = await readUserProfile(fbUser.uid);
        setUser({
          id: fbUser.uid,
          name: profile?.name || fbUser.displayName || "Member",
          email: fbUser.email,
          createdAt: profile?.createdAt?.toDate?.()?.toISOString() || new Date().toISOString(),
        });
      } else {
        setUser(null);
      }
      setAuthLoading(false);
    });
    return unsubscribe;
  }, []);

  const register = useCallback(async ({ name, email, password }) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.toLowerCase(), password);
      await updateProfile(cred.user, { displayName: name });
      await writeUserProfile(cred.user.uid, { name, email });
      setUser({ id: cred.user.uid, name, email: email.toLowerCase(), createdAt: new Date().toISOString() });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: friendlyAuthError(err) };
    }
  }, []);

  const login = useCallback(async ({ email, password }) => {
    try {
      const cred = await signInWithEmailAndPassword(auth, email.toLowerCase(), password);
      const profile = await readUserProfile(cred.user.uid);
      setUser({
        id: cred.user.uid,
        name: profile?.name || cred.user.displayName || "Member",
        email: cred.user.email,
        createdAt: profile?.createdAt?.toDate?.()?.toISOString() || new Date().toISOString(),
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: friendlyAuthError(err) };
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
    setUser(null);
  }, []);

  return { user, authLoading, login, register, logout };
}

// ── CUSTOM HOOK: useToast ────────────────────────────────────────────────────

function useToast() {
  const [toast, setToast] = useState(null);
  const timerRef = useRef(null);
  const showToast = useCallback((icon, title, sub) => {
    clearTimeout(timerRef.current);
    setToast({ icon, title, sub });
    timerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);
  return { toast, showToast };
}

// ── CUSTOM HOOK: useCart ─────────────────────────────────────────────────────

function useCart() {
  const [cart, setCart] = useState([]);
  const addItem = useCallback((product, value) => setCart(p => [...p, { ...product, value, cartId: Date.now() }]), []);
  const removeItem = useCallback((cartId) => setCart(p => p.filter(i => i.cartId !== cartId)), []);
  const clearCart = useCallback(() => setCart([]), []);
  const total = useMemo(() => cart.reduce((s, i) => s + i.value, 0), [cart]);
  return { cart, addItem, removeItem, clearCart, total };
}

// ── CUSTOM HOOK: useFilter ───────────────────────────────────────────────────

function useFilter(products) {
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return products.filter(p => (category === "all" || p.cat === category) && (!q || p.name.toLowerCase().includes(q) || p.platform.toLowerCase().includes(q)));
  }, [products, category, query]);
  return { filtered, category, setCategory, query, setQuery };
}

// ── UTILS ────────────────────────────────────────────────────────────────────

const generateCode = () => { const c = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const s = () => Array.from({ length: 4 }, () => c[Math.floor(Math.random() * c.length)]).join(""); return [s(), s(), s(), s()].join("-"); };
const generateOrderId = () => `VC-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 99999)).padStart(5, "0")}`;
const fmt = t => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// ── COMPONENT: AuthModal ─────────────────────────────────────────────────────

function AuthModal({ isOpen, onClose, onLogin, onRegister, onSuccess }) {
  const [tab, setTab] = useState("login");
  const [fields, setFields] = useState({ name: "", email: "", password: "", confirmPassword: "" });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleChange = f => e => { setFields(p => ({ ...p, [f]: e.target.value })); setErrors(p => ({ ...p, [f]: undefined })); setServerError(""); };
  const switchTab = t => { setTab(t); setFields({ name: "", email: "", password: "", confirmPassword: "" }); setErrors({}); setServerError(""); };

  const validate = () => {
    const e = {};
    if (tab === "register" && (!fields.name.trim() || fields.name.trim().split(" ").length < 2)) e.name = "Enter your full name (first and last).";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) e.email = "Enter a valid email address.";
    if (!fields.password || (tab === "register" && fields.password.length < 6)) e.password = tab === "register" ? "At least 6 characters required." : "Password is required.";
    if (tab === "register" && fields.password !== fields.confirmPassword) e.confirmPassword = "Passwords do not match.";
    setErrors(e); return Object.keys(e).length === 0;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    setLoading(true); setServerError("");
    const result = tab === "login" ? await onLogin({ email: fields.email, password: fields.password }) : await onRegister({ name: fields.name.trim(), email: fields.email, password: fields.password });
    setLoading(false);
    if (result.ok) { onSuccess(tab); onClose(); } else setServerError(result.error);
  };

  if (!isOpen) return null;
  return (
    <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ ...S.modal, maxWidth: 420 }} role="dialog" aria-modal="true">
        <button style={S.modalClose} onClick={onClose}>✕</button>

        <div style={{ display: "flex", borderBottom: "1px solid var(--border)", marginBottom: "1.5rem" }}>
          {["login", "register"].map(t => (
            <button key={t} onClick={() => switchTab(t)} style={{
              flex: 1, padding: "0.75rem", border: "none", background: "transparent",
              color: tab === t ? "var(--accent-bright)" : "var(--text-muted)", fontWeight: tab === t ? 700 : 500, fontSize: "0.9rem", cursor: "pointer",
              borderBottom: tab === t ? "2px solid var(--accent)" : "2px solid transparent", marginBottom: -1, transition: "all 0.2s"
            }}>
              {t === "login" ? "Sign In" : "Create Account"}
            </button>
          ))}
        </div>

        <div style={{ textAlign: "center", marginBottom: "1.5rem" }}>
          <div style={{ fontSize: "2rem", marginBottom: 8 }}>{tab === "login" ? "👋" : "🎉"}</div>
          <div style={{ fontWeight: 700, fontSize: "1.15rem" }}>{tab === "login" ? "Welcome back" : "Join VaultCards"}</div>
          <div style={{ color: "var(--text-muted)", fontSize: "0.8rem", marginTop: 4 }}>
            {tab === "login" ? "Sign in to your account to continue" : "Create a free account to start shopping"}
          </div>
        </div>

        {serverError && <div style={{ background: "var(--red-bg)", border: "1px solid rgba(255,82,82,0.3)", borderRadius: "var(--radius-sm)", padding: "10px 14px", color: "var(--red)", fontSize: "0.85rem", marginBottom: "1rem" }}>⚠️ {serverError}</div>}

        {tab === "register" && (
          <div style={S.fg}>
            <label htmlFor="auth-name" style={S.fl}>Full Name</label>
            <input id="auth-name" type="text" value={fields.name} onChange={handleChange("name")} onKeyDown={e => e.key === "Enter" && handleSubmit()} placeholder="Alex Johnson" autoComplete="name" style={{ ...S.fi, ...(errors.name ? S.fie : {}) }} />
            {errors.name && <div style={S.fe}>{errors.name}</div>}
          </div>
        )}

        <div style={S.fg}>
          <label htmlFor="auth-email" style={S.fl}>Email Address</label>
          <input id="auth-email" type="email" value={fields.email} onChange={handleChange("email")} onKeyDown={e => e.key === "Enter" && handleSubmit()} placeholder="alex@email.com" autoComplete="email" style={{ ...S.fi, ...(errors.email ? S.fie : {}) }} />
          {errors.email && <div style={S.fe}>{errors.email}</div>}
        </div>

        <div style={S.fg}>
          <label htmlFor="auth-pw" style={S.fl}>Password</label>
          <input id="auth-pw" type="password" value={fields.password} onChange={handleChange("password")} onKeyDown={e => e.key === "Enter" && handleSubmit()} placeholder={tab === "register" ? "At least 6 characters" : "Your password"} autoComplete={tab === "login" ? "current-password" : "new-password"} style={{ ...S.fi, ...(errors.password ? S.fie : {}) }} />
          {errors.password && <div style={S.fe}>{errors.password}</div>}
        </div>

        {tab === "register" && (
          <div style={S.fg}>
            <label htmlFor="auth-cpw" style={S.fl}>Confirm Password</label>
            <input id="auth-cpw" type="password" value={fields.confirmPassword} onChange={handleChange("confirmPassword")} onKeyDown={e => e.key === "Enter" && handleSubmit()} placeholder="Retype password" autoComplete="new-password" style={{ ...S.fi, ...(errors.confirmPassword ? S.fie : {}) }} />
            {errors.confirmPassword && <div style={S.fe}>{errors.confirmPassword}</div>}
          </div>
        )}

        <button style={{ ...S.btnBuy, opacity: loading ? 0.7 : 1 }} onClick={handleSubmit} disabled={loading}>
          {loading ? "⏳ Please wait…" : tab === "login" ? "Sign In →" : "Create Account →"}
        </button>

        <p style={{ textAlign: "center", color: "var(--text-muted)", fontSize: "0.75rem", marginTop: "1.2rem" }}>
          {tab === "login" ? <>Don't have an account?{" "}<button onClick={() => switchTab("register")} style={{ background: "none", border: "none", color: "var(--accent-bright)", cursor: "pointer", fontSize: "0.75rem", padding: 0 }}>Create one</button></>
            : <>Already have an account?{" "}<button onClick={() => switchTab("login")} style={{ background: "none", border: "none", color: "var(--accent-bright)", cursor: "pointer", fontSize: "0.75rem", padding: 0 }}>Sign in</button></>}
        </p>
      </div>
    </div>
  );
}

// ── COMPONENT: UserMenu ──────────────────────────────────────────────────────

function UserMenu({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const initials = user.name.split(" ").map(w => w[0]).join("").substring(0, 2).toUpperCase();
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => setOpen(o => !o)} style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--card)", border: "1px solid var(--border)", color: "var(--text)", padding: "6px 12px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.875rem" }} aria-label="Account menu">
        <span style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "white", flexShrink: 0 }}>{initials}</span>
        <span style={{ maxWidth: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.name.split(" ")[0]}</span>
        <span style={{ fontSize: 10, color: "var(--text-muted)" }}>▼</span>
      </button>
      {open && (
        <div style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 200, background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: "0.5rem", minWidth: 200, boxShadow: "0 8px 30px rgba(0,0,0,0.4)" }}>
          <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", marginBottom: 4 }}>
            <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{user.name}</div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.75rem", marginTop: 2 }}>{user.email}</div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.7rem", marginTop: 2 }}>Member since {new Date(user.createdAt).toLocaleDateString()}</div>
          </div>
          <button onClick={() => { setOpen(false); onLogout(); }} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "var(--red)", padding: "8px 12px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.85rem" }}>🚪 Sign Out</button>
        </div>
      )}
    </div>
  );
}

// ── COMPONENT: Navbar ────────────────────────────────────────────────────────

function Navbar({ cartCount, onCartOpen, user, authLoading, onLoginClick, onLogout }) {
  return (
    <nav style={S.nav}>
      <div style={S.navLogo}>🎮 Vault<span style={{ color: "var(--accent-bright)" }}>Cards</span></div>
      <div style={S.navLinks}>
        {[["shop", "Shop"], ["features", "Features"], ["track", "Track Order"]].map(([id, label]) => (
          <a key={id} href={`#${id}`} style={S.navLink} onClick={e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }) }}>{label}</a>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        {authLoading ? <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>…</span>
          : user ? <UserMenu user={user} onLogout={onLogout} />
            : <button style={S.btnGhost} onClick={onLoginClick}>Login</button>}
        <button style={S.cartBtn} onClick={onCartOpen} aria-label={`Cart, ${cartCount} items`}>
          🛒 Cart {cartCount > 0 && <span style={S.cartCount}>{cartCount}</span>}
        </button>
      </div>
    </nav>
  );
}

// ── COMPONENT: Hero ──────────────────────────────────────────────────────────

function Hero({ user, onLoginClick }) {
  return (
    <section style={S.hero}>
      <div style={S.heroTag}><span style={S.pulseDot} /> Instant Delivery Available</div>
      <h1 style={S.heroH1}>The fastest way to get<br /><em style={{ fontStyle: "normal", color: "var(--accent-bright)" }}>digital gift cards</em></h1>
      <p style={S.heroP}>Steam, PlayStation, Google Play, Apple, Xbox, Nintendo — top up your favourite platforms instantly, securely, worldwide.</p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
        <button style={{ ...S.btnLarge, ...S.btnAccentLg }} onClick={() => document.getElementById("shop")?.scrollIntoView({ behavior: "smooth" })}>Browse Cards ↓</button>
        {!user && <button style={{ ...S.btnLarge, ...S.btnOutlineLg }} onClick={onLoginClick}>Create Account</button>}
      </div>
    </section>
  );
}

function StatsBar() {
  return (
    <div style={S.statsBar}>
      {[["2M+", "Cards delivered"], ["<2s", "Average delivery"], ["50+", "Regions supported"], ["99.9%", "Uptime"]].map(([num, label]) => (
        <div key={label} style={{ textAlign: "center" }}>
          <div style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--accent-bright)" }}>{num}</div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>{label}</div>
        </div>
      ))}
    </div>
  );
}

function ProductCard({ product, onAddToCart }) {
  const [sel, setSel] = useState(product.values[1] ?? product.values[0]);
  return (
    <div style={S.productCard}>
      <div style={{ ...S.cardBanner, background: product.bg }}>
        <span style={{ position: "relative", zIndex: 1, fontSize: "2.8rem", filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.4))" }}>{product.emoji}</span>
        <span style={S.instantBadge}>⚡ Instant</span>
        <span style={S.regionBadge}>{product.region}</span>
      </div>
      <div style={{ padding: 14 }}>
        <div style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: 4 }}>{product.name}</div>
        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 10 }}>{product.platform}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          {product.values.map(v => <button key={v} onClick={() => setSel(v)} style={{ ...S.valueChip, ...(v === sel ? S.valueChipSelected : {}) }}>${v}</button>)}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: "1.1rem", fontWeight: 800 }}>${sel.toFixed(2)}</span>
          <button style={S.addBtn} onClick={e => { e.stopPropagation(); onAddToCart(product, sel); }}>Add to cart</button>
        </div>
      </div>
    </div>
  );
}

function ProductGrid({ products, onAddToCart }) {
  if (!products.length) return <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "3rem 1rem" }}>No cards match your search.</div>;
  return <div style={S.productGrid}>{products.map(p => <ProductCard key={p.id} product={p} onAddToCart={onAddToCart} />)}</div>;
}

function FilterBar({ category, onCategoryChange, query, onQueryChange }) {
  return (
    <>
      <div style={S.sectionHeader}>
        <span style={{ fontSize: "1.3rem", fontWeight: 700 }}>Gift Cards</span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {CATEGORIES.map(cat => <button key={cat} style={{ ...S.filterBtn, ...(cat === category ? S.filterBtnActive : {}) }} onClick={() => onCategoryChange(cat)}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</button>)}
        </div>
      </div>
      <div style={S.searchBar}>
        <span style={{ color: "var(--text-muted)" }}>🔍</span>
        <input type="text" value={query} onChange={e => onQueryChange(e.target.value)} placeholder="Search Steam, PSN, Apple, Xbox..." style={S.searchInput} />
      </div>
    </>
  );
}

function FeaturesSection() {
  return (
    <section id="features" style={{ marginTop: "4rem" }}>
      <div style={S.sectionHeader}><span style={{ fontSize: "1.3rem", fontWeight: 700 }}>Platform Features</span></div>
      <div style={S.featuresGrid}>
        {FEATURES.map(({ icon, name, desc, tag }) => (
          <div key={name} style={S.featureCard}>
            <div style={{ fontSize: "1.6rem", marginBottom: 10 }}>{icon}</div>
            <div style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: 6 }}>{name}</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-sub)", lineHeight: 1.6 }}>{desc}</div>
            <span style={{ ...S.featureTag, ...(tag === "Functional" ? S.tagFunc : S.tagNonfunc) }}>{tag}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TrackingSection() {
  const [trackId, setTrackId] = useState(""); const [steps, setSteps] = useState(null);
  const handleTrack = () => {
    if (!trackId.trim()) return;
    const n = Date.now();
    setSteps([{ label: "Order received", time: fmt(n - 300000), status: "done" }, { label: "Payment verified", time: fmt(n - 240000), status: "done" }, { label: "Fraud check passed", time: fmt(n - 180000), status: "done" }, { label: "Code generated", time: fmt(n - 120000), status: "done" }, { label: "Delivered to email", time: fmt(n - 60000), status: "active" }]);
  };
  return (
    <section id="track" style={S.trackingSection}>
      <div style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: "1rem" }}>📦 Track Your Order</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: "1.5rem" }}>
        <input type="text" value={trackId} onChange={e => setTrackId(e.target.value)} placeholder="Enter your order ID (e.g. VC-2025-00142)" maxLength={20} style={S.trackInput} />
        <button style={S.trackBtn} onClick={handleTrack}>Track</button>
      </div>
      {steps && <div style={{ display: "flex", flexDirection: "column" }}>{steps.map(({ label, time, status }, i) => (
        <div key={label} style={{ display: "flex", gap: 14, alignItems: "flex-start", paddingBottom: 20, position: "relative" }}>
          {i < steps.length - 1 && <div style={{ position: "absolute", left: 11, top: 24, bottom: 0, width: 1, background: "var(--border)" }} />}
          <div style={{ ...S.stepDot, background: status === "done" ? "var(--green)" : status === "active" ? "var(--accent)" : "var(--border)", color: status === "done" ? "#000" : "#fff" }}>{status === "done" ? "✓" : status === "active" ? "…" : "·"}</div>
          <div><div style={{ fontSize: "0.85rem", fontWeight: 600 }}>{label}</div><div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>{time}</div></div>
        </div>
      ))}</div>}
    </section>
  );
}

function CartPanel({ isOpen, cart, total, onRemove, onClose, onCheckout }) {
  return (
    <div style={{ ...S.cartPanel, transform: isOpen ? "translateX(0)" : "translateX(100%)" }} role="dialog" aria-label="Shopping cart">
      <div style={S.cartHeader}>
        <h3 style={{ fontSize: "1.1rem", fontWeight: 700 }}>Your Cart</h3>
        <button style={S.cartClose} onClick={onClose} aria-label="Close cart">✕</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto" }}>
        {!cart.length ? <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "3rem 1rem", fontSize: "0.9rem" }}>Your cart is empty.<br />Add some gift cards!</div>
          : cart.map(item => (
            <div key={item.cartId} style={S.cartItem}>
              <div style={S.cartItemIcon}>{item.emoji}</div>
              <div style={{ flex: 1 }}><div style={{ fontSize: "0.85rem", fontWeight: 600 }}>{item.name}</div><div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{item.region} · Instant</div></div>
              <div style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--accent-bright)" }}>${item.value.toFixed(2)}</div>
              <button style={S.cartRemove} onClick={() => onRemove(item.cartId)} aria-label={`Remove ${item.name}`}>✕</button>
            </div>
          ))}
      </div>
      <div style={{ borderTop: "1px solid var(--border)", paddingTop: "1.2rem", marginTop: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: "1rem", marginBottom: "1rem" }}><span>Total</span><span>${total.toFixed(2)}</span></div>
        <button style={S.checkoutBtn} onClick={onCheckout}>Checkout →</button>
      </div>
    </div>
  );
}

function OrderModal({ isOpen, orderContext, onClose, onSuccess }) {
  const [fields, setFields] = useState({ name: "", email: "", emailConfirm: "", region: "", currency: "USD", card: "", expiry: "", cvv: "" });
  const [errors, setErrors] = useState({}); const [processing, setProcessing] = useState(false); const [result, setResult] = useState(null);
  const hc = f => e => { let v = e.target.value; if (f === "card") v = v.replace(/\D/g, "").substring(0, 16).replace(/.{1,4}/g, (m, o) => o ? " " + m : m); if (f === "expiry") { v = v.replace(/\D/g, "").substring(0, 4); if (v.length >= 3) v = v.slice(0, 2) + "/" + v.slice(2); } if (f === "cvv") v = v.replace(/\D/g, "").substring(0, 3); setFields(p => ({ ...p, [f]: v })); setErrors(p => ({ ...p, [f]: undefined })); };
  const validate = () => { const e = {}; if (!fields.name.trim() || fields.name.trim().split(" ").length < 2) e.name = "Enter your full name."; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) e.email = "Valid email required."; if (fields.email !== fields.emailConfirm) e.emailConfirm = "Emails don't match."; if (!fields.region) e.region = "Select a region."; if (!/^\d{16}$/.test(fields.card.replace(/\s/g, ""))) e.card = "16-digit card required."; if (!/^\d{2}\/\d{2}$/.test(fields.expiry)) e.expiry = "Invalid expiry."; if (!/^\d{3}$/.test(fields.cvv)) e.cvv = "3-digit CVV required."; setErrors(e); return !Object.keys(e).length; };
  const handleSubmit = () => { if (!validate()) return; setProcessing(true); setTimeout(() => { setResult({ code: generateCode(), orderId: generateOrderId() }); setProcessing(false); onSuccess(); }, 2200); };
  const handleClose = () => { setFields({ name: "", email: "", emailConfirm: "", region: "", currency: "USD", card: "", expiry: "", cvv: "" }); setErrors({}); setResult(null); setProcessing(false); onClose(); };
  if (!isOpen) return null;
  return (
    <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) handleClose(); }}>
      <div style={S.modal} role="dialog" aria-modal="true">
        <button style={S.modalClose} onClick={handleClose}>✕</button>
        {result ? (
          <div style={{ textAlign: "center", padding: "2rem 0" }}>
            <div style={{ fontSize: "3rem", marginBottom: "1rem" }}>✅</div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--green)", marginBottom: "0.5rem" }}>Payment Successful!</div>
            <p style={{ color: "var(--text-sub)", fontSize: "0.9rem" }}>Your gift card code:</p>
            <div style={S.successCode}>{result.code}</div>
            <button style={S.successCopy} onClick={() => navigator.clipboard.writeText(result.code)}>📋 Copy Code</button>
            <p style={{ color: "var(--text-muted)", fontSize: "0.75rem", marginTop: "1rem" }}>Order ID: <span style={{ color: "var(--text-sub)" }}>{result.orderId}</span></p>
            <button style={{ ...S.btnBuy, marginTop: "1rem" }} onClick={handleClose}>Continue Shopping</button>
          </div>
        ) : (
          <>
            <div style={{ fontSize: "1.2rem", fontWeight: 800, marginBottom: "1.5rem" }}>Complete Your Order</div>
            <div style={S.orderSummary}>
              {[["Product", orderContext?.name ?? "Cart"], ["Region", orderContext?.region ?? "Multiple"], ["Delivery", "⚡ Instant (email)"], ["Total", `$${orderContext?.total?.toFixed(2) ?? "—"}`]].map(([l, v], i) => (
                <div key={l} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", padding: "4px 0", ...(i === 3 ? { fontWeight: 700, fontSize: "1rem", borderTop: "1px solid var(--border)", marginTop: 8, paddingTop: 10 } : {}) }}>
                  <span>{l}</span><span style={i === 2 ? { color: "var(--green)" } : i === 3 ? { color: "var(--accent-bright)" } : {}}>{v}</span>
                </div>
              ))}
            </div>
            {[{ id: "name", label: "Full Name", type: "text", ph: "Alex Johnson" }, { id: "email", label: "Email — code sent here", type: "email", ph: "alex@email.com" }, { id: "emailConfirm", label: "Confirm Email", type: "email", ph: "Retype email" }].map(({ id, label, type, ph }) => (
              <div key={id} style={S.fg}><label htmlFor={`o-${id}`} style={S.fl}>{label}</label><input id={`o-${id}`} type={type} value={fields[id]} onChange={hc(id)} placeholder={ph} style={{ ...S.fi, ...(errors[id] ? S.fie : {}) }} />{errors[id] && <div style={S.fe}>{errors[id]}</div>}</div>
            ))}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div style={S.fg}><label htmlFor="o-region" style={S.fl}>Region</label><select id="o-region" value={fields.region} onChange={hc("region")} style={{ ...S.fi, ...(errors.region ? S.fie : {}), appearance: "none" }}><option value="">Select…</option>{REGIONS.map(r => <option key={r}>{r}</option>)}</select>{errors.region && <div style={S.fe}>{errors.region}</div>}</div>
              <div style={S.fg}><label htmlFor="o-cur" style={S.fl}>Currency</label><select id="o-cur" value={fields.currency} onChange={hc("currency")} style={{ ...S.fi, appearance: "none" }}>{["USD", "GBP", "EUR", "EGP", "AUD", "CAD", "SAR", "AED", "TRY"].map(c => <option key={c}>{c}</option>)}</select></div>
            </div>
            <div style={S.fg}><label htmlFor="o-card" style={S.fl}>Card Number</label><input id="o-card" type="text" value={fields.card} onChange={hc("card")} placeholder="1234 5678 9012 3456" maxLength={19} style={{ ...S.fi, ...(errors.card ? S.fie : {}) }} />{errors.card && <div style={S.fe}>{errors.card}</div>}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[{ id: "expiry", label: "Expiry", ph: "MM/YY", ml: 5 }, { id: "cvv", label: "CVV", ph: "•••", ml: 3 }].map(({ id, label, ph, ml }) => (
                <div key={id} style={S.fg}><label htmlFor={`o-${id}`} style={S.fl}>{label}</label><input id={`o-${id}`} type="text" value={fields[id]} onChange={hc(id)} placeholder={ph} maxLength={ml} style={{ ...S.fi, ...(errors[id] ? S.fie : {}) }} />{errors[id] && <div style={S.fe}>{errors[id]}</div>}</div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
              {["🔒 SSL Encrypted", "✅ Fraud Protected", "⚡ Instant Delivery"].map(c => <div key={c} style={S.secChip}>{c}</div>)}
            </div>
            <button style={{ ...S.btnBuy, opacity: processing ? 0.7 : 1 }} onClick={handleSubmit} disabled={processing}>{processing ? "🔒 Processing…" : "Pay & Get Code Instantly →"}</button>
          </>
        )}
      </div>
    </div>
  );
}

function Toast({ toast }) {
  return (
    <div style={{ ...S.toast, ...(toast ? S.toastVis : {}) }} role="status" aria-live="polite">
      {toast && <><span style={{ fontSize: "1.2rem" }}>{toast.icon}</span><div><div style={{ fontWeight: 700, color: "var(--text)", fontSize: "0.85rem" }}>{toast.title}</div><div style={{ color: "var(--text-sub)", fontSize: "0.8rem" }}>{toast.sub}</div></div></>}
    </div>
  );
}

// ── ROOT APP ─────────────────────────────────────────────────────────────────

export default function App() {
  const { user, authLoading, login, register, logout } = useAuth();
  const { cart, addItem, removeItem, clearCart, total } = useCart();
  const { toast, showToast } = useToast();
  const { filtered, category, setCategory, query, setQuery } = useFilter(PRODUCTS);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderCtx, setOrderCtx] = useState(null);

  const handleAddToCart = useCallback((product, value) => { addItem(product, value); showToast("🛒", `${product.name} added`, `$${value.toFixed(2)} — ${product.region}`); }, [addItem, showToast]);
  const handleCheckout = () => {
    if (!cart.length) { showToast("⚠️", "Cart is empty", "Add items before checkout"); return; }
    if (!user) { showToast("🔒", "Please sign in", "Create a free account to checkout"); setAuthOpen(true); return; }
    setOrderCtx({ name: "Cart Checkout", region: "Multiple", total }); setCartOpen(false); setOrderOpen(true);
  };
  const handleAuthSuccess = type => showToast("✅", type === "register" ? "Account created!" : "Welcome back!", "You're now signed in.");
  const handleLogout = async () => { await logout(); showToast("👋", "Signed out", "See you next time!"); };

  return (
    <div style={{ "--bg": "#0a0a0f", "--surface": "#12121a", "--card": "#1a1a28", "--card-hover": "#1e1e30", "--border": "#2a2a40", "--border-glow": "#5b3ff8", "--text": "#f0f0ff", "--text-sub": "#9090b0", "--text-muted": "#5a5a7a", "--accent": "#7c5cfc", "--accent-bright": "#9d7dff", "--accent-glow": "rgba(124,92,252,0.18)", "--green": "#22d17a", "--green-bg": "rgba(34,209,122,0.12)", "--red": "#ff5252", "--red-bg": "rgba(255,82,82,0.12)", "--radius": "14px", "--radius-sm": "8px", background: "var(--bg)", color: "var(--text)", fontFamily: "'Segoe UI',system-ui,-apple-system,sans-serif", minHeight: "100vh", overflowX: "hidden" }}>
      <Navbar cartCount={cart.length} onCartOpen={() => setCartOpen(true)} user={user} authLoading={authLoading} onLoginClick={() => setAuthOpen(true)} onLogout={handleLogout} />
      <Hero user={user} onLoginClick={() => setAuthOpen(true)} />
      <StatsBar />
      <main id="shop" style={{ maxWidth: 1200, margin: "0 auto", padding: "3rem 2rem" }}>
        <FilterBar category={category} onCategoryChange={setCategory} query={query} onQueryChange={setQuery} />
        <ProductGrid products={filtered} onAddToCart={handleAddToCart} />
        <FeaturesSection />
        <TrackingSection />
      </main>
      <footer style={{ textAlign: "center", padding: "2rem", borderTop: "1px solid var(--border)", color: "var(--text-muted)", fontSize: "0.8rem", marginTop: "4rem" }}>
        <p>© 2025 VaultCards &nbsp;|&nbsp; <a href="#" style={{ color: "var(--text-sub)" }}>Privacy</a> &nbsp;|&nbsp; <a href="#" style={{ color: "var(--text-sub)" }}>Terms</a></p>
        <p style={{ marginTop: 6 }}>🔒 256-bit SSL &nbsp;•&nbsp; PCI DSS Compliant</p>
      </footer>
      <CartPanel isOpen={cartOpen} cart={cart} total={total} onRemove={removeItem} onClose={() => setCartOpen(false)} onCheckout={handleCheckout} />
      {cartOpen && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 149 }} onClick={() => setCartOpen(false)} />}
      <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} onLogin={login} onRegister={register} onSuccess={handleAuthSuccess} />
      <OrderModal isOpen={orderOpen} orderContext={orderCtx} onClose={() => setOrderOpen(false)} onSuccess={clearCart} />
      <Toast toast={toast} />
      <style>{"@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.5;transform:scale(1.4)}}"}</style>
    </div>
  );
}

// ── STYLES ───────────────────────────────────────────────────────────────────

const S = {
  nav: { position: "sticky", top: 0, zIndex: 100, background: "rgba(10,10,15,0.92)", backdropFilter: "blur(16px)", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2rem", height: 64 },
  navLogo: { fontSize: "1.25rem", fontWeight: 700, color: "var(--text)", display: "flex", alignItems: "center", gap: 8 },
  navLinks: { display: "flex", gap: "2rem" },
  navLink: { color: "var(--text-sub)", textDecoration: "none", fontSize: "0.9rem" },
  btnGhost: { background: "transparent", border: "1px solid var(--border)", color: "var(--text-sub)", padding: "8px 18px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.875rem" },
  cartBtn: { position: "relative", background: "var(--card)", border: "1px solid var(--border)", color: "var(--text)", padding: "8px 16px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.875rem" },
  cartCount: { position: "absolute", top: -6, right: -6, background: "var(--accent)", color: "white", fontSize: 10, fontWeight: 700, width: 18, height: 18, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" },
  hero: { textAlign: "center", padding: "80px 2rem 60px", background: "radial-gradient(ellipse 80% 50% at 50% 0%, rgba(124,92,252,0.12) 0%, transparent 70%)" },
  heroTag: { display: "inline-flex", alignItems: "center", gap: 6, background: "var(--accent-glow)", border: "1px solid rgba(124,92,252,0.3)", color: "var(--accent-bright)", fontSize: "0.75rem", fontWeight: 600, padding: "5px 14px", borderRadius: 20, marginBottom: "1.5rem", letterSpacing: "0.05em", textTransform: "uppercase" },
  pulseDot: { display: "inline-block", width: 6, height: 6, background: "var(--green)", borderRadius: "50%", animation: "pulse 2s infinite" },
  heroH1: { fontSize: "clamp(2rem,5vw,3.5rem)", fontWeight: 800, lineHeight: 1.15, marginBottom: "1.25rem", letterSpacing: "-0.02em" },
  heroP: { color: "var(--text-sub)", fontSize: "1.05rem", maxWidth: 540, margin: "0 auto 2rem", lineHeight: 1.7 },
  btnLarge: { padding: "14px 32px", fontSize: "1rem", fontWeight: 700, borderRadius: "var(--radius)", border: "none", cursor: "pointer" },
  btnAccentLg: { background: "var(--accent)", color: "#fff", boxShadow: "0 0 30px rgba(124,92,252,0.35)" },
  btnOutlineLg: { background: "transparent", border: "1px solid var(--border)", color: "var(--text-sub)" },
  statsBar: { display: "flex", justifyContent: "center", gap: "3rem", flexWrap: "wrap", padding: "2rem", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)", background: "var(--surface)" },
  sectionHeader: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1.5rem", flexWrap: "wrap", gap: "1rem" },
  filterBtn: { background: "var(--card)", border: "1px solid var(--border)", color: "var(--text-sub)", padding: "6px 16px", borderRadius: 20, cursor: "pointer", fontSize: "0.8rem", fontWeight: 500 },
  filterBtnActive: { background: "var(--accent-glow)", borderColor: "var(--accent)", color: "var(--accent-bright)" },
  searchBar: { display: "flex", alignItems: "center", gap: 10, background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: "10px 16px", marginBottom: "2rem" },
  searchInput: { background: "transparent", border: "none", color: "var(--text)", fontSize: "0.9rem", flex: 1, outline: "none" },
  productGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px,1fr))", gap: 18 },
  productCard: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius)", overflow: "hidden", cursor: "pointer", transition: "all 0.25s" },
  cardBanner: { height: 110, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "2.8rem", position: "relative", overflow: "hidden" },
  instantBadge: { position: "absolute", top: 8, left: 8, zIndex: 1, background: "var(--green-bg)", color: "var(--green)", fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 4, border: "1px solid rgba(34,209,122,0.3)" },
  regionBadge: { position: "absolute", top: 8, right: 8, zIndex: 1, background: "rgba(0,0,0,0.65)", color: "var(--text-sub)", fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 4, border: "1px solid var(--border)" },
  valueChip: { background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text-sub)", padding: "4px 10px", borderRadius: 6, fontSize: "0.75rem", fontWeight: 600, cursor: "pointer" },
  valueChipSelected: { background: "var(--accent-glow)", borderColor: "var(--accent)", color: "var(--accent-bright)" },
  addBtn: { background: "var(--accent)", border: "none", color: "white", padding: "7px 16px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 },
  featuresGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px,1fr))", gap: 14, marginTop: "1.5rem" },
  featureCard: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: "1.25rem 1.5rem" },
  featureTag: { display: "inline-block", fontSize: "0.65rem", fontWeight: 600, padding: "2px 8px", borderRadius: 4, marginTop: 8 },
  tagFunc: { background: "rgba(124,92,252,0.15)", color: "var(--accent-bright)" },
  tagNonfunc: { background: "rgba(34,209,122,0.12)", color: "var(--green)" },
  trackingSection: { marginTop: "3rem", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: "2rem" },
  trackInput: { flex: 1, minWidth: 200, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)", padding: "10px 14px", borderRadius: "var(--radius-sm)", fontSize: "0.9rem", outline: "none" },
  trackBtn: { background: "var(--accent)", border: "none", color: "white", padding: "10px 24px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.9rem", fontWeight: 600 },
  stepDot: { width: 24, height: 24, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12 },
  cartPanel: { position: "fixed", right: 0, top: 0, bottom: 0, zIndex: 150, background: "var(--card)", borderLeft: "1px solid var(--border)", width: 360, transition: "transform 0.3s ease", display: "flex", flexDirection: "column", padding: "1.5rem" },
  cartHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" },
  cartClose: { background: "transparent", border: "none", color: "var(--text-sub)", fontSize: "1.2rem", cursor: "pointer" },
  cartItem: { display: "flex", gap: 12, padding: "12px 0", borderBottom: "1px solid var(--border)", alignItems: "center" },
  cartItemIcon: { width: 40, height: 40, borderRadius: "var(--radius-sm)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.3rem", background: "var(--bg)" },
  cartRemove: { background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "0.9rem", padding: 4 },
  checkoutBtn: { width: "100%", background: "var(--accent)", border: "none", color: "white", padding: 13, borderRadius: "var(--radius)", cursor: "pointer", fontSize: "0.95rem", fontWeight: 700 },
  overlay: { position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.75)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem" },
  modal: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 20, padding: "2rem", width: "100%", maxWidth: 500, position: "relative", maxHeight: "90vh", overflowY: "auto" },
  modalClose: { position: "absolute", top: "1rem", right: "1rem", background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text-sub)", width: 32, height: 32, borderRadius: "50%", cursor: "pointer", fontSize: "1rem", display: "flex", alignItems: "center", justifyContent: "center" },
  fg: { marginBottom: "1.1rem" },
  fl: { fontSize: "0.8rem", fontWeight: 600, color: "var(--text-sub)", marginBottom: 6, display: "block" },
  fi: { width: "100%", background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)", padding: "10px 14px", borderRadius: "var(--radius-sm)", fontSize: "0.9rem", outline: "none" },
  fie: { borderColor: "var(--red)" },
  fe: { fontSize: "0.75rem", color: "var(--red)", marginTop: 4 },
  orderSummary: { background: "var(--bg)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: "1rem", marginBottom: "1.25rem" },
  secChip: { display: "flex", alignItems: "center", gap: 5, background: "rgba(34,209,122,0.08)", border: "1px solid rgba(34,209,122,0.2)", color: "var(--green)", fontSize: "0.7rem", fontWeight: 600, padding: "4px 10px", borderRadius: 20 },
  btnBuy: { width: "100%", padding: 14, fontSize: "1rem", fontWeight: 700, background: "var(--accent)", color: "white", border: "none", borderRadius: "var(--radius)", cursor: "pointer", marginTop: "1rem" },
  successCode: { fontFamily: "monospace", fontSize: "1.1rem", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: "12px 20px", margin: "1rem 0", letterSpacing: "0.15em", color: "var(--accent-bright)", fontWeight: 700 },
  successCopy: { background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-sub)", padding: "8px 18px", borderRadius: "var(--radius-sm)", cursor: "pointer", fontSize: "0.85rem" },
  toast: { position: "fixed", bottom: 24, right: 24, zIndex: 300, background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: "14px 20px", display: "flex", alignItems: "center", gap: 12, boxShadow: "0 8px 30px rgba(0,0,0,0.4)", transform: "translateY(100px)", opacity: 0, transition: "all 0.35s cubic-bezier(0.34,1.56,0.64,1)", maxWidth: 320 },
  toastVis: { transform: "translateY(0)", opacity: 1 },
};

