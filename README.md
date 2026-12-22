# ShareVault — Secure File Sharing Platform

A production-ready MERN stack application for secure file sharing with auto-expiry, role-based access, storage limits, and public share links.

ShareVault uses **MinIO S3-compatible object storage** for storing uploaded files, while MongoDB stores file metadata, ownership, subscriptions, and application data.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 18, Tailwind CSS, React Query, React Hook Form, React Hot Toast |
| Backend | Node.js, Express.js, MongoDB, Mongoose, JWT |
| Database | MongoDB Atlas |
| Object Storage | MinIO (S3-compatible) |
| Authentication | JWT access + refresh tokens, bcrypt |
| Process Manager | PM2 |
| Reverse Proxy | Nginx |
| SSL | Let's Encrypt / Certbot |
| Cron | Node Cron |
| CI/CD | GitHub Actions |
| Security | Helmet, CORS, Rate Limiting, Multer validation |

---

## Architecture

```text
                         Internet
                            |
             +--------------+--------------+
             |                             |
             v                             v
 sharevault.prahladsingh.in       api.sharevault.prahladsingh.in
             |                             |
             +-------------+---------------+
                           |
                         Nginx
                           |
              +------------+------------+
              |                         |
              v                         v
        React Frontend           Node.js / Express
        frontend/build               :5000
                                        |
                         +--------------+--------------+
                         |                             |
                         v                             v
                    MongoDB Atlas                    MinIO
                    Application Data              Object Storage
                                                      |
                                                      v
                                               sharevault-files
```

---

## Features

- Resumable uploads in parts, pasted screenshots, ClamAV scanning, image thumbnails
- Links with a password, expiry, download limit, custom name, QR code, WhatsApp and email
- One link for several files (with zip download), and request links to receive files
- Previews for images, video, audio, PDF and text
- Optional end-to-end encryption (AES-256-GCM in the browser; the key stays in the link)
- Folders, tags, sorting, bulk actions
- Per-link stats, download notifications
- Google sign-in, two-factor authentication, email verification, device sessions
- Admin: per-user limits, abuse reports
- Optional paid plan through Razorpay

Email, Google sign-in, Redis and Razorpay are optional. Each stays off until its
settings are added to `backend/.env` (see `backend/.env.example`).

Razorpay webhook URL: `https://<api-host>/api/billing/webhook`
(events: `payment.captured`, `order.paid`)
