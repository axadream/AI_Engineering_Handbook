import assert from 'node:assert/strict';

// Every marker occurs in the text, each one after the one before it.
export function assertInOrder(text, markers) {
  let from = 0;
  for (const marker of markers) {
    const at = text.indexOf(marker, from);
    assert.ok(at !== -1, `missing or out of order: ${marker}`);
    from = at + marker.length;
  }
}
