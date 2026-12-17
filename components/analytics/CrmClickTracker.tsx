'use client';

import { useEffect } from 'react';

type ClickType = 'whatsapp_click' | 'phone_click' | 'email_click';

function clickType(href: string): ClickType | null {
  const h = href.trim().toLowerCase();
  if (h.startsWith('tel:')) return 'phone_click';
  if (h.startsWith('mailto:')) return 'email_click';
  try {
    const host = new URL(h, window.location.href).hostname;
    if (host === 'wa.me' || host === 'api.whatsapp.com' || host === 'web.whatsapp.com' || host === 'whatsapp.com' || host === 'www.whatsapp.com') {
      return 'whatsapp_click';
    }
  } catch {
    // Not a URL we track.
  }
  return null;
}

/**
 * Tells the CRM when a visitor clicks a WhatsApp, phone or email link, so the
 * agency can see which properties start conversations outside the forms.
 * One listener for the whole site, so no button needs changing. The property
 * comes from the nearest element with data-property-code (or the page's one).
 */
export default function CrmClickTracker({ locale }: { locale?: string }) {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 && event.button !== 1) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const type = clickType(anchor.getAttribute('href') || '');
      if (!type) return;
      const holder =
        (anchor.closest('[data-property-code]') as HTMLElement | null) ||
        (document.querySelector('[data-property-code]') as HTMLElement | null);
      const body = JSON.stringify({
        type,
        propertyCode: holder?.dataset.propertyCode || undefined,
        path: window.location.pathname,
        locale,
      });
      try {
        const sent = navigator.sendBeacon?.('/api/track/', new Blob([body], { type: 'application/json' }));
        if (!sent) {
          void fetch('/api/track/', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
        }
      } catch {
        // Tracking must never get in the way of the click.
      }
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('auxclick', onClick, true);
    };
  }, [locale]);

  return null;
}
