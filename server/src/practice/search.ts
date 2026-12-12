// Topic search across the course: module titles, objectives, readings and flashcards.
// Lets a learner jump straight to "DHCP snooping" or "subnetting" instead of walking 45 modules.
import { loadCourse } from './course.js';
import { allCards } from './flashcards.js';

export interface SearchHit {
  module: string;
  title: string;
  chapter: string;
  snippet: string; // where the words were found, plain text
  where: 'title' | 'objective' | 'reading' | 'card';
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[`*_#>|\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Plain-text lines of a markdown reading, with the heading each line sits under. */
function readingLines(md: string) {
  const out: { text: string; heading: boolean }[] = [];
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line || /^[-|: ]+$/.test(line) || line.startsWith('```')) continue;
    out.push({ text: line.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '').replace(/[`*_]/g, ''), heading: line.startsWith('#') });
  }
  return out;
}

function snippetAround(text: string, word: string, width = 110) {
  const i = text.toLowerCase().indexOf(word);
  if (i < 0 || text.length <= width) return text.slice(0, width);
  const start = Math.max(0, i - 35);
  return (start > 0 ? '…' : '') + text.slice(start, start + width).trim() + (start + width < text.length ? '…' : '');
}

export function searchCourse(track: string, query: string, limit = 12): SearchHit[] {
  const c = loadCourse(track);
  const q = norm(query);
  if (!c || q.length < 2) return [];
  const words = q.split(' ').filter((w) => w.length > 1 || /\d/.test(w));
  if (!words.length) return [];
  const cards = new Map<string, { front: string; back: string }[]>();
  for (const card of allCards(track)) cards.set(card.module, [...(cards.get(card.module) ?? []), card]);
  // Each word matches at the start of a word, loosely stemmed: "subnetting" finds "subnet", "dr" doesn't find "address".
  const stem = (w: string) => (w.length > 5 ? w.replace(/(ting|ing|ed|es|s)$/, '') : w);
  const res = words.map((w) => new RegExp(`(^|[^a-z0-9])${stem(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const all = (t: string) => res.every((r) => r.test(t));
  const scored: (SearchHit & { score: number })[] = [];
  for (const ch of c.chapters) {
    for (const m of ch.modules) {
      let best: (SearchHit & { score: number }) | undefined;
      const consider = (score: number, where: SearchHit['where'], text: string) => {
        if (!best || score > best.score) best = { module: m.id, title: m.title, chapter: ch.title, where, snippet: snippetAround(text, stem(words[0])), score };
      };
      const title = norm(m.title);
      if (all(title)) consider(title === q ? 120 : 100, 'title', m.title);
      for (const o of m.objectives) if (all(norm(o))) consider(60, 'objective', o);
      let readingHits = 0;
      for (const l of readingLines(m.reading ?? '')) {
        const t = norm(l.text);
        if (!all(t)) continue;
        readingHits++;
        consider(l.heading ? 50 : 30, 'reading', l.text);
      }
      for (const card of cards.get(m.id) ?? []) {
        const t = `${card.front} ${card.back}`;
        if (all(norm(t))) consider(20, 'card', `${card.front} → ${card.back}`);
      }
      // All words somewhere in the module, even if never on one line: a weaker hit.
      const whole = norm(`${m.title} ${m.objectives.join(' ')} ${m.reading ?? ''}`);
      if (!best && all(whole)) {
        const first = readingLines(m.reading ?? '').find((l) => res[0].test(norm(l.text)));
        if (first) consider(10, 'reading', first.text);
      }
      if (best) {
        // How much the module is about these words: occurrences in its title, objectives and reading.
        const density = res.reduce((a, r) => a + Math.min(whole.split(new RegExp(r.source, 'g')).length - 1, 8), 0);
        best.score += Math.min(readingHits, 10) * 2 + density * 2 + (m.optional ? -15 : 0);
        scored.push(best);
      }
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _s, ...h }) => h);
}
