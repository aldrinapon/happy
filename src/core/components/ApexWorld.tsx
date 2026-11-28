"use client";

/**
 * ApexWorld - the Apex app's CURRENT main screen, replicated for the site.
 * Layers: app-blue backdrop → clickable orb core (ring + particles, same tap
 * cycle) → ReasoningWeb (verbatim copy from the app: circuit traces, orbit
 * rings, the full asymmetric roster, ambient motes) → OrbStatusBar (equalizer
 * + STANDBY cluster at the bottom).
 * Clicking any node opens the site's AGENT OVERVIEW window template; the
 * orb's tap cycle drives the whole web (standby → processing → speaking).
 */

import { useEffect, useRef, useState } from "react";
import ApexHeroOrb, { type OrbState } from "./ApexHeroOrb";
import ReasoningWebJs from "./ReasoningWeb";
import ShaderBackgroundJs from "./ShaderBackground";
import OrbStatusBar from "./OrbStatusBar";

export type NodeSel = { name: string; key: string; color: string };

// the copied .jsx defaults onSelect to null, which TS infers as `null | undefined`
const ReasoningWeb = ReasoningWebJs as unknown as React.ComponentType<{
  state?: string; trace?: unknown; mode?: string; coreless?: boolean;
  onSelect?: (n: NodeSel) => void; light?: boolean;
}>;
const ShaderBackground = ShaderBackgroundJs as unknown as React.ComponentType<{
  opacity?: number; voiceActive?: boolean; gold?: boolean;
}>;
type AgentInfo = {
  role: string;
  caps: string[];
  asks?: string[];
  status: "online" | "standby" | "integration";
};

/* Mirrors the ROSTER in ReasoningWeb.jsx (a verbatim copy from the Apex app, so
   it is not edited here). Backs the visually-hidden agent list that gives the
   decorative SVG graph a keyboard and screen-reader equivalent - keep in sync if
   the copy's roster changes. */
export const ROSTER: { key: string; name: string; color: string }[] = [
  { key: "chief_of_staff", name: "Chief of staff", color: "#00e5ff" },
  { key: "memory",         name: "Memory",         color: "#00e5ff" },
  { key: "strategist",     name: "Strategist",     color: "#00e5ff" },
  { key: "researcher",     name: "Researcher",     color: "#00e5ff" },
  { key: "finance",        name: "Finance",        color: "#00e5ff" },
  { key: "editor",         name: "Editor",         color: "#00e5ff" },
  { key: "sales",          name: "Sales",          color: "#f5a623" },
  { key: "marketing",      name: "Marketing",      color: "#f5a623" },
  { key: "ops",            name: "Ops",            color: "#f5a623" },
  { key: "social_media",   name: "Social",         color: "#f5a623" },
  { key: "engineering",    name: "Engineering",    color: "#f5a623" },
  { key: "design",         name: "Design",         color: "#f5a623" },
  { key: "developer",      name: "Developer",      color: "#f5a623" },
  { key: "analytics",      name: "Analytics",      color: "#7f9bb3" },
  { key: "crm",            name: "CRM",            color: "#7f9bb3" },
  { key: "calendar",       name: "Calendar",       color: "#7f9bb3" },
  { key: "email",          name: "Email",          color: "#7f9bb3" },
  { key: "drive",          name: "Drive",          color: "#7f9bb3" },
];

