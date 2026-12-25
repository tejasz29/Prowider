import { createHash, createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { HttpError } from './http.js';

const cookieName = 'prowider_review';
const duration = 8 * 60 * 60;

export function sameSecret(input, expected) {
  if (typeof input !== 'string' || !expected) return false;
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(input), digest(expected));
}

function sessionSignature(value) {
  return createHmac('sha256', process.env.REVIEWER_KEY).update('review:' + value).digest('hex');
}

export function sessionCookie(request, key) {
  const reviewerKey = process.env.REVIEWER_KEY;
  if (!reviewerKey || reviewerKey.length < 24) throw new HttpError(503, 'Reviewer access is not configured.');
  if (!sameSecret(key, reviewerKey)) throw new HttpError(401, 'Incorrect reviewer key.');
  const value = `${Math.floor(Date.now() / 1000) + duration}.${randomBytes(16).toString('hex')}`;
  const secure = new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  return `${cookieName}=${value}.${sessionSignature(value)}; Path=/; Max-Age=${duration}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

export function requireReviewer(request) {
  const token = request.headers.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (token && process.env.REVIEWER_KEY?.length >= 24) {
    const [expiry, nonce, signature, extra] = token.split('.');
    if (!extra && /^\d{10}$/.test(expiry) && /^[a-f0-9]{32}$/.test(nonce) &&
        Number(expiry) > Date.now() / 1000 && sameSecret(signature, sessionSignature(`${expiry}.${nonce}`))) return;
  }
  throw new HttpError(401, 'Reviewer access is required.');
}
