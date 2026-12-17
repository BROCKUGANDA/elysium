import canonicalizeModule from 'canonicalize';
import { sha256 } from '@noble/hashes/sha256';
import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

type CanonicalizeFn = (input: unknown) => string | undefined;
const isCanonicalizeModule = (value: unknown): value is { default: CanonicalizeFn } =>
  typeof value === 'object' && value !== null && 'default' in value && typeof value.default === 'function';
const unwrappedCanonicalize: unknown = canonicalizeModule;
const canonicalize: CanonicalizeFn =
  typeof unwrappedCanonicalize === 'function'
    ? (unwrappedCanonicalize as CanonicalizeFn)
    : isCanonicalizeModule(unwrappedCanonicalize)
      ? unwrappedCanonicalize.default
      : () => undefined;

export function canonicalJson(value: unknown): string {
  const result = canonicalize(value);
  if (typeof result !== 'string') {
    throw new Error('Value is not canonically serializable');
  }
  return result;
}

export function sha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8ToBytes(input) : input;
  return bytesToHex(sha256(bytes));
}

export function hashCanonical(value: unknown): `0x${string}` {
  return `0x${sha256Hex(canonicalJson(value))}`;
}

export function keccak256Hex(input: string | Uint8Array): `0x${string}` {
  const bytes = typeof input === 'string' ? utf8ToBytes(input) : input;
  return `0x${bytesToHex(keccak_256(bytes))}`;
}

export function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i += 1) arr[i] = Math.floor(Math.random() * 256);
  }
  return bytesToHex(arr);
}

export function normalizeHex(value: string): string {
  return value.startsWith('0x') ? value.toLowerCase() : `0x${value.toLowerCase()}`;
}

export function bytes32FromString(value: string): `0x${string}` {
  const hex = normalizeHex(value);
  if (/^0x[0-9a-f]{64}$/.test(hex)) return hex as `0x${string}`;
  return keccak256Hex(value);
}
