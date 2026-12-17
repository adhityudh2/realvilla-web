This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## REALVILLA CRM connection

The site sends every form and every WhatsApp, phone or email click to the REALVILLA CRM.
The emails to the team keep working exactly as before; the CRM call runs after the
response (`after()` from `next/server`), so a visitor never waits on it and a CRM
problem never stops a form.

Set these on the server (Vercel project settings, or `.env.local` when running locally):

| Variable | What it is |
| --- | --- |
| `CRM_URL` | The CRM's address, for example `https://crm.realvilla.es` (no trailing `/api`). |
| `CRM_LEADS_SECRET` | The same value as `LEADS_WEBHOOK_SECRET` in the CRM. At least 24 characters. Keep it secret. |

When either is missing, nothing is sent and the site behaves as before.

What is sent (see `lib/crm.ts`):

- **Contact form** → `contact` lead. From a property page it carries the property code and becomes a `property_enquiry`.
- **Sell form** → `valuation` lead with the picked address, the municipality found in it, the map position and the two consent boxes with the exact wording shown.
- **Mortgage form** → `mortgage` lead.
- **Offer** → `offer` lead with the amount, conditions, deposit, ID number and the receipt and offer PDF files (PDF, JPG, PNG or WebP; other receipt types still go by email).
- **Clicks** on WhatsApp, phone and email links → `/api/track/` → a CRM event, linked to the property when the page has one (`data-property-code`).

Each request is signed with HMAC-SHA256 (`x-realvilla-signature: t=<ms>,v1=<base64url>`).
A lead id is built from the submission itself, so sending the same form twice makes one lead.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
