// Careful clean-up of recognised handwriting for an AI classroom. Pure (no Electron), unit-tested.
// Rules, in order of trust:
//  1. Among the recogniser's own top readings, prefer the one made of real words.
//  2. A word that is NOT a real English word and is 1–2 letters away from an AI term becomes that term
//     ("saftmax" → "softmax"). Real words are never changed ("taken" stays "taken", not "token").
//  3. A standalone "Al" is "AI" (capital I and small l look the same in handwriting).

export const AI_VOCAB = [
  'AI', 'LLM', 'LLMs', 'GPT', 'RAG', 'MCP', 'API', 'APIs', 'JSON', 'SQL', 'GPU', 'GPUs', 'CPU', 'NLP', 'CNN', 'RNN', 'LSTM', 'BERT', 'ReLU', 'GELU',
  'softmax', 'sigmoid', 'tanh', 'argmax', 'logits', 'logit', 'embedding', 'embeddings', 'tokenizer', 'tokenizers', 'token', 'tokens', 'tokenization',
  'transformer', 'transformers', 'attention', 'encoder', 'decoder', 'backprop', 'backpropagation', 'gradient', 'gradients', 'descent', 'optimizer',
  'Adam', 'epoch', 'epochs', 'dropout', 'overfitting', 'underfitting', 'hyperparameter', 'hyperparameters', 'inference', 'finetune', 'finetuning',
  'tuning', 'LoRA', 'quantization', 'pretraining', 'pretrained', 'prompt', 'prompts', 'prompting', 'chatbot', 'agent', 'agents', 'agentic',
  'multimodal', 'vector', 'vectors', 'chunking', 'chunk', 'chunks', 'reranker', 'reranking', 'retriever', 'retrieval', 'cosine', 'similarity',
  'dataset', 'datasets', 'eval', 'evals', 'benchmark', 'hallucination', 'hallucinations', 'guardrails', 'Tarkika', 'OpenAI', 'Anthropic',
  'Claude', 'Gemini', 'Llama', 'Mistral', 'PyTorch', 'TensorFlow', 'NumPy', 'pandas', 'Python', 'LangChain', 'neural', 'network', 'networks',
  'neuron', 'neurons', 'layer', 'layers', 'weights', 'biases', 'bias', 'activation', 'function', 'loss', 'accuracy', 'precision', 'recall',
  'training', 'validation', 'context', 'window', 'temperature', 'model', 'models', 'language', 'learning', 'machine', 'deep', 'database',
  'pipeline', 'pipelines', 'retrieve', 'generation', 'generative', 'classification', 'regression', 'clustering', 'supervised', 'unsupervised',
  'reinforcement', 'reward', 'policy', 'matrix', 'matrices', 'tensor', 'tensors', 'dimension', 'dimensions', 'probability', 'distribution',
  'sampling', 'batch', 'latency', 'throughput', 'parameters', 'parameter', 'billion', 'million', 'query', 'queries', 'keys', 'values', 'head', 'heads',
  'mechanism', 'mechanisms', 'positional', 'normalization', 'residual', 'feedforward', 'multihead', 'causal', 'masked', 'autoregressive', 'pretrain', 'corpus',
  'vocabulary', 'perplexity', 'beam', 'greedy', 'decoding', 'logprob', 'sparse', 'dense', 'semantic', 'lexical', 'hybrid', 'grounding', 'citation', 'citations',
];

const VOCAB_BY_LOWER = new Map(AI_VOCAB.map((w) => [w.toLowerCase(), w]));

