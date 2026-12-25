import { endpoint, json } from '../../../../lib/http.js';
import { receivePayment } from '../../../../lib/payments.js';

export const POST = endpoint(async request => {
  const result = await receivePayment(request);
  return json(result, result.accepted ? 200 : 409);
});
