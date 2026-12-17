/**
 * Sends website leads and click events to the REALVILLA CRM.
 *
 * The CRM checks an HMAC signature on every request:
 *   x-realvilla-signature: t=<unix ms>,v1=<base64url HMAC-SHA256 of "<t>.<body>">
 * where <body> is the `data` field for leads and the raw JSON body for events.
 *
 * Needs CRM_URL and CRM_LEADS_SECRET (the CRM's LEADS_WEBHOOK_SECRET). When either
 * is missing these helpers do nothing, so the site keeps working without a CRM.
 * They never throw: a CRM problem must never break a form for a visitor.
 *
 * Server-side only (it reads the secret). Call it from route handlers.
 */
import { createHash, createHmac } from 'node:crypto';

export type CrmForm = 'contact' | 'property_enquiry' | 'valuation' | 'mortgage' | 'offer';

export interface CrmLead {
  /** Stable id for this submission. The CRM ignores a second lead with the same id. */
  id: string;
  form: CrmForm;
  submittedAt?: string;
  locale?: 'en' | 'es';
  pageUrl?: string;
  name: string;
  email?: string;
  phone?: string;
  message?: string;
  propertyCode?: string;
  municipality?: string;
  propertyType?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  consent?: {
    privacy?: boolean;
    contact?: boolean;
    marketing?: boolean;
    wording?: { privacy?: string; contact?: string; marketing?: string };
  };
  offer?: {
    amount: number;
    conditions?: string;
    depositAmount?: number;
    idNumber?: string;
    address?: string;
    preferredLanguage?: string;
    reference?: string;
    validUntil?: string;
  };
}

export interface CrmFile {
  field: 'receipt' | 'offerPdf';
  fileName: string;
  contentType?: string;
  data: Buffer;
}

export type CrmEventType = 'whatsapp_click' | 'phone_click' | 'email_click';

const TIMEOUT_MS = 10_000;

function config() {
  const url = process.env.CRM_URL?.trim().replace(/\/+$/, '');
  const secret = process.env.CRM_LEADS_SECRET?.trim();
  return url && secret ? { url, secret } : null;
}

export function crmEnabled() {
  return config() !== null;
}

function sign(secret: string, body: string) {
  const t = Date.now();
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('base64url');
  return `t=${t},v1=${v1}`;
}

/** A short, stable id built from the parts of a submission (so a retry is not a second lead). */
export function leadId(prefix: string, ...parts: unknown[]) {
  const hash = createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
  return `${prefix}-${hash}`;
}

/** Drops empty strings, undefined and non-finite numbers, and cuts long text to the CRM's limits. */
function clean<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string') {
      const v = value.trim();
      if (v) out[key] = v;
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = value;
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      const nested = clean(value as object);
      if (Object.keys(nested).length) out[key] = nested;
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

const LIMITS: Partial<Record<keyof CrmLead, number>> = {
  pageUrl: 500,
  name: 200,
  email: 200,
  phone: 50,
  message: 5000,
  propertyCode: 40,
  municipality: 120,
  propertyType: 120,
  address: 300,
};

function trimToLimits(lead: CrmLead): CrmLead {
  const copy: Record<string, unknown> = { ...lead };
  for (const [key, max] of Object.entries(LIMITS)) {
    const v = copy[key];
    if (typeof v === 'string' && v.length > max!) copy[key] = v.slice(0, max);
  }
  return copy as unknown as CrmLead;
}

async function post(url: string, init: RequestInit): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
      if (res.ok) return true;
      const text = await res.text().catch(() => '');
      // 4xx means the CRM refused this request: retrying will not help.
      if (res.status < 500) {
        console.error(`[CRM] ${url} refused the request (${res.status}): ${text.slice(0, 300)}`);
        return false;
      }
      console.warn(`[CRM] ${url} answered ${res.status} (attempt ${attempt})`);
    } catch (err) {
      console.warn(`[CRM] ${url} could not be reached (attempt ${attempt}):`, err instanceof Error ? err.message : err);
    }
  }
  return false;
}

/** Sends one lead (with up to two files). Resolves to true when the CRM stored it. */
export async function sendLeadToCrm(lead: CrmLead, files: CrmFile[] = []): Promise<boolean> {
  const cfg = config();
  if (!cfg) return false;
  try {
    const payload = clean(trimToLimits(lead)) as CrmLead & { files?: { field: string; sha256: string; fileName: string }[] };
    const usable = files.filter((f) => f.data && f.data.length > 0).slice(0, 2);
    if (usable.length) {
      payload.files = usable.map((f) => ({
        field: f.field,
        sha256: createHash('sha256').update(f.data).digest('hex'),
        fileName: (f.fileName || f.field).slice(0, 200),
      }));
    }
    const data = JSON.stringify(payload);
    const form = new FormData();
    form.append('data', data);
    for (const f of usable) {
      form.append(f.field, new Blob([new Uint8Array(f.data)], { type: f.contentType || 'application/octet-stream' }), f.fileName || f.field);
    }
    return await post(`${cfg.url}/api/webhooks/website/leads`, {
      method: 'POST',
      headers: { 'x-realvilla-signature': sign(cfg.secret, data) },
      body: form,
    });
  } catch (err) {
    console.error('[CRM] Could not send the lead:', err);
    return false;
  }
}

/** Records a click on a WhatsApp, phone or email link. */
export async function sendEventToCrm(event: { type: CrmEventType; propertyCode?: string; path?: string; locale?: 'en' | 'es' }): Promise<boolean> {
  const cfg = config();
  if (!cfg) return false;
  try {
    const body = JSON.stringify(
      clean({
        type: event.type,
        propertyCode: event.propertyCode?.slice(0, 40),
        path: event.path?.slice(0, 300),
        locale: event.locale,
      }),
    );
    return await post(`${cfg.url}/api/webhooks/website/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-realvilla-signature': sign(cfg.secret, body) },
      body,
    });
  } catch (err) {
    console.error('[CRM] Could not send the event:', err);
    return false;
  }
}

export function crmLocale(locale: unknown): 'en' | 'es' | undefined {
  return locale === 'es' || locale === 'en' ? locale : undefined;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const MUNICIPALITY_ALIASES: Record<string, string> = {
  'la laguna': 'San Cristóbal de La Laguna',
  'guia de isora': 'Guía de Isora',
  'san sebastian': 'San Sebastián de La Gomera',
};

/**
 * Finds the municipality in a full address from the sell form, such as
 * "Calle Mayor 3, 38660 Adeje, Santa Cruz de Tenerife, España" → "Adeje".
 * The address parts are read in order, so the province (which shares its name
 * with the capital) only wins when no earlier part names a municipality.
 */
export function municipalityFromAddress(address: string | undefined, municipalities: readonly string[]): string | undefined {
  if (!address) return undefined;
  const byKey = new Map(municipalities.map((m) => [fold(m), m]));
  for (const raw of address.split(',')) {
    const part = fold(raw.replace(/\d+/g, ' '));
    if (!part) continue;
    const hit = byKey.get(part) ?? (MUNICIPALITY_ALIASES[part] && byKey.get(fold(MUNICIPALITY_ALIASES[part])));
    if (hit) return hit;
  }
  return undefined;
}
