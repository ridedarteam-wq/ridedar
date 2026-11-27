function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newId(prefix: string): string {
  return `${prefix}-${randomHex(4).toUpperCase()}`;
}

/** 128-bit unguessable token for private share links. */
export function newToken(): string {
  return randomHex(16);
}