/** Phrases an AI teacher writes often. A reading close to one of these (word by word) becomes the phrase. */
export const AI_PHRASES = [
  'loss function', 'learning rate', 'fine tuning', 'few shot', 'zero shot', 'one shot', 'neural network', 'neural networks', 'gradient descent',
  'context window', 'chain of thought', 'cosine similarity', 'vector database', 'vector store', 'training data', 'test set', 'training set',
  'validation set', 'language model', 'large language model', 'tool call', 'tool calls', 'Hello AI', 'Ship Real AI', 'RAG pipeline',
  'weights and biases', 'attention is all you need', 'machine learning', 'deep learning', 'next token', 'next token prediction', 'batch size',
  'hidden layer', 'hidden layers', 'activation function', 'cross entropy', 'mean squared error', 'feed forward', 'self attention',
  'multi head attention', 'positional encoding', 'word embeddings', 'system prompt', 'user prompt', 'prompt engineering', 'temperature sampling',
  'top k', 'top p', 'key value', 'how it works', 'good morning', 'good afternoon', 'good evening', 'thank you',
  'hello everyone', 'any questions', 'transformer decoder', 'transformer encoder', 'encoder decoder', 'attention mechanism', 'RAG works', 'it works', 'model weights', 'open source', 'real world', 'step by step',
];

function wordDistanceOk(a: string, b: string): number | null {
  const d = editDistance(a.toLowerCase(), b.toLowerCase());
  const limit = b.length >= 7 ? 2 : b.length >= 3 ? 1 : 0;
  return d <= limit ? d : null;
}

export interface Reading {
  text: string;
  alternatives: string[];
}