/* Overview data per ReasoningWeb roster id - the site's template content */
export const INFO: Record<string, AgentInfo> = {
  chief_of_staff: { role: "Right hand - runs the day", status: "online",
    caps: ["Prioritizes the day and keeps loose ends closed", "Routes every request to the right specialist", "Escalates only what truly needs a human"],
    asks: ["What needs attention today?", "Chase the open quotes"] },
  memory: { role: "Long-term memory", status: "online",
    caps: ["Remembers every client, project and decision", "Feeds context into every task automatically", "Learns preferences over time"],
    asks: ["What did we decide about X?", "History with this client"] },
  strategist: { role: "Big-picture thinking", status: "online",
    caps: ["Weekly strategy reviews", "Goal and milestone tracking", "Spots opportunities and risks early"],
    asks: ["Where should we double down?"] },
  researcher: { role: "Deep research", status: "online",
    caps: ["Market and competitor research", "Technical deep-dives", "Source-checked summaries"],
    asks: ["Research this market", "Compare these suppliers"] },
  finance: { role: "Money watch", status: "online",
    caps: ["Revenue and pipeline tracking", "Pricing sanity checks", "Monthly performance recaps"],
    asks: ["How was this month?", "Is this quote priced right?"] },
  editor: { role: "Quality gate", status: "online",
    caps: ["Rewrites and tightens every draft", "Keeps the brand voice consistent", "Final pass before anything ships"],
    asks: ["Polish this post", "Tighten this email"] },
  sales: { role: "Deal closer", status: "online",
    caps: ["Follow-ups for every lead", "Warm-outreach drafts", "Pipeline nudges so nothing goes cold"],
    asks: ["Draft a follow-up", "Who went quiet?"] },
  marketing: { role: "Growth engine", status: "online",
    caps: ["Campaign generation", "Pricing analysis", "Brand positioning and content calendar"],
    asks: ["Generate campaign", "Competitor research"] },
  ops: { role: "Business operator", status: "online",
    caps: ["Client quotes and proposals", "Project scoping and timelines", "Supplier sourcing"],
    asks: ["Draft client quote", "Build project scope"] },
  social_media: { role: "Voice of the brand", status: "online",
    caps: ["Writes posts and captions", "Creates reel scripts", "Posts to Instagram, LinkedIn and Facebook"],
    asks: ["Write post caption", "Plan content week"] },
  engineering: { role: "Engineering brain", status: "online",
    caps: ["3D-print settings and materials", "Tolerances and fit", "Laser power and speed guidance"],
    asks: ["Review STL file", "Calculate tolerances"] },
  design: { role: "Visual workshop", status: "online",
    caps: ["Background removal and replacement", "Text overlays", "Resize for social media", "Filters and enhancement"],
    asks: ["Remove background", "Resize for IG"] },
  developer: { role: "Keeper of the build log", status: "standby",
    caps: ["Keeps Apex's development log", "Recaps what shipped - day / week / month", "Future: builds Apex itself"],
    asks: ["Recap last week"] },
  analytics: { role: "Numbers feed", status: "integration",
    caps: ["Performance metrics across every channel", "Feeds the weekly reviews"] },
  crm: { role: "Client memory bank", status: "integration",
    caps: ["Every lead and client in one pipeline", "Stage tracking from first contact to paid"] },
  calendar: { role: "Schedule sense", status: "integration",
    caps: ["Knows the calendar", "Reminders and follow-up timing"] },
  email: { role: "Inbox hands", status: "integration",
    caps: ["Inbox triage and reply drafts", "Connected and in use"] },
  drive: { role: "File access", status: "integration",
    caps: ["Reads and files documents", "Connected and in use"] },
};

const STATUS_LINE: Record<AgentInfo["status"], { color: string; text: string }> = {
  online: { color: "#34d399", text: "Online - Apex routes work to it automatically" },
  standby: { color: "#c9a84c", text: "Standby - in active development" },
  integration: { color: "#7f9bb3", text: "Integration - wired into the core" },
};

