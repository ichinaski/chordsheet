// The sheet in the link (the contract for other apps is docs/INTEGRATION.md): `#s=1.<data>&t=2&style=chordsAs:roman,minor:minus`.
// `s` is the full text (header lines and body) as Harmonics writes it: version 1 is the UTF-8 text compressed
// with CompressionStream('deflate-raw'), version 0 the plain UTF-8 text; both base64url without padding.
// `t` is the transposition and `style` the sheet's own layout values; both are left out when unset.
// Harmonics links (`#/sheet?s=…`) open too; their `b` (bars per row) and `f` (fit to N pages)
// parameters are dropped: Holst's layout and its Fit to 1 Page setting work differently. Decoding never
// throws: a damaged link gives an error result.

import { SETTINGS, cleanOverrides, clampTranspose, type SheetStyleOverrides } from './style';

export type DecodeResult = { ok: true; text: string } | { ok: false; error: string };

const CORRUPT_LINK = 'This link’s sheet data is damaged and can’t be read.';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function transform(bytes: Uint8Array, stream: TransformStream<BufferSource, Uint8Array>): Promise<Uint8Array> {
  const output = new Blob([bytes as BufferSource]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

const hasCompression = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/** The uncompressed `s` value, synchronous, for writing the link as the page is left. */
export function encodeTextPlain(text: string): string {
  return `0.${bytesToBase64Url(new TextEncoder().encode(text))}`;
}

export async function encodeText(text: string): Promise<string> {
  if (hasCompression()) {
    try {
      return `1.${bytesToBase64Url(await transform(new TextEncoder().encode(text), new CompressionStream('deflate-raw')))}`;
    } catch {
      // Fall through to the uncompressed form.
    }
  }
  return encodeTextPlain(text);
}

export async function decodeText(value: string): Promise<DecodeResult> {
  const dot = value.indexOf('.');
  const version = dot < 0 ? '' : value.slice(0, dot);
  if (version !== '0' && version !== '1') return { ok: false, error: 'This link’s sheet data is in an unknown format.' };
  const bytes = base64UrlToBytes(value.slice(dot + 1));
  if (!bytes) return { ok: false, error: CORRUPT_LINK };
  let utf8 = bytes;
  if (version === '1') {
    if (!hasCompression()) return { ok: false, error: 'This browser can’t open compressed sheets. Try a newer browser.' };
    try {
      utf8 = await transform(bytes, new DecompressionStream('deflate-raw'));
    } catch {
      return { ok: false, error: CORRUPT_LINK };
    }
  }
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(utf8) };
  } catch {
    return { ok: false, error: CORRUPT_LINK };
  }
}

export interface LinkState {
  /** The encoded `s` value, or null for a link without a sheet. */
  data: string | null;
  transpose: number;
  style: SheetStyleOverrides;
}

/** Reads a location hash: ours (`#s=…`) or Harmonics' (`#/sheet?s=…`). */
export function parseHash(hash: string): LinkState {
  let query = hash.replace(/^#/, '');
  const question = query.indexOf('?');
  if (query.startsWith('/')) query = question < 0 ? '' : query.slice(question + 1);
  const params = new URLSearchParams(query);
  const style: Record<string, string> = {};
  for (const pair of (params.get('style') ?? '').split(',')) {
    const colon = pair.indexOf(':');
    if (colon > 0) style[pair.slice(0, colon)] = pair.slice(colon + 1);
  }
  const data = params.get('s');
  return { data: data && data !== '' ? data : null, transpose: clampTranspose(Number(params.get('t') ?? 0)), style: cleanOverrides(style) };
}

/** The hash for a sheet: `#s=…`, with `t` and `style` only when set. */
export function buildHash(data: string, transpose: number, style: SheetStyleOverrides): string {
  let hash = `#s=${data}`;
  if (transpose !== 0) hash += `&t=${transpose}`;
  const pairs = SETTINGS.filter((s) => style[s] !== undefined).map((s) => `${s}:${String(style[s])}`);
  if (pairs.length > 0) hash += `&style=${pairs.join(',')}`;
  return hash;
}
