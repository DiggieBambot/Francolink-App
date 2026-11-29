"use client";

// The website header logo: Professor Léon beside the "francolink." wordmark.
// Léon is a chameleon, so he cycles through his language colours (French
// blue, Spanish gold, British red) with a slow cross-fade, and the wordmark's
// dot follows him. Three still Léons are stacked and faded with CSS only, so
// there is no animation engine running in the header. Visitors who prefer
// reduced motion see the French Léon only.
//
// On the homepage the hero's big Léon sets <html data-leon-lang>; the logo
// then drops its own timer and matches him, fading over the same 0.6 s his
// skin takes to change colour.

import { Fredoka } from "next/font/google";
import { Leon, leonPalette } from "@/components/ai-tutor/leon";

const fredoka = Fredoka({ subsets: ["latin"], weight: ["600"], display: "swap" });

const LANGS = ["fr", "es", "en"] as const;

const STYLES = `
.fl-cycle{animation:9s ease-in-out infinite}
.fl-cycle-fr{animation-name:fl-cycle-a}
.fl-cycle-es{animation-name:fl-cycle-b;opacity:0}
.fl-cycle-en{animation-name:fl-cycle-c;opacity:0}
@keyframes fl-cycle-a{0%,28%{opacity:1}33%,95%{opacity:0}100%{opacity:1}}
@keyframes fl-cycle-b{0%,28%{opacity:0}33%,61%{opacity:1}66%,100%{opacity:0}}
@keyframes fl-cycle-c{0%,61%{opacity:0}66%,95%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.fl-cycle{animation:none}}
html[data-leon-lang] .fl-cycle{animation:none;opacity:0;transition:opacity .6s ease}
html[data-leon-lang=fr] .fl-cycle-fr,html[data-leon-lang=es] .fl-cycle-es,html[data-leon-lang=en] .fl-cycle-en{opacity:1}
`;

export function LeonLogo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} aria-label="FrancoLink" role="img">
      <style>{STYLES}</style>
      <span className="relative block h-12 w-12 md:h-[60px] md:w-[60px] shrink-0 -my-1" aria-hidden>
        {LANGS.map((lang) => (
          <span key={lang} className={`fl-cycle fl-cycle-${lang} absolute inset-0`}>
            <Leon language={lang} still background={false} size={60} className="h-full w-full" />
          </span>
        ))}
      </span>
      <span
        aria-hidden
        className={`${fredoka.className} text-[28px] md:text-[34px] leading-none tracking-tight`}
      >
        <span className="text-primary">franco</span>
        <span className="text-[#F28C18]">link</span>
        <span className="relative inline-block">
          {LANGS.map((lang, i) => (
            <span
              key={lang}
              className={`fl-cycle fl-cycle-${lang} ${i ? "absolute left-0 top-0" : ""}`}
              style={{ color: leonPalette(lang).body }}
            >
              .
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
