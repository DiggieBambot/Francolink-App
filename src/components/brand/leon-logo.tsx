"use client";

// FrancoLink's logo: Professor Léon beside the "francolink." wordmark.
// Léon is a chameleon, so he cycles through his language colours (French
// blue, Spanish gold, British red) with a slow cross-fade, and the wordmark's
// dot follows him. Three still Léons are stacked and faded with CSS only, so
// there is no animation engine running in a header. Visitors who prefer
// reduced motion see the French Léon only.
//
// On the website homepage the hero's big Léon sets <html data-leon-lang>; the
// logo then drops its own timer and matches him, fading over the same 0.6 s
// his skin takes to change colour.
//
// In the app, pass `language` (the student's learning language) and Léon
// wears that one instead of cycling. Languages Léon has no colours for yet
// keep the cycle.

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
[data-fl-lang] .fl-cycle{animation:none;opacity:0;transition:opacity .6s ease}
[data-fl-lang=fr] .fl-cycle-fr,[data-fl-lang=es] .fl-cycle-es,[data-fl-lang=en] .fl-cycle-en{opacity:1}
`;

/**
 * - `lg`: website header (grows a step at md).
 * - `md`: app sidebars and the auth pages.
 * - `sm`: compact app headers (phones get a smaller wordmark).
 */
const SIZES = {
  lg: { leon: "h-12 w-12 md:h-[60px] md:w-[60px] -my-1", text: "text-[28px] md:text-[34px]", px: 60 },
  md: { leon: "h-11 w-11", text: "text-[28px]", px: 44 },
  sm: { leon: "h-8 w-8 sm:h-9 sm:w-9", text: "text-[20px] sm:text-[24px]", px: 36 },
} as const;

export function LeonLogo({
  size = "lg",
  tone = "light",
  showText = true,
  language,
  className = "",
}: {
  size?: keyof typeof SIZES;
  /** `dark` draws the "franco" half in white, for dark backgrounds. */
  tone?: "light" | "dark";
  /** Léon alone, for tight spaces. */
  showText?: boolean;
  /** Wear this language's colours instead of cycling (fr, es, en or de). */
  language?: string | null;
  className?: string;
}) {
  const s = SIZES[size];
  // German Léon isn't in the header's colour cycle; a German learner just
  // sees him, still, with a dot in his colour.
  if (language === "de") {
    return (
      <span className={`inline-flex items-center gap-1.5 ${className}`} aria-label="FrancoLink" role="img">
        <span className={`relative block shrink-0 ${s.leon}`} aria-hidden>
          <Leon language="de" still background={false} size={s.px} className="h-full w-full" />
        </span>
        {showText && (
          <span aria-hidden className={`${fredoka.className} ${s.text} leading-none tracking-tight whitespace-nowrap`}>
            <span className={tone === "dark" ? "text-white" : "text-primary"}>franco</span>
            <span className="text-[#F28C18]">link</span>
            <span style={{ color: tone === "dark" ? leonPalette("de").light : leonPalette("de").body }}>.</span>
          </span>
        )}
      </span>
    );
  }
  const fixed = language && (LANGS as readonly string[]).includes(language) ? language : undefined;
  return (
    <span
      className={`inline-flex items-center gap-1.5 ${className}`}
      aria-label="FrancoLink"
      role="img"
      data-fl-lang={fixed}
    >
      <style>{STYLES}</style>
      <span className={`relative block shrink-0 ${s.leon}`} aria-hidden>
        {LANGS.map((lang) => (
          <span key={lang} className={`fl-cycle fl-cycle-${lang} absolute inset-0`}>
            <Leon language={lang} still background={false} size={s.px} className="h-full w-full" />
          </span>
        ))}
      </span>
      {showText && (
        <span aria-hidden className={`${fredoka.className} ${s.text} leading-none tracking-tight whitespace-nowrap`}>
          <span className={tone === "dark" ? "text-white" : "text-primary"}>franco</span>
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
      )}
    </span>
  );
}
