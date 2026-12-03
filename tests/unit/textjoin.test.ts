import { describe, expect, it } from 'vitest';
import { continuation } from '../../src/renderer/engine/textjoin';

describe('adding late writing to typed words', () => {
  it('finishes a word', () => expect(continuation('HELL', 'HELLO')).toBe('O'));
  it('adds the next word with a space', () => expect(continuation('Hello', 'Hello world')).toBe(' world'));
  it('ignores case and spacing differences in the typed part', () => expect(continuation('Hello AI', 'hello Al is here')).toBeNull());
  it('matches across a different space', () => expect(continuation('Hello world', 'Helloworld today')).toBe(' today'));
  it('refuses a reading that changes the typed words', () => expect(continuation('HELL', 'HALLO')).toBeNull());
  it('refuses a reading that adds nothing', () => expect(continuation('Hello', 'Hello ')).toBeNull());
  it('refuses a shorter reading', () => expect(continuation('Hello', 'Hell')).toBeNull());
});
