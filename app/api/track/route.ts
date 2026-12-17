import { after } from 'next/server';
import { CrmEventType, crmEnabled, crmLocale, sendEventToCrm } from '@/lib/crm';

const TYPES: CrmEventType[] = ['whatsapp_click', 'phone_click', 'email_click'];

/**
 * Receives a click on a WhatsApp, phone or email link (sent by CrmClickTracker
 * with navigator.sendBeacon) and records it in the CRM, signed, after the response.
 * Always answers 204 so the browser never shows an error for it.
 */
export async function POST(request: Request) {
  try {
    if (!crmEnabled()) return new Response(null, { status: 204 });
    const raw = await request.text();
    if (raw.length > 2000) return new Response(null, { status: 204 });
    const body = JSON.parse(raw);
    const type = TYPES.find((t) => t === body?.type);
    if (!type) return new Response(null, { status: 204 });
    const code = typeof body.propertyCode === 'string' ? body.propertyCode.trim().slice(0, 40) : '';
    const path = typeof body.path === 'string' && body.path.startsWith('/') ? body.path.slice(0, 300) : undefined;
    const event = {
      type,
      propertyCode: /^[A-Za-z0-9_-]+$/.test(code) ? code : undefined,
      path,
      locale: crmLocale(body.locale),
    };
    after(() => sendEventToCrm(event).then(() => undefined));
  } catch {
    // A bad body is ignored on purpose.
  }
  return new Response(null, { status: 204 });
}
