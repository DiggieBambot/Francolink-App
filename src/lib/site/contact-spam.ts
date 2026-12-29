// Decides what happens to a website contact message before anyone is emailed.
//
// In December 2026 a bot that loads the form (so it passes the honeypot and
// the form token) used it to send phishing: it entered a stranger's email and
// put a link in the message, and our automatic reply delivered it. Every
// message had a new sender address, so this looks at content, not senders.
//
//   spam  — saved with status "spam"; no team email, no DiggieChat, no reply
//   hold  — saved and emailed to the team, but no DiggieChat or auto-reply
//   allow — normal handling

export type ContactVerdict = "allow" | "hold" | "spam";

/** Link shorteners and redirectors: they hide where a link really goes. */
const REDIRECT_HOSTS = [
  "share.google", "goo.gl", "bit.ly", "tinyurl.com", "t.co", "t.ly", "is.gd",
  "ow.ly", "cutt.ly", "rb.gy", "rebrand.ly", "shorturl.at", "tiny.cc",
];
const REDIRECT_LINK = new RegExp(
  `(?:^|[^\\w.@-])(?:www\\.)?(?:${REDIRECT_HOSTS.map((h) => h.replace(/\./g, "\\.")).join("|")})/\\S`,
  "i"
);

/** The campaign's shape: "-> https://… << You have won". */
const ARROW_LINK = /^[\s\->]*https?:\/\/\S+\s*<+/i;

/** Nothing but digits and phone punctuation: the August 2026 bot. */
const ONLY_DIGITS = /^[\d\s()+.-]+$/;

const LINK = /(?:https?:\/\/|www\.)\S+/gi;
const OWN_LINK = /^(?:https?:\/\/)?(?:[\w-]+\.)*francolink\.net(?:[/?#:,;!)]|\.?$)/i;
/** The name is used in the reply's greeting, where mail apps link bare domains. */
const DOMAIN_IN_NAME = /[\w-]\.(?:com|net|org|info|xyz|top|shop|site|online|google|ru|io|co)\b/i;

export function classifyContact(input: {
  name: string;
  organization?: string;
  /** What the visitor typed, before the business fields are folded in. */
  message: string;
}): ContactVerdict {
  const message = input.message.trim();
  const all = [input.name, input.organization ?? "", message].join("\n");

  if (REDIRECT_LINK.test(all) || ARROW_LINK.test(message) || ONLY_DIGITS.test(message)) {
    return "spam";
  }

  const outsideLink = (all.match(LINK) ?? []).some((l) => !OWN_LINK.test(l));
  if (outsideLink || DOMAIN_IN_NAME.test(input.name)) return "hold";

  return "allow";
}
