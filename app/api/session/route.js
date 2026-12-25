import { sessionCookie } from '../../../lib/access.js';
import { body, endpoint } from '../../../lib/http.js';

export const POST = endpoint(async request => {
  const cookie = sessionCookie(request, (await body(request))?.key);
  return Response.json({ signedIn: true }, { headers: { 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } });
});

export function DELETE() {
  return Response.json({ signedIn: false }, {
    headers: { 'Set-Cookie': 'prowider_review=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict', 'Cache-Control': 'no-store' },
  });
}
