# Saravana Store

A single-store grocery application with server-rendered pages and SQLite. It needs Node.js 24. Install the locked dependencies once with `npm.cmd ci` (or `npm ci` on Linux/macOS).

## Hosting guide

For a complete GitHub and Render deployment walkthrough, including persistent SQLite storage, production environment variables, verification, updates, and custom domains, see `DEPLOYMENT.md`. The repository also includes `render.yaml` for an optional Render Blueprint and `.env.example` as a safe environment-variable reference.

## Run locally (Windows PowerShell)

From the folder containing `package.json`:

```powershell
npm.cmd ci
npm.cmd run demo
```

Open `http://localhost:3000` (use that exact origin). At `/admin`, sign in with `local-demo-only`. Demo mode binds to localhost only, does not require `ADMIN_PASSWORD`, and is not for deployment. Browse the demo catalog, add an item, and place a test cash-on-delivery order. Local data is stored in `data/` and persists across restarts.

If the app is already running, stop it with `Ctrl+C` first. If you prefer to set your own local password instead of using demo mode, run these commands in the **same** PowerShell window:

```powershell
$env:ADMIN_PASSWORD = 'choose-your-own-password'
npm.cmd start
```

## Store name and contact details

The storefront is named **Saravana Store**. Sign in at `/admin`, open **Store details**, and save the store's address, phone number, WhatsApp number, and email address. Saved details appear in the customer-facing footer as clickable phone, WhatsApp, and email links. They are stored in the same SQLite database as the catalog and orders.

## Customer experience and accessibility

The storefront uses a responsive mobile-first layout with a sticky cart, searchable product grid, category navigation, stock badges, clear focus indicators, large tap targets, a skip-to-content link, reduced-motion support, and semantic labels for assistive technology. With JavaScript enabled, **Add to cart** updates the cart count and announces success without leaving the product list. All shopping and checkout actions still work through normal forms when JavaScript is unavailable.

## Shop and manage your cart

The **Cart** button and item count stay visible in the site header while you scroll. In the cart, use **−** and **+** to adjust quantities, or enter a quantity and select **Update**. Use **Remove** for one product or **Clear cart → Remove all items** to empty the cart. Clearing a cart does not cancel previously placed orders or change store stock.

## Add and manage products

1. Open `/admin` and sign in with the demo password or your configured password.
2. In **Add a product**, enter a name, a price per unit in Indian rupees (for example `149.50` for ₹149.50), and a whole-number stock quantity. Category, selling unit, and icon are optional.
3. Under **Product image**, choose one option: upload a JPG, PNG, or WebP file (up to 5 MB) or paste a direct HTTPS image URL. Use a link you have permission to display, not the product page address. Linked images load from the third-party website and may stop working if it blocks embedding or removes the file. Uploading a copy you have permission to use avoids that dependency.
4. Click **Add product**. The item appears in the storefront and in **Inventory**. Set stock to `0` to show it as sold out.
5. In **Inventory**, open an item's **Edit** row and click **Save changes** after editing. Leave the image fields blank to keep its photo, use either field to replace it, or check **Remove current image**. In **Orders**, you can mark orders through fulfillment or cancel to restore stock.

Uploaded photos are stored in the same SQLite database as products and orders. If you're upgrading an existing store, review its catalog prices: their numeric values are retained and will now be displayed in INR, without exchange-rate conversion. New orders use INR, and orders placed before the switch keep their original USD amounts.

## Order tracking, filtering and repeat purchases

- Customers can open **My orders** or **Orders** to view orders placed in the current browser session, filter by status, sort by date or total, download bills, and select **Buy again**. Buy again adds currently available products to the cart at current prices; it does not submit another order automatically.
- In **Admin → Orders**, use the status and sort controls to focus on Received, Preparing, Out for delivery, Delivered, or Cancelled orders.
- Cancelling an order restores its stock. A cancelled order can be made active again with **Reactivate order**; the app reserves stock again and refuses reactivation if any item is unavailable. An order can be cancelled and reactivated more than once without double-counting stock.
- Customer order history is session-based rather than account-based. It normally lasts up to one hour and is cleared if the server restarts. Persistent customer accounts would be a separate future feature.

The storefront takes visual direction from established grocery-commerce patterns: a compact utility bar, prominent search, category browsing, clear product availability, order tracking and easy repeat shopping. Saravana Store's branding and content remain original.

## Order bills and optional WhatsApp delivery

- After checkout, the customer can select **Download bill (PDF)** on the confirmation page. The download works in the browser session that placed the order (up to an hour, unless the server restarts). Store staff can download any order's bill under **Admin → Orders**. PDFs are recreated from saved order items and prices; current catalog edits won't change an old bill.
- This is an itemized cash-on-delivery order bill, not proof of payment or a GST tax invoice. It includes the order reference, date, quantities, unit prices and total. It omits the buyer's phone number and delivery address. New bills use INR; older orders retain their original currency.
- WhatsApp delivery is off until configured. This uses the WhatsApp Business Platform Cloud API, not a personal WhatsApp account, browser automation or a contact-list lookup.