export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function matchCase(original: string, word: string): string {
  if (word !== word.toLowerCase()) return word; // vocabulary spelling wins for names/acronyms (ReLU, PyTorch)
  if (original === original.toUpperCase() && original.length > 1) return word.toUpperCase();
  if (original[0] === original[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}

export class TextFixer {
  /** Without a real English word list (e.g. on Windows) ordinary words can't be told from typos: leave them alone. */
  private readonly hasDictionary: boolean;
  constructor(private readonly dictionary: Set<string>) {
    this.hasDictionary = dictionary.size > 10000;
  }

  isKnown(word: string): boolean {
    const w = word.toLowerCase();
    if (this.dictionary.has(w) || VOCAB_BY_LOWER.has(w)) return true;
    // The macOS word list has few plurals or verb forms: accept them via their base word.
    for (const end of ['s', 'es', 'ed', 'd', 'ing', 'er', 'ly']) {
      if (w.length > end.length + 2 && w.endsWith(end)) {
        const base = w.slice(0, -end.length);
        if (this.dictionary.has(base) || VOCAB_BY_LOWER.has(base) || (end === 'ing' && this.dictionary.has(base + 'e'))) return true;
      }
    }
    return false;
  }

  /** Fixes single words; returns the new text and how many words were changed. */
  fixWords(text: string): { text: string; changes: number } {
    let changes = 0;
    const out = text.replace(/[A-Za-z]+/g, (w, offset: number, all: string) => {
      const before = all[offset - 1] ?? ' ',
        after = all[offset + w.length] ?? ' ';
      if (w === 'Al' && !/[A-Za-z]/.test(before) && !/[a-z]/.test(after)) {
        changes++;
        return 'AI';
      }
      if (w.length < 4 || !this.hasDictionary || this.isKnown(w)) return w;
      const lw = w.toLowerCase();
      const limit = lw.length >= 7 ? 2 : 1;
      let best: string | null = null,
        bestD = 99,
        bestLen = 99,
        tie = false;
      for (const [lv, v] of VOCAB_BY_LOWER) {
        const d = editDistance(lw, lv);
        const ld = Math.abs(lv.length - lw.length);
        // Closest word wins; on a tie, the one of the same length as what was written.
        if (d < bestD || (d === bestD && ld < bestLen)) {
          best = v;
          bestD = d;
          bestLen = ld;
          tie = false;
        } else if (d === bestD && ld === bestLen) tie = true;
      }
      if (best && bestD <= limit && !tie) {
        changes++;
        return matchCase(w, best);
      }
      return w;
    });
    return { text: out, changes };
  }

  /**
   * Replaces a run of words that is a near-miss of a known AI phrase ("lass function" → "loss function").
   * Every word must be close, at least one must already be exact, and the total change stays small.
   */
  fixPhrases(text: string): { text: string; changes: number } {
    const tokens = text.split(/(\s+)/); // keep the original spacing
    const words = tokens.filter((_, i) => i % 2 === 0);
    let changes = 0;
    const exactPhrases = new Set(AI_PHRASES.map((p) => p.toLowerCase()));
    // Longest phrases first, so "large language model" wins over "language model".
    for (const phrase of [...AI_PHRASES].sort((a, b) => b.split(' ').length - a.split(' ').length)) {
      const pw = phrase.split(' ');
      for (let start = 0; start + pw.length <= words.length; start++) {
        const win = words.slice(start, start + pw.length);
        if (win.some((w) => !/^[A-Za-z]+[.,!?:;]?$/.test(w))) continue;
        // Already exactly an AI phrase (e.g. "neural network"): leave it alone.
        if (exactPhrases.has(win.map((w) => w.replace(/[.,!?:;]$/, '').toLowerCase()).join(' '))) continue;
        let total = 0,
          exact = 0,
          ok = true;
        const raw = win.map((w, k) => editDistance(w.replace(/[.,!?:;]$/, '').toLowerCase(), pw[k].toLowerCase()));
        const exactCount = raw.filter((d) => d === 0).length;
        win.forEach((w, k) => {
          const clean = w.replace(/[.,!?:;]$/, '');
          let d = wordDistanceOk(clean, pw[k]);
          // Two-letter words ("AI") may be one letter off only when the rest of the phrase is exactly right.
          if (d === null && pw[k].length === 2 && raw[k] === 1 && exactCount >= 2) d = 1;
          if (d === null) ok = false;
          else {
            total += d;
            if (d === 0) exact++;
          }
        });
        // Either one word is already right and the rest are close, or every word is just one letter off.
        if (!ok || total === 0 || total > Math.max(2, pw.length) || (exact === 0 && total > pw.length - 0) || pw.length < 2) continue;
        if (exact === 0 && win.some((w, k) => editDistance(w.toLowerCase(), pw[k].toLowerCase()) > 1)) continue;
        win.forEach((w, k) => {
          const punct = /[.,!?:;]$/.test(w) ? w.slice(-1) : '';
          words[start + k] = matchCase(w.replace(/[.,!?:;]$/, ''), pw[k]) + punct;
        });
        changes += total;
      }
    }
    return { text: tokens.map((t, i) => (i % 2 === 0 ? words[i / 2] : t)).join(''), changes };
  }

  /** Picks the most sensible reading among the recogniser's candidates and cleans it up. */
  improve(r: Reading): Reading {
    const candidates = [r.text, ...r.alternatives].filter(Boolean);
    let best = { text: r.text, score: -Infinity };
    candidates.forEach((c, i) => {
      const w1 = this.fixWords(c);
      const p = this.fixPhrases(w1.text);
      const words = p.text.match(/[A-Za-z]+/g) ?? [];
      const known = words.filter((w) => this.isKnown(w)).length;
      const unknown = words.length - known;
      const ai = words.filter((w) => VOCAB_BY_LOWER.has(w.toLowerCase())).length;
      const phraseHits = AI_PHRASES.filter((ph) => (' ' + p.text.toLowerCase() + ' ').includes(' ' + ph.toLowerCase() + ' ')).length;
      // Real words win, AI terms and AI phrases win more; the recogniser's own order and small edits break ties.
      // (An AI term alone is worth less than the recogniser's own preference, so "taken" never becomes "token".)
      const score = known * 3 - unknown * 3 + ai * 0.4 + phraseHits * 2 - (w1.changes + p.changes) * 0.3 - i * 0.5;
      if (score > best.score) best = { text: p.text, score };
    });
    const others = candidates.filter((c) => c !== best.text);
    return { text: best.text, alternatives: others };
  }
}
