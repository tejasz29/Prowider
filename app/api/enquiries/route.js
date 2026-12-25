import { after } from 'next/server';
import { body, endpoint, json } from '../../../lib/http.js';
import { submitEnquiry } from '../../../lib/leads.js';
import { deliverNotifications } from '../../../lib/notifications.js';

export const POST = endpoint(async request => {
  const result = await submitEnquiry(await body(request));
  if (result.status === 'allocated') after(() => deliverNotifications(result.id));
  return json(result, 201);
});
