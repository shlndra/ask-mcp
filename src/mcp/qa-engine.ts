import type { CorpusDocument, GroundedAnswerResult, IndexedChunk, SearchHit } from "./types";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "did", "do",
  "does", "for", "from", "had", "has", "have", "how", "if", "in", "into", "is",
  "it", "its", "of", "on", "or", "should", "so", "such", "that", "the", "their",
  "then", "there", "these", "they", "this", "to", "was", "were", "what", "when",
  "where", "which", "who", "why", "will", "with", "would", "you", "your", "our",
  "my", "me", "i", "about", "tell", "explain", "give", "using", "use", "used",
]);

export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
  else if (w.endsWith("s") && !w.endsWith("ss") && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith("tion") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("sion") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ment") && w.length > 5) w = w.slice(0, -4);
  else if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("er") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("ly") && w.length > 4) w = w.slice(0, -2);
  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  return w;
}

export function tokenize(text: string): Array<{ raw: string; stem: string }> {
  const tokens: Array<{ raw: string; stem: string }> = [];
  const regex = /[A-Za-z0-9][A-Za-z0-9_./:-]*/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const raw = m[0].toLowerCase().replace(/^[-_.:]+|[-_.:]+$/g, "");
    if (!raw || raw.length < 2 || STOPWORDS.has(raw)) continue;
    tokens.push({ raw, stem: stem(raw) });
  }
  return tokens;
}

function splitMarkdownIntoChunks(doc: CorpusDocument): Array<{ section: string; text: string; startChar: number; endChar: number }> {
  const content = doc.content;
  const headingRe = /^#{1,3}\s+(.+)$/gm;
  const headings: Array<{ title: string; start: number; end: number }> = [];
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(content)) !== null) {
    headings.push({ title: hm[1].trim(), start: hm.index, end: hm.index + hm[0].length });
  }

  const sections: Array<{ title: string; text: string; offset: number }> = [];
  if (headings.length === 0) {
    sections.push({ title: doc.title, text: content, offset: 0 });
  } else {
    if (headings[0].start > 0 && content.slice(0, headings[0].start).trim()) {
      sections.push({ title: doc.title, text: content.slice(0, headings[0].start), offset: 0 });
    }
    for (let i = 0; i < headings.length; i++) {
      const start = headings[i].end;
      const end = i + 1 < headings.length ? headings[i + 1].start : content.length;
      const body = content.slice(start, end);
      if (body.trim()) sections.push({ title: headings[i].title, text: body, offset: start });
    }
  }

  const out: Array<{ section: string; text: string; startChar: number; endChar: number }> = [];
  for (const sec of sections) {
    const paraRe = /\S[\s\S]*?(?=\n\s*\n|$)/g;
    let pm: RegExpExecArray | null;
    while ((pm = paraRe.exec(sec.text)) !== null) {
      const raw = pm[0].trim();
      if (raw.length < 18) continue;
      const startChar = sec.offset + pm.index + pm[0].indexOf(raw);
      out.push({
        section: sec.title,
        text: raw,
        startChar,
        endChar: startChar + raw.length,
      });
    }
  }
  if (out.length === 0 && content.trim()) {
    out.push({ section: doc.title, text: content.trim().slice(0, 1200), startChar: 0, endChar: Math.min(content.length, 1200) });
  }
  return out;
}

function cleanMarkdownText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

