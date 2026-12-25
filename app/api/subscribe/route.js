import { requireReviewer } from '../../../lib/access.js';
import { body, endpoint, json } from '../../../lib/http.js';
import { subscribe } from '../../../lib/payments.js';

export const POST = endpoint(async request => {
  requireReviewer(request);
  return json(await subscribe((await body(request))?.providerId), 201);
});
