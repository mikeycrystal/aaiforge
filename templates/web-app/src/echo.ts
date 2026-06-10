export interface EchoResult { echo: string; length: number; }
// Deterministic: returns the text and its length.
export function echo(text: string): EchoResult {
  return { echo: text, length: text.length };
}
