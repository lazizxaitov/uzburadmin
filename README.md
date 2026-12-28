This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Local authentication

Set server-only variables in the process environment or an untracked local environment file.
Use unique test values for local work. No accounts or signing secrets are supplied by default.

- Set `AUTH_SECRET` to a random secret of at least 32 bytes for staff sessions and registration codes. Changing it invalidates staff sessions and pending codes.
- Set `ADMIN_USER` and `ADMIN_PASS` to enable admin login.
- Configure the cashier through the admin settings or provide both `CASHIER_USER` and `CASHIER_PASS`. The saved account takes precedence. Changing its password invalidates current cashier sessions.
- Set `MOBILE_API_KEY` or save a mobile key in the admin settings. Public routes require the matching `x-api-key` header. A saved key takes precedence.
- Leave a password or key field empty to retain its stored value. Enter fresh credentials when changing a provider address or Poster account.

On first access SQLite schema v2 hashes existing custom cashier passwords, retires the old default and invalidates legacy SMS challenges. Staff and customer sessions last seven days. Login and registration requests are limited to ten per minute per IP and endpoint per process. A reverse proxy must replace untrusted forwarding headers.

Run `npm run build` followed by `npm run test:integration` to exercise the standalone server with temporary databases and local SMS simulation.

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

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