function splitSentences(text: string): string[] {
  const clean = text.replace(/```[\s\S]*?```/g, " ");
  const lines = clean.split(/\n+/);
  const out: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip raw markdown table dividers or JSON key-value fragments
    if (/^\|[\s:-]+\|/.test(trimmed)) continue;
    if (/^[{}\[\],"]+$/.test(trimmed)) continue;
    if (/^"[a-zA-Z0-9_@-]+"\s*:\s*/.test(trimmed)) continue;
    if (/^\|/.test(trimmed) && trimmed.endsWith("|")) continue;

    // Split only on sentence punctuation followed by whitespace + sentence start,
    // preserving URLs (ask-mcp.vercel.app), versions (2.0), and filenames (README.md).
    const parts = trimmed.split(/(?<=[.!?])\s+(?=[A-Z`"'(])/);
    for (const p of parts) {
      const normalized = cleanMarkdownText(p.replace(/^[-*•]\s+/, ""));
      if (normalized.length >= 24) out.push(normalized);
    }
  }
  return out;
}

/**
 * Stateless, deterministic Hybrid QA engine (Okapi BM25 + sublinear TF-IDF cosine + RRF)
 * with sentence-level citation grounding and out-of-domain abstention.
 */
export class QAIndex {
  readonly corpusId: string;
  readonly chunks: IndexedChunk[] = [];
  private readonly df = new Map<string, number>();
  private readonly avgLen: number;
  private readonly docVectors: Array<{ norm: number; weights: Map<string, number> }> = [];

  constructor(corpusId: string, documents: CorpusDocument[]) {
    this.corpusId = corpusId;
    let totalLen = 0;

    for (const doc of documents) {
      const rawChunks = splitMarkdownIntoChunks(doc);
      rawChunks.forEach((rc, idx) => {
        const toks = tokenize(`${doc.title} ${rc.section} ${rc.text}`);
        const termMap = new Map<string, number>();
        for (const t of toks) {
          termMap.set(t.stem, (termMap.get(t.stem) ?? 0) + 1);
        }
        for (const k of termMap.keys()) {
          this.df.set(k, (this.df.get(k) ?? 0) + 1);
        }
        this.chunks.push({
          id: `${doc.id}::c${idx}`,
          docId: doc.id,
          docTitle: doc.title,
          section: rc.section,
          text: rc.text,
          startChar: rc.startChar,
          endChar: rc.endChar,
          terms: termMap,
          length: toks.length,
        });
        totalLen += toks.length;
      });
    }

    this.avgLen = this.chunks.length > 0 ? totalLen / this.chunks.length : 1;

    // Precompute TF-IDF L2 norms for cosine similarity
    const N = this.chunks.length;
    for (const ch of this.chunks) {
      const weights = new Map<string, number>();
      let normSq = 0;
      for (const [term, tf] of ch.terms.entries()) {
        const dfVal = this.df.get(term) ?? 1;
        const idf = Math.log((1 + N) / (1 + dfVal)) + 1;
        const w = (1 + Math.log(tf)) * idf;
        weights.set(term, w);
        normSq += w * w;
      }
      this.docVectors.push({ norm: Math.sqrt(normSq) || 1, weights });
    }
  }

  private idfBM25(term: string): number {
    const dfVal = this.df.get(term) ?? 0;
    if (dfVal === 0) return 0;
    return Math.log((this.chunks.length - dfVal + 0.5) / (dfVal + 0.5) + 1);
  }

  search(
    query: string,
    options?: { mode?: "hybrid" | "bm25" | "dense"; topK?: number }
  ): SearchHit[] {
    const mode = options?.mode ?? "hybrid";
    const topK = Math.max(1, Math.min(12, options?.topK ?? 4));
    if (this.chunks.length === 0) return [];

    const qToks = tokenize(query);
    const qUnique = new Map<string, string>();
    for (const t of qToks) {
      if (!qUnique.has(t.stem)) qUnique.set(t.stem, t.raw);
    }
    if (qUnique.size === 0) return [];

    // Query TF-IDF vector
    const qWeights = new Map<string, number>();
    let qNormSq = 0;
    const N = this.chunks.length;
    for (const term of qUnique.keys()) {
      const dfVal = this.df.get(term) ?? 0;
      if (dfVal === 0) continue;
      const w = Math.log((1 + N) / (1 + dfVal)) + 1;
      qWeights.set(term, w);
      qNormSq += w * w;
    }
    const qNorm = Math.sqrt(qNormSq) || 1;

    const k1 = 1.5;
    const b = 0.75;
    const bm25Scores: number[] = new Array(this.chunks.length).fill(0);
    const cosScores: number[] = new Array(this.chunks.length).fill(0);
    const matchedPerChunk: string[][] = Array.from({ length: this.chunks.length }, () => []);

    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      const dv = this.docVectors[i];
      let bm25 = 0;
      let dot = 0;

      for (const [term, raw] of qUnique.entries()) {
        const tf = ch.terms.get(term) ?? 0;
        if (tf === 0) continue;
        matchedPerChunk[i].push(raw);

        const norm = 1 - b + b * (ch.length / Math.max(1, this.avgLen));
        bm25 += this.idfBM25(term) * ((tf * (k1 + 1)) / (tf + k1 * norm));

        const qw = qWeights.get(term) ?? 0;
        const dw = dv.weights.get(term) ?? 0;
        dot += qw * dw;
      }

      bm25Scores[i] = bm25;
      cosScores[i] = dot / (qNorm * dv.norm);
    }

    const bm25Order = this.chunks
      .map((_, i) => i)
      .sort((a, bIdx) => bm25Scores[bIdx] - bm25Scores[a]);
    const cosOrder = this.chunks
      .map((_, i) => i)
      .sort((a, bIdx) => cosScores[bIdx] - cosScores[a]);

    const bm25Rank = new Map<number, number>();
    const cosRank = new Map<number, number>();
    bm25Order.forEach((id, idx) => bm25Rank.set(id, idx + 1));
    cosOrder.forEach((id, idx) => cosRank.set(id, idx + 1));

    const rrfK = 60;
    const ranked = this.chunks
      .map((ch, i) => {
        const rB = bm25Scores[i] > 0 ? 1 / (rrfK + (bm25Rank.get(i) ?? 999)) : 0;
        const rC = cosScores[i] > 0 ? 1 / (rrfK + (cosRank.get(i) ?? 999)) : 0;
        const rrf = rB + rC;
        const sortScore =
          mode === "bm25" ? bm25Scores[i] : mode === "dense" ? cosScores[i] : rrf;
        return { ch, i, bm25: bm25Scores[i], cos: cosScores[i], rrf, sortScore };
      })
      .filter((x) => x.sortScore > 0)
      .sort((a, bIdx) => bIdx.sortScore - a.sortScore)
      .slice(0, topK);

    return ranked.map((x, idx) => ({
      rank: idx + 1,
      chunkId: x.ch.id,
      docId: x.ch.docId,
      docTitle: x.ch.docTitle,
      section: x.ch.section,
      text: x.ch.text,
      startChar: x.ch.startChar,
      endChar: x.ch.endChar,
      bm25Score: Number(x.bm25.toFixed(3)),
      cosineScore: Number(x.cos.toFixed(3)),
      rrfScore: Number(x.rrf.toFixed(5)),
      matchedTerms: matchedPerChunk[x.i],
    }));
  }

  answer(question: string, topK = 4, sampleQuestions: string[] = []): GroundedAnswerResult {
    const hits = this.search(question, { mode: "hybrid", topK });
    const qStems = Array.from(new Set(tokenize(question).map((t) => t.stem)));

    if (hits.length === 0 || (hits[0].bm25Score < 0.8 && hits[0].cosineScore < 0.14)) {
      return {
        question,
        corpus: this.corpusId,
        abstained: true,
        abstainReason:
          hits.length === 0
            ? "No matching corpus terms were found for this question."
            : `Low grounding confidence (max BM25=${hits[0].bm25Score.toFixed(2)}, max cosine=${hits[0].cosineScore.toFixed(2)}).`,
        answer:
          "I do not have sufficient grounded context in the selected corpus to answer this question accurately. Try another corpus or ask_github_repo for a specific repository.",
        groundedness: 0,
        sources: [],
        followUpSuggestions: sampleQuestions.slice(0, 3),
      };
    }

    // Extract highest-coverage sentences from top retrieved passages
    const candidates: Array<{
      text: string;
      citation: number;
      score: number;
      hit: SearchHit;
    }> = [];

    hits.forEach((hit, idx) => {
      const sents = splitSentences(hit.text);
      sents.forEach((s, sIdx) => {
        const sStems = new Set(tokenize(s).map((t) => t.stem));
        const overlap = qStems.filter((q) => sStems.has(q)).length;
        const cov = qStems.length > 0 ? overlap / qStems.length : 0;
        const rankBoost = 1 / (1 + 0.25 * idx);
        const leadBoost = sIdx === 0 ? 0.05 : 0;
        const cleanSent = s.replace(/^[•*-]\s+/, "").replace(/[.,;:]+\.$/, ".").trim();
        candidates.push({
          text: /[.!?]$/.test(cleanSent) ? cleanSent : `${cleanSent}.`,
          citation: idx + 1,
          score: 0.65 * cov + 0.35 * rankBoost + leadBoost,
          hit,
        });
      });
    });

    candidates.sort((a, b) => b.score - a.score);
    const chosen: typeof candidates = [];
    for (const c of candidates) {
      if (chosen.length >= 3) break;
      if (!chosen.some((prev) => prev.text === c.text)) {
        chosen.push(c);
      }
    }

    const answerText =
      chosen.length > 0
        ? chosen.map((c) => `${c.text} [${c.citation}]`).join(" ")
        : `${hits[0].text.slice(0, 260).trim()} [1]`;

    const citedSet = new Set(chosen.length > 0 ? chosen.map((c) => c.citation) : [1]);
    const sources = Array.from(citedSet)
      .sort((a, b) => a - b)
      .map((num) => {
        const h = hits[num - 1];
        return {
          citation: num,
          docId: h.docId,
          docTitle: h.docTitle,
          section: h.section,
          excerpt: h.text.slice(0, 240) + (h.text.length > 240 ? "…" : ""),
          bm25Score: h.bm25Score,
          cosineScore: h.cosineScore,
          rrfScore: h.rrfScore,
        };
      });

    // Groundedness: share of answer content stems directly verified in cited passages
    const citedStems = new Set<string>();
    for (const s of sources) {
      const h = hits[s.citation - 1];
      for (const t of tokenize(`${h.docTitle} ${h.section} ${h.text}`)) {
        citedStems.add(t.stem);
      }
    }
    const ansStems = tokenize(chosen.map((c) => c.text).join(" ")).map((t) => t.stem);
    const verified = ansStems.filter((t) => citedStems.has(t)).length;
    const groundedness = ansStems.length > 0 ? Number((verified / ansStems.length).toFixed(2)) : 0;

    return {
      question,
      corpus: this.corpusId,
      abstained: false,
      abstainReason: null,
      answer: answerText,
      groundedness,
      sources,
      followUpSuggestions: sampleQuestions.filter((q) => q !== question).slice(0, 2),
    };
  }
}
