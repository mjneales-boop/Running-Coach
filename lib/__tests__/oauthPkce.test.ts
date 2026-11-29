import { describe, it, expect, beforeAll } from 'vitest';
import crypto from 'crypto';
import { codeVerifierFor, codeChallengeFor } from '../oauthState.js';

beforeAll(() => {
  process.env.SESSION_PASSWORD = 'test-secret-for-pkce-derivation-only';
});

const STATE = 'eyJ1aWQiOiJ1LTEifQ.c2lnbmF0dXJl';

describe('stateless PKCE', () => {
  it('derives a verifier of legal length and charset', () => {
    const v = codeVerifierFor(STATE);
    // RFC 7636: 43–128 characters from the unreserved set.
    expect(v.length).toBeGreaterThanOrEqual(43);
    expect(v.length).toBeLessThanOrEqual(128);
    expect(v).toMatch(/^[A-Za-z0-9\-._~]+$/);
  });

  // The callback recomputes the verifier from the state it was handed, so the
  // same state must always give the same verifier or the exchange fails.
  it('is deterministic for a given state', () => {
    expect(codeVerifierFor(STATE)).toBe(codeVerifierFor(STATE));
    expect(codeChallengeFor(STATE)).toBe(codeChallengeFor(STATE));
  });

  it('gives a different verifier per state', () => {
    expect(codeVerifierFor(STATE)).not.toBe(codeVerifierFor(`${STATE}x`));
  });

  it('produces a real S256 challenge for the verifier', () => {
    const expected = crypto.createHash('sha256').update(codeVerifierFor(STATE)).digest('base64url');
    expect(codeChallengeFor(STATE)).toBe(expected);
  });

  // The whole point of deriving rather than embedding: the state travels in the
  // redirect URL, so the verifier must not be recoverable from it.
  it('does not leak the verifier into the state', () => {
    expect(STATE).not.toContain(codeVerifierFor(STATE));
    expect(codeChallengeFor(STATE)).not.toBe(codeVerifierFor(STATE));
  });

  it('changes completely if the server secret changes', () => {
    const before = codeVerifierFor(STATE);
    process.env.SESSION_PASSWORD = 'a-different-secret';
    const after = codeVerifierFor(STATE);
    process.env.SESSION_PASSWORD = 'test-secret-for-pkce-derivation-only';
    expect(after).not.toBe(before);
    expect(codeVerifierFor(STATE)).toBe(before);
  });
});
