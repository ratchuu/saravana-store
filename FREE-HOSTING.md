# Free Render Demo

Use this only to preview and share the website temporarily. Render Free does not support a persistent disk. The database, orders, uploaded images, store details, and admin changes can disappear whenever the service spins down, restarts, or redeploys.

## Settings on the Render creation page

Choose the **Free — $0/month** compute plan and do not add a disk.

Use:

| Setting | Value |
| --- | --- |
| Build command | `npm ci` |
| Start command | `npm start` |
| Health check path | `/health` |
| `NODE_ENV` | `production` |
| `DATA_DIR` | `/tmp/saravana-data` |
| `SEED_DEMO_CATALOG` | `true` |
| `ADMIN_PASSWORD` | A new unique password of at least 24 characters |
| `PUBLIC_ORIGIN` | The exact Render URL, such as `https://saravana-store.onrender.com` |

The sample catalog is recreated only when the temporary database is missing. This makes the free preview usable after a reset, but it does not preserve custom products or orders.

## Before creating the service

Commit and push the free-demo support added to the application:

```powershell
cd "C:\Users\roman\Documents\Codex\2026-11-27\i-x20\outputs\grocery"
git add server.mjs .env.example FREE-HOSTING.md
git commit -m "Support free Render demo resets"
git push
```

Then return to Render and create the free web service.

## After deployment

1. Open the exact Render URL.
2. Open `/health` and confirm it displays `OK`.
3. Open `/admin` with the production admin password.
4. Treat all data as temporary.

For a real store, use the paid persistent-disk setup in `DEPLOYMENT.md`, or migrate the application to an external managed database and object-storage service.
