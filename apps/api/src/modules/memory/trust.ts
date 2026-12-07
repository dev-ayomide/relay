/**
 * Rules for what may become memory. Outside text (captions, websites, comments) only ever reaches
 * the model as tool output, so anything that must come from the user is checked against the user's
 * own messages.
 */

const STOP = new Set(
  "the a an and or but to of in on at for with from by is are was were be been it its this that these those i we you my our your me us they them he she his her as so do does did not no yes can will would should could just also than then there here what when where which who how about into over please go goes going out up get gets got let lets now new all any some more most very really".split(
    " ",
  ),
);

const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");

function words(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

/**
 * True when the user's own words back this text: at least half (`share`) of its content words appear in
 * what they wrote. A model can rephrase a little; it can't invent a fact the user never mentioned.
 */
export function backedBy(text: string, userText: string, share = 0.5) {
  const want = [...new Set(words(text))];
  if (!want.length) return false;
  const have = new Set(words(userText));
  return want.filter((w) => have.has(w)).length / want.length >= share;
}

const TELLS = [
  /\b(remember|note that|keep in mind|from now on|going forward|for the record|fyi)\b/i,
  /\b(i|we)\s*('?m|'?re|am|are)?\s*(prefer|like|love|hate|want|need|always|never|usually|don'?t|do not|won'?t|launch\w*|based|located|selling|targeting)\b/i,
  /\b(my|our)\s+(audience|customers?|users?|brand|company|product|launch|budget|deadline|competitors?|time ?zone|team|price|pricing|goal)\b/i,
  /\b(actually|instead|no longer|not anymore|anymore|changed?|switch(ed)? to)\b/i,
  /\b(never|always|don'?t|do not)\s+(say|use|mention|post|show|call)\b/i,
  /\b\d{1,2}(:\d{2})?\s?(am|pm)\b/i,
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/i,
];

/** Cheap check, no model: does this message state something worth remembering? Most turns don't. */
export function worthExtracting(text: string) {
  return text.trim().length >= 12 && TELLS.some((r) => r.test(text));
}
