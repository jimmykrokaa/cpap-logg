// Siden der du skriver passordet for å koble CPAP-logg til Claude. Egen funksjon, så antall forsøk kan begrenses.
import { authorize } from '../../lib/oauth.js';

export default async (request) => {
  if (request.method !== 'GET' && request.method !== 'POST') return new Response(null, { status: 405 });
  try {
    return await authorize(request, new URL(request.url).origin);
  } catch (e) {
    console.error('koble', e);
    return new Response('Serverfeil', { status: 500 });
  }
};

export const config = { path: '/oauth/authorize', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
