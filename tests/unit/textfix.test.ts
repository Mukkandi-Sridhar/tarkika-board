import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import { TextFixer, editDistance } from '../../src/main/textfix';

const hasDict = fs.existsSync('/usr/share/dict/words');
const dict = new Set(
  fs.existsSync('/usr/share/dict/words')
    ? fs.readFileSync('/usr/share/dict/words', 'utf8').split('\n').map((w) => w.toLowerCase())
    : ['taken', 'the', 'cat', 'sat', 'on', 'mat', 'window', 'hello', 'context', 'network', 'test', 'set', 'step'],
);
const f = new TextFixer(dict);

describe('handwriting clean-up', () => {
  it('fixes near-miss AI words', () => {
    expect(f.improve({ text: 'saftmax', alternatives: [] }).text).toBe('softmax');
    expect(f.improve({ text: 'infovenco', alternatives: ['infevenco', 'infovence'] }).text).toBe('inference');
    expect(f.improve({ text: 'cantext windaw', alternatives: [] }).text).toBe('context window');
  });
  it('turns a standalone Al into AI, but not inside words', () => {
    expect(f.improve({ text: 'Hello Al', alternatives: [] }).text).toBe('Hello AI');
    expect(f.improve({ text: 'Ship Real Al', alternatives: [] }).text).toBe('Ship Real AI');
    expect(f.fixWords('Also Alpha').text).toBe('Also Alpha');
  });
  it('never changes real words', () => {
    expect(f.improve({ text: 'taken', alternatives: ['token'] }).text).toBe('taken');
    expect(f.improve({ text: 'the cat sat on the mat', alternatives: [] }).text).toBe('the cat sat on the mat');
  });
  it('prefers the alternative that is made of real words', () => {
    expect(f.improve({ text: 'nevral netwark', alternatives: ['neural network'] }).text).toBe('neural network');
  });
  it('keeps numbers, symbols and case', () => {
    expect(f.improve({ text: 'f(x) = 2x + 1', alternatives: [] }).text).toBe('f(x) = 2x + 1');
    expect(f.improve({ text: 'Accuracy 95%', alternatives: [] }).text).toBe('Accuracy 95%');
    expect(f.improve({ text: 'RELU', alternatives: [] }).text).toBe('RELU');
  });
  it.skipIf(!hasDict)('accepts plurals and verb forms of known words', () => {
    expect(f.isKnown('networks')).toBe(true);
    expect(f.isKnown('learned')).toBe(true);
  });
  it('fixes near-miss AI phrases from the 200-case run', () => {
    const cases: [string, string[], string][] = [
      ['Hello Al', ['Hello A', 'Helo Al'], 'Hello AI'],
      ['loss tunction', ['loss unction', 'oss tunction'], 'loss function'],
      ['fine turing', ['fine tuning', 'fire turing'], 'fine tuning'],
      ['lass functian', ['pass functian', 'Pass functian'], 'loss function'],
      ['zera shat', ['sera shat', 'eera shat'], 'zero shot'],
      ['darning rate', ['darning nate', 'darning rade'], 'learning rate'],
      ['Boss function', ['Boss punction', 'Pass function'], 'Loss function'], // keeps the capital it saw
      ['Ship Real Ad', ['Ship Real A', 'Ship Real d'], 'Ship Real AI'],
      ['Ship Real Af', ['Ship Real Al', 'Ship Real At'], 'Ship Real AI'],
      ['Why RAD warks', ['Why RAG warks', 'Why RAB warks'], 'Why RAG works'],
      ['Hella AI', ['Hella AT', 'Hella A'], 'Hello AI'],
    ];
    for (const [text, alternatives, want] of cases) expect(f.improve({ text, alternatives }).text, text).toBe(want);
  });
  it('leaves ordinary words alone when there is no English word list (Windows)', () => {
    const bare = new TextFixer(new Set());
    expect(bare.improve({ text: 'the boss said', alternatives: [] }).text).toBe('the boss said');
    expect(bare.improve({ text: 'the cat sat', alternatives: [] }).text).toBe('the cat sat');
  });
  it.skipIf(!hasDict)('does not force phrases onto unrelated writing', () => {
    expect(f.improve({ text: 'the boss said', alternatives: [] }).text).toBe('the boss said');
    expect(f.improve({ text: 'fine dining', alternatives: [] }).text).toBe('fine dining');
    expect(f.improve({ text: 'Plan A', alternatives: [] }).text).toBe('Plan A');
  });
  it('fixes readings seen on the real board', () => {
    expect(f.improve({ text: 'Transtormes', alternatives: [] }).text).toBe('Transformer');
    expect(f.improve({ text: 'Jood morning?', alternatives: [] }).text).toBe('Good morning?');
    expect(f.improve({ text: 'attention mechanisom', alternatives: [] }).text).toBe('attention mechanism');
  });
  it('edit distance', () => {
    expect(editDistance('saftmax', 'softmax')).toBe(1);
  });
});
