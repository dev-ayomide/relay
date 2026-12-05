"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, ArrowLeft, Globe, Check, Rocket, TrendingUp, Users, MousePointerClick, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/cn";
import { RelayMark, type Platform } from "@/components/icons/brands";
import { Slot } from "@/components/lab/Slot";
import { SITE_READ_VARIANTS } from "@/components/onboarding/SiteRead";
import { CONNECT_VARIANTS } from "@/components/onboarding/Connect";
import { CLIENT, PRODUCT } from "@/lib/brand";

const STEPS = ["Your site", "Reading", "Accounts", "Goals"];

const GOALS = [
  { id: "aware", icon: TrendingUp, label: "Get discovered", sub: "Reach & followers" },
  { id: "signup", icon: MousePointerClick, label: "Drive sign‑ups", sub: "Clicks to your site" },
  { id: "community", icon: Users, label: "Build a community", sub: "Comments & saves" },
  { id: "sales", icon: ShoppingBag, label: "Sell", sub: "Purchases & trials" },
];

export default function Onboarding() {
  const [step, setStep] = useState(0);
  const [url, setUrl] = useState(CLIENT.url);
  const [connected, setConnected] = useState<Platform[]>([]);
  const [goals, setGoals] = useState<string[]>(["aware", "signup"]);
  const [cadence, setCadence] = useState(5);
  const go = (d: number) => setStep((s) => Math.max(0, Math.min(STEPS.length, s + d)));

  return (
    <div className="relative min-h-dvh overflow-hidden bg-white">
      {/* soft aura */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[900px] -translate-x-1/2 rounded-full opacity-[0.18] blur-3xl" style={{ background: "conic-gradient(from 180deg, #5B5BF6, #F25CA2, #FFB547, #5B5BF6)" }} />
      <div className="pointer-events-none absolute inset-0 [background-image:radial-gradient(#E6E6E2_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />

      <header className="relative flex items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2"><RelayMark size={28} /><span className="text-[14px] font-semibold tracking-tight">{PRODUCT}</span></div>
        <div className="flex items-center gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-1">
              <span className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] transition-colors", i === step ? "bg-ink text-white" : i < step ? "text-ink" : "text-faint")}>
                <span className={cn("grid size-4 place-items-center rounded-full text-[9px]", i < step ? "bg-mint text-white" : i === step ? "bg-white/20" : "ring-1 ring-line-2")}>{i < step ? <Check className="size-2.5" strokeWidth={3} /> : i + 1}</span>
                {s}
              </span>
              {i < STEPS.length - 1 && <span className={cn("h-px w-4", i < step ? "bg-ink" : "bg-line-2")} />}
            </div>
          ))}
        </div>
        <Link href="/" className="text-[12.5px] text-muted hover:text-ink">Skip to workspace →</Link>
      </header>

      <main className="relative mx-auto flex max-w-[880px] flex-col px-6 pt-10 pb-24">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 14, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -10, filter: "blur(6px)" }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            {step === 0 && (
              <div className="mx-auto max-w-[560px] pt-10 text-center">
                <h1 className="font-serif text-[56px] leading-[1] tracking-tight">Give us your site.<br /><span className="italic text-muted">We’ll handle the rest.</span></h1>
                <p className="mx-auto mt-4 max-w-[420px] text-[15px] text-muted">{PRODUCT} reads your product, finds what works in your niche, and makes and posts content on Instagram, TikTok and Facebook.</p>
                <form onSubmit={(e) => { e.preventDefault(); go(1); }} className="mx-auto mt-8 flex max-w-[460px] items-center gap-2 rounded-full bg-white p-1.5 pl-4 shadow-float ring-1 ring-black/[0.06]">
                  <Globe className="size-4 text-muted" />
                  <input value={url} onChange={(e) => setUrl(e.target.value)} className="h-9 flex-1 bg-transparent text-[14px] outline-none" placeholder="yourproduct.com" />
                  <button className="flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Read my site <ArrowRight className="size-3.5" /></button>
                </form>
                <div className="mt-4 text-[12px] text-faint">Takes about 20 seconds · nothing gets posted without you</div>
              </div>
            )}

            {step === 1 && (
              <div>
                <StepTitle kicker="Step 2" title="Here's what I learned about your product" sub="Check it — this shapes every post I write." />
                <Slot id="siteRead" variants={SITE_READ_VARIANTS} props={{ url, onDone: () => go(1) }} />
              </div>
            )}

            {step === 2 && (
              <div className="mx-auto max-w-[620px]">
                <StepTitle kicker="Step 3" title="Where should Tempo show up?" sub="Connect at least one. I'll only ask to read insights and publish posts." />
                <Slot id="connect" variants={CONNECT_VARIANTS} props={{ connected, onConnect: (p: Platform) => setConnected((c) => [...new Set([...c, p])]) }} />
                <NavRow onBack={() => go(-1)} onNext={() => go(1)} nextDisabled={!connected.length} nextLabel={connected.length ? `Continue with ${connected.length}` : "Connect one to continue"} />
              </div>
            )}

            {step === 3 && (
              <div className="mx-auto max-w-[620px]">
                <StepTitle kicker="Step 4" title="What does a good month look like?" sub="I'll weigh what I make and when I post toward these." />
                <div className="grid grid-cols-2 gap-2">
                  {GOALS.map((g) => {
                    const on = goals.includes(g.id);
                    return (
                      <button key={g.id} onClick={() => setGoals((xs) => (on ? xs.filter((x) => x !== g.id) : [...xs, g.id]))} className={cn("flex items-center gap-3 rounded-2xl p-3.5 text-left ring-1 transition-all", on ? "bg-white shadow-float ring-ink" : "bg-surface ring-line hover:bg-white")}>
                        <span className={cn("grid size-9 place-items-center rounded-xl transition-colors", on ? "bg-ink text-white" : "bg-white ring-1 ring-line")}><g.icon className="size-4" /></span>
                        <div className="flex-1">
                          <div className="text-[13.5px] font-medium">{g.label}</div>
                          <div className="text-[12px] text-muted">{g.sub}</div>
                        </div>
                        <span className={cn("grid size-5 place-items-center rounded-full transition-all", on ? "bg-ink text-white" : "ring-1 ring-line-2")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-6 rounded-2xl bg-surface p-4 ring-1 ring-line">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium">Posts per week</span>
                    <span className="font-mono">{cadence}</span>
                  </div>
                  <input type="range" min={1} max={14} value={cadence} onChange={(e) => setCadence(+e.target.value)} className="mt-3 w-full accent-[#0B0B0C]" />
                  <div className="mt-1 text-[12px] text-muted">{cadence <= 3 ? "Gentle — good for testing the waters." : cadence <= 7 ? "Steady — what most growing accounts do." : "Aggressive — I'll lean on short videos to keep quality up."}</div>
                </div>
                <div className="mt-8 flex items-center justify-between">
                  <button onClick={() => go(-1)} className="flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] text-muted hover:text-ink"><ArrowLeft className="size-3.5" />Back</button>
                  <Link href="/" className="flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[13.5px] font-medium text-white shadow-float"><Rocket className="size-4" />Open my workspace</Link>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

function StepTitle({ kicker, title, sub }: { kicker: string; title: string; sub: string }) {
  return (
    <div className="mb-8 text-center">
      <div className="text-[12px] text-muted">{kicker}</div>
      <h2 className="mt-1 font-serif text-[38px] leading-[1.05] tracking-tight">{title}</h2>
      <p className="mt-2 text-[14px] text-muted">{sub}</p>
    </div>
  );
}

function NavRow({ onBack, onNext, nextDisabled, nextLabel }: { onBack: () => void; onNext: () => void; nextDisabled?: boolean; nextLabel: string }) {
  return (
    <div className="mt-8 flex items-center justify-between">
      <button onClick={onBack} className="flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] text-muted hover:text-ink"><ArrowLeft className="size-3.5" />Back</button>
      <button onClick={onNext} disabled={nextDisabled} className="flex h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-[13px] font-medium text-white transition-opacity disabled:opacity-30">{nextLabel}<ArrowRight className="size-3.5" /></button>
    </div>
  );
}