### Enable WhatsApp bills

1. In your Meta developer app, configure WhatsApp Business and a sending phone number. Obtain its **Phone Number ID** (not the phone number itself) and a server-side access token with `whatsapp_business_messaging` permission. For testing, use Meta's test sender and add an owned, allowed test recipient before using a live sender.
2. In WhatsApp Manager, create a **Utility** message template with a **Document** header and static body text (no placeholders, variable buttons or attachments other than its document header). For example, use the body: “Your Saravana Store order bill is attached. It shows the items you ordered and the cash-on-delivery total.” Upload a sample PDF without personal data for approval. Wait for approval and note the exact template name and language code.
3. Set these environment variables on your server and restart. Store the token and secrets only in your host's environment settings. Do not put them in source control.

   | Variable | Value |
   | --- | --- |
   | `WHATSAPP_PHONE_NUMBER_ID` | Sending number's ID from Meta |
   | `WHATSAPP_ACCESS_TOKEN` | Server-side access token |
   | `WHATSAPP_GRAPH_VERSION` | Supported Graph API version shown in your Meta setup, in `vNN.N` format |
   | `WHATSAPP_TEMPLATE_NAME` | Approved template's exact name |
   | `WHATSAPP_TEMPLATE_LANGUAGE` | Approved language code, for example `en` or `en_US` (defaults to `en`) |
   | `WHATSAPP_APP_SECRET` | Meta app secret for verifying webhook deliveries |
   | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | A unique random token you choose and also enter in Meta's webhook setup |

4. In Meta, set the webhook callback to your public HTTPS storefront origin plus `/webhooks/whatsapp`, give Meta the same verify token, and subscribe the WhatsApp Business Account to `messages` events for that app. Sending can work without these last two environment values, but the app cannot show delivery results without the signed webhook.
5. Place a test order using your own WhatsApp number and select the optional **Send my PDF bill…** checkbox. The app uploads the PDF directly to Meta and submits the approved template; it never publishes a public customer bill link. Check the document in WhatsApp and the status under **Admin → Orders** before advertising the feature.

A mobile number is not proof of a WhatsApp account. The app attempts delivery only for opted-in orders and uses provider-reported states; “Accepted by WhatsApp” does not mean delivered. An undeliverable or uncertain send does not cancel the order or prevent the PDF download. Jobs are queued in SQLite and are not blindly retried after an ambiguous response, to avoid duplicate bills.

Provider docs: https://developers.facebook.com/docs/whatsapp/cloud-api and https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks

## Host on Render

1. Push this folder's contents to the root of a GitHub repository. Keep `.gitignore`; do not commit passwords, SQLite files, or backups.
2. In Render, create a Web Service from the repository. Choose the Node runtime and a plan that supports a persistent disk. Use `npm ci` as the build command and `npm start` as the start command. Use Node 24 (the package declares it).
3. Attach a persistent disk at `/var/data`. Run one instance only. Set the health check path to `/health`.
4. In the service's environment settings, set `NODE_ENV=production`, `DATA_DIR=/var/data`, `ADMIN_PASSWORD` to a unique randomly generated password of at least 24 characters, and `PUBLIC_ORIGIN` to the exact HTTPS storefront origin without a trailing slash (for example `https://your-store.onrender.com`). Set `DELIVERY_ZIPS` to a comma-separated allowlist of postal codes; leaving it unset accepts any postal code. Let Render supply `PORT`.
5. Deploy and open `/admin`. Production starts with an empty catalog. Add real products and prices, then place and cancel a test order to verify checkout, stock, and fulfillment. Redeploy and confirm the same records remain. If you add a custom domain, update `PUBLIC_ORIGIN` before accepting orders there.

Provider docs: https://render.com/docs/web-services and https://render.com/docs/disks

## Before accepting real orders

- The checkout assumes INR, free delivery, and cash on delivery. Confirm these settings, the delivery boundary, and applicable taxes and store policies before launch. The app does not calculate tax or take card details.
- Publish your store contact, delivery, refund, and privacy policies. This app stores customer contact and delivery details; restrict access, establish a retention policy, and test a secure database backup and restore. Use a SQLite-consistent backup rather than blindly copying an active database.
- Confirm who checks incoming orders; there are no email/SMS notifications; optional WhatsApp bills are described above. Carts and admin sessions expire after an hour and are cleared by a service restart; placed orders persist on the disk.
- This version is for a low-volume pilot. Add stronger admin authentication, abuse protection, monitoring, and pagination before scaling. Online payments, customer accounts, and public order tracking are not included.