/* ── AGENT OVERVIEW window - the site's template (the app opens live cockpits) ── */
export function AgentOverview({ sel, onClose }: { sel: NodeSel; onClose: () => void }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ sx: number; sy: number } | null>(null);
  const info = INFO[sel.key] ?? { role: "Specialist", status: "online" as const, caps: ["Part of the Apex core"] };
  const c = sel.color;
  const status = STATUS_LINE[info.status];

  useEffect(() => {
    setPos({ x: Math.max(8, window.innerWidth / 2 - 170), y: Math.max(90, window.innerHeight * 0.16) });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Move focus into the window when it opens and hand it back on close, so the
  // keyboard does not stay stranded on the agent list behind it.
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => { if (opener && document.contains(opener)) opener.focus(); };
  }, [pos]);

  const onMouseDown = (e: React.MouseEvent) => {
    if (!pos) return;
    dragRef.current = { sx: e.clientX - pos.x, sy: e.clientY - pos.y };
    const move = (ev: MouseEvent) => {
      if (dragRef.current) setPos({ x: ev.clientX - dragRef.current.sx, y: ev.clientY - dragRef.current.sy });
    };
    const up = () => {
      dragRef.current = null;
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  };

  if (!pos) return null;
  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-label={`${sel.name} overview`} style={{
      position: "fixed", left: pos.x, top: pos.y,
      width: "min(340px, 92vw)", zIndex: 60,
      background: "rgba(4,3,12,0.92)",
      backdropFilter: "blur(24px)",
      border: `1px solid ${c}44`,
      borderRadius: 16,
      boxShadow: `0 0 40px ${c}18, 0 8px 32px rgba(0,0,0,0.6)`,
      overflow: "hidden",
    }}>
      {/* header - drag handle */}
      <div onMouseDown={onMouseDown} style={{
        display: "flex", alignItems: "center", gap: 10, padding: "14px 16px",
        borderBottom: `1px solid ${c}22`, cursor: "grab", userSelect: "none",
        background: `linear-gradient(135deg, ${c}0a 0%, transparent 100%)`,
      }}>
        <div style={{
          width: 36, height: 36, borderRadius: "50%", background: `${c}14`,
          border: `1px solid ${c}44`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: c, boxShadow: `0 0 10px ${c}` }} />
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", color: c }}>{sel.name.toUpperCase()}</div>
          <div style={{ fontSize: 10, color: "rgba(255,255,255,0.35)", letterSpacing: "0.06em", textTransform: "uppercase" }}>{info.role}</div>
        </div>
        <button onClick={onClose} aria-label="Close"
          style={{ marginLeft: "auto", background: "none", border: "none", color: "rgba(255,255,255,0.3)", cursor: "pointer", fontSize: 18, lineHeight: 1, padding: "6px 8px", transition: "color 0.2s" }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "rgba(255,255,255,0.75)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "rgba(255,255,255,0.3)")}
        >×</button>
      </div>

      <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <div style={{ fontSize: 9, letterSpacing: "0.14em", color: `${c}99`, marginBottom: 8, fontFamily: "var(--font-mono)" }}>WHAT IT HANDLES</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {info.caps.map((cap) => (
              <div key={cap} style={{ display: "flex", alignItems: "flex-start", gap: 7 }}>
                <div style={{ width: 3, height: 3, borderRadius: "50%", background: `${c}99`, marginTop: 6, flexShrink: 0 }} />
                <span style={{ fontSize: 11.5, color: "rgba(255,255,255,0.6)", lineHeight: 1.55 }}>{cap}</span>
              </div>
            ))}
          </div>
        </div>

        {info.asks && info.asks.length > 0 && (
          <div>
            <div style={{ fontSize: 9, letterSpacing: "0.14em", color: `${c}99`, marginBottom: 8, fontFamily: "var(--font-mono)" }}>EXAMPLE REQUESTS</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {info.asks.map((task) => (
                <span key={task} style={{
                  padding: "4px 10px", background: `${c}0d`, border: `1px solid ${c}2a`,
                  borderRadius: 20, fontSize: 10.5, color: `${c}cc`,
                }}>{task}</span>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 7, borderTop: `1px solid ${c}1a`, paddingTop: 12 }}>
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: status.color, boxShadow: `0 0 8px ${status.color}` }} />
          <span style={{ fontSize: 9.5, letterSpacing: "0.1em", color: "rgba(255,255,255,0.45)", textTransform: "uppercase" }}>{status.text}</span>
        </div>
      </div>
    </div>
  );
}

/* ── Happy bridge: roster layout ── */
type HappyNode = { key: string; name: string; kind: "app" | "active" | "done" | "review" };
const SLOTS: [number, number, number][] = [
  [250, 212, 18], [452, 250, -18], [296, 118, -22], [182, 150, 24], [436, 148, -20], [584, 208, -26],
  [158, 266, 22], [502, 312, -22], [195, 298, 22], [426, 350, -18], [232, 330, 20], [330, 374, -16],
  [560, 356, -24], [118, 356, 26], [414, 392, -18], [608, 286, -26], [582, 132, 24], [256, 388, 20],
  [96, 214, 20], [640, 400, -20], [470, 64, -18], [210, 64, 18], [60, 300, 20], [520, 440, -16],
];
const TYPE: Record<HappyNode["kind"], string> = { app: "consultant", active: "doer", review: "doer", done: "tool" };
function buildRoster(nodes: HappyNode[]) {
  return nodes.slice(0, SLOTS.length).map((n, i) => {
    const [x, y, bend] = SLOTS[i];
    return [n.key, n.name.length > 22 ? n.name.slice(0, 21) + "…" : n.name, TYPE[n.kind] || "doer", x, y, true, bend, n.kind === "app" ? 8 : 6.5];
  });
}

/* ── The world ── */
export default function ApexWorld() {
  const [reduced, setReduced] = useState(false);
  const [orbState, setOrbState] = useState<string>("idle");
  const [roster, setRoster] = useState<unknown[] | null>(null);
  const [trace, setTrace] = useState<{ n: number; trace: { helper: string }[] } | null>(null);
  const [lang, setLang] = useState<string>("fil");
  const [coreHover, setCoreHover] = useState(false);
  const traceN = useRef(0);
  const send = (m: object) => { try { window.parent.postMessage(m, window.location.origin); } catch (_) {} };

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || !e.data || typeof e.data !== "object") return;
      const d = e.data as { type?: string; state?: string; nodes?: HappyNode[]; keys?: string[] };
      if (d.type === "happy:state" && d.state) setOrbState(d.state);
      if (d.type === "happy:lang" && (d as { lang?: string }).lang) setLang((d as { lang: string }).lang);
      if (d.type === "happy:roster" && Array.isArray(d.nodes)) setRoster(buildRoster(d.nodes));
      if (d.type === "happy:fire" && Array.isArray(d.keys)) { traceN.current += 1; setTrace({ n: traceN.current, trace: d.keys.map((k) => ({ helper: k })) }); }
    };
    window.addEventListener("message", onMsg);
    send({ type: "happy:ready", view: "core" });
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const heroState = (orbState === "listening" ? "listening" : orbState) as OrbState;
  const webState = orbState === "thinking" ? "processing" : orbState === "speaking" ? "speaking" : orbState === "listening" ? "listening" : "standby";
  const R = (roster || []) as { 0: string; 1: string }[];

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", userSelect: "none" }}>
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 95% 88% at 50% 42%, #122c43 0%, #0c1d30 38%, #07111f 72%, #050b14 100%)" }} />
      {!reduced && (
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 0 }}>
          <ShaderBackground opacity={0.12} voiceActive={orbState === "speaking"} gold={false} />
        </div>
      )}
      <div aria-hidden="true" style={{
        position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none", mixBlendMode: "screen",
        background: `radial-gradient(circle at 50% 42%, rgba(13,210,255,${orbState === "speaking" ? 0.30 : coreHover ? 0.34 : 0.18}) 0%, rgba(13,170,228,0.08) 30%, rgba(8,17,31,0) 62%)`,
        transition: "background 0.6s ease",
      }} />
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 2, pointerEvents: "none" }}>
        {roster && <ReasoningWeb key={JSON.stringify(roster)} state={webState} mode="full" coreless
          {...({ roster, trace } as object)}
          onSelect={(n: NodeSel) => send({ type: "happy:select", key: n.key, name: n.name })} />}
      </div>
      <nav className="visually-hidden" aria-label="Happy apps and projects">
        <ul>{R.map((r) => <li key={r[0]}><button type="button" onClick={() => send({ type: "happy:select", key: r[0], name: r[1] })}>{r[1]}</button></li>)}</ul>
      </nav>
      <div style={{ position: "absolute", left: "50%", top: "50%", width: "min(560px, 58vw)", height: "min(500px, 56vw, 70vh)", transform: "translate(-50%, -50%)", zIndex: 3, pointerEvents: "none" }}>
        <ApexHeroOrb state={heroState} interactive={false} />
      </div>
      <div role="button" tabIndex={0} aria-label="Happy core - kausapin" onClick={() => send({ type: "happy:tap" })}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); send({ type: "happy:tap" }); } }}
        onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setCoreHover(true)} onMouseLeave={() => setCoreHover(false)}
        style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: "min(340px, 36vw)", height: "min(340px, 36vw)", borderRadius: "50%", zIndex: 4, cursor: "pointer", background: coreHover ? "radial-gradient(circle, rgba(255,200,110,0.10) 40%, rgba(255,190,90,0.22) 58%, rgba(255,190,90,0) 70%)" : "transparent", boxShadow: coreHover ? "0 0 60px 6px rgba(255,196,90,0.35), inset 0 0 40px rgba(255,196,90,0.25)" : "none", transition: "box-shadow .3s, background .3s", border: "none" }} />
      <OrbStatusBar state={orbState} hint={lang === "en" ? "TAP THE CORE TO TALK · CLICK A NODE FOR DETAILS" : "I-TAP ANG CORE PARA MAGSALITA · I-CLICK ANG NODE PARA SA DETALYE"}
        {...({ labels: lang === "en" ? null : { idle: "STANDBY", listening: "NAKIKINIG", thinking: "NAG-IISIP", speaking: "NAGSASALITA" } } as object)} />
    </div>
  );
}
