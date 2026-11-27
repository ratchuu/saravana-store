# Hosting Saravana Store on Render

This is a server-side Node.js application, so deploy it as a **Web Service**, not as a static site. It uses SQLite for products, orders, settings, uploaded product images, and WhatsApp job state.

## Important cost and storage note

The production store requires one paid Render web-service instance with one persistent disk. Render's normal filesystem is temporary, and persistent disks are available only on paid services. Without the disk, products, orders, settings, and uploaded images can disappear after a restart or redeploy.

The app is designed for **one running instance** because one SQLite database is stored on one disk. Do not scale it to multiple instances. For higher traffic later, migrate the database and uploads to managed services.

## 1. Test the final application locally

Open PowerShell:

```powershell
cd "C:\Users\roman\Documents\Codex\2026-11-27\i-x20\outputs\grocery"
npm.cmd ci
npm.cmd run demo
```

Open `http://localhost:3000`, then test:

- Add and remove products from the cart.
- Place a test order.
- Download the PDF bill.
- Open `/orders` and test Buy again.
- Open `/admin`, sign in with `local-demo-only`, and verify products and orders.

Stop the local app with `Ctrl+C` before continuing.

## 2. Create a GitHub repository

Create a new **private** repository on GitHub, for example `saravana-grocery-store`. Do not initialize it with a README, `.gitignore`, or license because those files already exist locally.

Run these commands in PowerShell from the grocery folder:

```powershell
git init
git add .
git commit -m "Prepare Saravana Store for deployment"
git branch -M main
git remote add origin https://github.com/YOUR-GITHUB-NAME/saravana-grocery-store.git
git push -u origin main
```

Replace `YOUR-GITHUB-NAME` with your GitHub username. If Git asks you to sign in, complete GitHub's authentication flow. Confirm on GitHub that `.env`, `data/`, `node_modules/`, and SQLite files were **not** uploaded.

## 3. Create the Render web service

### Recommended: use the Render dashboard manually

1. Create or sign in to your Render account.
2. Select **New → Web Service**.
3. Connect GitHub and select the `saravana-grocery-store` repository.
4. Configure the service:

   | Setting | Value |
   | --- | --- |
   | Name | Choose a unique name, such as `saravana-grocery-store-yourname` |
   | Region | Singapore |
   | Branch | `main` |
   | Runtime | Node |
   | Build command | `npm ci` |
   | Start command | `npm start` |
   | Compute plan | A paid plan such as `0.5c-512mb` that supports persistent disks |
   | Health check path | `/health` |

5. Keep the number of instances at **1**.
6. Under **Advanced**, attach a persistent disk:

   | Disk setting | Value |
   | --- | --- |
   | Name | `saravana-store-data` |
   | Mount path | `/var/data` |
   | Size | Start with the smallest size offered that meets your needs |

7. Add these environment variables:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `DATA_DIR` | `/var/data` |
   | `ADMIN_PASSWORD` | A unique password containing at least 24 characters |
   | `PUBLIC_ORIGIN` | The exact HTTPS address Render assigns, without a trailing slash |

   Example only:

   ```text
   PUBLIC_ORIGIN=https://saravana-grocery-store-yourname.onrender.com
   ```

   Optionally add `DELIVERY_ZIPS` with comma-separated postal codes, such as `641001,641002`. If it is not set, checkout accepts every postal code.

8. Select **Deploy Web Service**.

The repository also contains `render.yaml` if you prefer **New → Blueprint**. Before using it, change the service name if necessary. Render will ask for `ADMIN_PASSWORD` and `PUBLIC_ORIGIN`. The manual dashboard route is easier for a first deployment because you can see the final service URL while configuring it.

## 4. Verify the live store

When deployment finishes, open the HTTPS `onrender.com` address and check:

1. `/health` displays `OK`.
2. The storefront loads over HTTPS.
3. `/admin` accepts the production `ADMIN_PASSWORD`—not `local-demo-only`.
4. Add a test product with an uploaded image.
5. Place and cancel a test order.
6. Restart or redeploy the service and confirm that the product and order still exist. This confirms the disk is mounted correctly.
7. Confirm the service has only one running instance.

If forms show **“Open the store at its configured address and try again”**, `PUBLIC_ORIGIN` does not exactly match the address in the browser. Check `https://`, spelling, subdomain, and the absence of a trailing slash, then redeploy.

## 5. Update the live website later

After editing locally:

```powershell
git add .
git commit -m "Describe the update"
git push
```

Render normally rebuilds and deploys the linked branch automatically. A service with an attached persistent disk has a short interruption during deployment, so make changes during a quieter period.

## 6. Add a custom domain

1. Buy or use a domain you control, such as `saravanastore.in`.
2. In Render, open the service and add the domain under **Settings → Custom Domains**.
3. Add the DNS records Render displays at your domain registrar.
4. Wait for verification and HTTPS certificate activation.
5. Change `PUBLIC_ORIGIN` to the exact custom HTTPS address, for example:

   ```text
   https://saravanastore.in
   ```

6. Redeploy and use that custom domain for administration and checkout. After this change, forms opened on the old `onrender.com` address will intentionally be rejected by the app's origin protection.

## 7. Production checklist

Before sharing the store publicly:

- Replace all demo products and prices.
- Enter the real store address and contact information in Admin → Store details.
- Use a strong, private admin password.
- Set the supported delivery postal codes.
- Publish delivery, privacy, cancellation, and refund policies.
- Test a SQLite-safe backup and restore procedure.
- Keep the service at one instance.
- Do not commit `.env`, API tokens, database files, customer information, or backups to GitHub.
- Configure WhatsApp only with server-side Meta credentials and an approved Utility template.

## Useful files

- `render.yaml` — optional Render Blueprint configuration.
- `.env.example` — environment-variable names without real secrets.
- `README.md` — local operation and feature documentation.
