import { requireReviewer } from '../../../lib/access.js';
import { endpoint, json } from '../../../lib/http.js';
import { providerDashboard } from '../../../lib/leads.js';

export const GET = endpoint(async request => {
  requireReviewer(request);
  return json(await providerDashboard(request));
});
