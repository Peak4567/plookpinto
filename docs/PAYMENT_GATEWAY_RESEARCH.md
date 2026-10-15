# PlookPinto — Bank/Payment-Gateway Research (collection + escrow payout)

Researched 2026-10-15 from public sources only. No portal login was available, so **most official KBank pages (apiportal.kasikornbank.com) are JavaScript apps that could not be read**; KBank facts below come from KBank's own Katalyst blog, third-party SDK source code, and search-result summaries of the portal.

Evidence tags: **[F]** = page fetched and read; **[SDK]** = read from third-party open-source SDK source (not official); **[S]** = only seen in a search-result summary (treat as lower confidence); **UNCONFIRMED** = could not verify, do not code against it without bank docs.

> Verify every path/field against the bank's portal (after login) before writing production code. Nothing here replaces the bank's current spec.

---

## 0. Executive summary

| Topic | Finding |
|---|---|
| Customers paying from any bank | Thai QR (EMVCo, BOT standard) is interoperable; the customer's bank does not matter. Only the **school's receiving-account bank** decides which adapter is used. |
| KBank collection | Two distinct products: **Open API "QR Payment"** (OAuth2 + mTLS, `POST /v1/qrpayment/request`) and **K-Payment Gateway (KPGW)** (merchant acquiring, `x-api-key`, `/qr/v2/...`). |
| KBank webhook authenticity | **No signature scheme found in any public source.** Plan on: mTLS/IP allowlist/secret URL token + mandatory server-side inquiry before marking paid. |
| KBank payout | "Corporate Fund Transfer" API exists on the portal (KBank + other banks) but **endpoints/fields are UNCONFIRMED** (login-gated). |
| Refunds of QR payments | Treat as **not reversible by API** for PromptPay/Thai QR in most gateways; KBank KPGW has a Void QR API only before settlement. Design refunds as an outbound transfer. |
| Best public backup docs | SCB (collection, fully public), Krungsri (collection + corporate transfer, endpoints login-gated), Bangkok Bank (collection + inquiry public). Krungthai has public payout APIs only. |
| Aggregator fallback | Opn Payments (Omise) is the only aggregator confirmed here with PromptPay webhook **and** a third-party Transfers/Recipients payout API. |

---

## 1. KBank (Kasikornbank) — primary

### 1.1 Open API — authentication & environments

| Item | Value | Evidence |
|---|---|---|
| Auth type | OAuth 2.0 **client credentials**; consumer ID + consumer secret from the portal | [S] https://apiportal.kasikornbank.com/product/public/All/Inward%20Remittance/Documentation (search summary); [F] https://creativedev.co.th/blog/api-4/api-kbank-ep-2-oauth-2-0-6 |
| Token request | `POST` token endpoint, header `Authorization: Basic base64(consumerId:consumerSecret)`, `Content-Type: application/x-www-form-urlencoded`, body `grant_type=client_credentials` (not JSON) | [F] https://creativedev.co.th/blog/api-4/api-kbank-ep-2-oauth-2-0-6 |
| Token path | `/v2/oauth/token` per portal summary; the blog (older) shows `/oauth/token` on sandbox. **Use the portal's current value.** | [S] portal search summary (same URL as above); [F] creativedev blog |
| Token response | `access_token`, `expires_in` (~1800 s / 30 min); reuse until expiry | [F] https://creativedev.co.th/blog/api-4/api-kbank-ep-2-oauth-2-0-6 |
| API call auth | `Authorization: Bearer <access_token>` | [F] same |
| Sandbox base | `https://openapi-sandbox.kasikornbank.com` | [SDK] https://raw.githubusercontent.com/farzai/kbank-kapi-php/main/src/Client.php ; [F] creativedev blog |
| Production base | `https://openapi.kasikornbank.com` | [SDK] https://raw.githubusercontent.com/farzai/kbank-kapi-php/main/src/Client.php |
| **mTLS (Two-way SSL)** | Required: X.509 client certificate + private key over HTTPS 443. Onboarding: register public cert with KBank → KBank installs it in its Truststore → **client IP allowlist**. Test endpoint `https://openapi-test.kasikornbank.com/exercise/ssl` | [F] https://katalyst.kasikornbank.com/th/blog/Pages/api-with-kbank.html |
| Sandbox header | `x-test-mode: true` | [F] same Katalyst blog |
| Other IDs | Merchant ID, Partner ID, Client Secret shown on the app dashboard after creating an app with "QR Payment" ticked | [F] https://www.codebee.co.th/labs/... (KBank Open API PHP-curl tutorial, URL in §9) |
| `env-id` header | UNCONFIRMED (not found in any source) | — |

**Edge Function implication (Deno):** mTLS requires presenting a client cert from the function. Supabase Edge Functions' ability to do this (`Deno.createHttpClient({ cert, key })`) is **UNCONFIRMED here** and must be tested early; the fallback is a tiny relay/proxy (VPS with static IP, which the KBank IP allowlist needs anyway — Supabase Edge egress IPs are not static, **UNCONFIRMED**). Plan for a static-IP relay.

### 1.2 Open API — Thai QR Payment (collection)

| Item | Value | Evidence |
|---|---|---|
| Create QR | `POST /v1/qrpayment/request`, JSON, Bearer token | [SDK] https://raw.githubusercontent.com/farzai/kbank-kapi-php/main/src/QrPayment/Requests/RequestThaiQRCode.php |
| Request fields (as coded in SDK) | `qrType` (default `3`), `txnCurrencyCode` (`THB`), `partnerTxnUid` (≤15 chars), `partnerId`, `partnerSecret`, `requestDt` (ISO-8601 `2018-04-05T12:30:00+07:00`), `merchantId`, `terminalId`, `txnAmount` (2 decimals), `metadata`, `reference1`…`reference4` (1–4 required) | [SDK] same; matches older tutorial [F] codebee (URL §9) which also lists `qrType='3'`, `txnAmount`, `reference1-4`, `metadata` |
| Response fields | `statusCode`/`errorCode`, `qrCode` (EMV payload string to render as QR), `partnerTxnUid`, `accountName` | [F] codebee tutorial |
| Legacy sandbox URL in tutorial | `https://apiportal.kasikornbank.com:12002/pos/qr_request` — **old pre-OAuth endpoint, do not use** | [F] codebee |
| QR is dynamic | "QR Payment API creates Dynamic-format QR Code data" | [S] KBank portal Thai QR page: https://apiportal.kasikornbank.com/product/public/LandingPage/QR%20Payment/Introduction/%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%83%E0%B8%8A%E0%B9%89%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%AA%E0%B8%B1%E0%B8%8D%E0%B8%A5%E0%B8%B1%E0%B8%81%E0%B8%A9%E0%B8%93%E0%B9%8C%20Thai%20QR%20Payment |
| Inquiry (status) | A "Thai QR Inquiry API" exists for payments whose notification was not received — **exact KBank path/fields UNCONFIRMED** (the only snippet naming it was ambiguous between KBank and BBL) | [S] search summary; https://apiportal.kasikornbank.com/product |
| Cancel/void for Open API QR | UNCONFIRMED. A dynamic QR can simply be left to expire/ignored; expiry parameter UNCONFIRMED. | — |
| Payment notification (webhook) | Exists: KBank POSTs JSON to a merchant-registered URL (SDK webhook handler enforces `POST` + `Content-Type: application/json`). **Payload field names UNCONFIRMED.** | [SDK] https://raw.githubusercontent.com/farzai/kbank-kapi-php/main/src/QrPayment/PaymentNotificationCallback.php ; [S] https://www.blognone.com/node/110154 (user comments) |
| Callback authenticity | **No signature/HMAC documented or implemented** in the SDK base handler (only method + content-type checks). UNCONFIRMED whether KBank sends a header/token. | [SDK] https://raw.githubusercontent.com/farzai/kbank-kapi-php/main/src/AbstractWebhookHandler.php |
| Product list | QR Payment, Bill Payment, Slip Verification, Inward Remittance, KGP Merchant Payment Platform, Corporate Fund Transfer | [F] https://github.com/farzai/kbank-kapi-php |

Note: "Slip Verification" is a KBank API, but the product decision here is **no slips**; do not use it.

### 1.3 K-Payment Gateway (KPGW) vs Open API QR

| | Open API "QR Payment" | K-Payment Gateway |
|---|---|---|
| Nature | Direct K API, partner onboarding via Katalyst/API portal | Merchant e-commerce acquiring product (card + QR + others), merchant application form, MID/TID |
| Auth | OAuth2 bearer + mTLS + IP allowlist | Static secret key in `x-api-key` header (sample `skey_test_...`), public/secret key pair per environment |
| Base URLs | `openapi(-sandbox).kasikornbank.com` | Prod `https://kpaymentgateway-services.kasikornbank.com`, sandbox `https://dev-kpaymentgateway-services.kasikornbank.com` |
| QR endpoints | `/v1/qrpayment/request` | `POST /qr/v2/order`, `POST /qr/v2/qr` (create); Inquiry Charge / Inquiry Transaction APIs exist (paths UNCONFIRMED) |
| Void | UNCONFIRMED | `POST /qr/v2/qr/{charge_id}/void`; allowed only if **not yet settled and status = Authorized** |
| Webhook | Merchant-registered URL, payload UNCONFIRMED | You give KBank a "QR Notify URL" (cards: "Card Notify URL" + "Callback URL"); KBank staff configure it, not self-service. Payload UNCONFIRMED |
| Credentials from bank | consumerId/secret, partnerId, merchantId, cert registration | Public key, Secret key, QR Merchant ID, Terminal ID, Merchant Portal user/pass (test + prod sets) |

Sources: void API [S] https://apiportal.kasikornbank.com/product/content/All/K%20PAYMENT%20GATEWAY/API%20Reference/Void%20QR%20Transaction%20API ; `/qr/v2/order` & `/qr/v2/qr` [S] search summary of https://kpaymentgateway.kasikornbank.com/ui/v2/index.html (Swagger UI is JS-rendered, unreadable) ; credentials & notify-URL flow [F] https://salesone.co/en/c/kb/How-to-set-up-a-connection-Payment-Gateway-with-Kbank ; product description https://www.kasikornbank.com/en/business/sme/topproduct/pages/k-payment-gateway.aspx (search result; not fetched).

**Refund conflict to resolve with KBank:** PortOne says KPGW PromptPay (`KBANK_PROMPTPAY`) "cannot be voided or partially refunded" [F] https://docs.portone.cloud/docs/k-bank, while the official Void QR API exists pre-settlement. Antom states KBank's bank-transfer method does not support refunds [F] https://docs.antom.com/ac/antomop/kbank. **Assume no API refund of a settled QR payment.** Ask KBank which statuses are voidable and the settlement cut-off.

**Which to choose:** KPGW is the lower-friction path (key-based auth, no mTLS) and is what most plugins use, but it is an acquiring product (settlement schedule/fees, merchant agreement, possibly settles on T+1 rather than instantly). Open API QR needs mTLS + static IP but credits the account directly through Thai QR. **Ask the KBank relationship manager which one a school/foundation account can obtain**, and whether funds are available immediately for payout.

### 1.4 Outbound transfer / payout (KBank)

| Item | Finding | Evidence |
|---|---|---|
| Product | **Corporate Fund Transfer** — "send transfer instructions to destination accounts at Kasikornbank and other banks"; REST; consumer ID/secret | [S] https://apiportal.kasikornbank.com/product/public/All/Corporate%20%20Fund%20Transfer/Documentation (page itself unreadable) |
| Endpoints, fields, status inquiry, PromptPay-ID support, name lookup | **UNCONFIRMED** (login-gated) | — |
| Requires | Corporate agreement/KBiz-type corporate channel (UNCONFIRMED specifics) | — |
| Not suitable | **Inward Remittance** API is for *foreign* remittance companies (stages IDENTITY → VALIDATE → CONFIRM → CALLBACK; PromptPay to 21+ banks; ≤ ฿49,999/txn, ≤ ฿10M/day). Its VALIDATE step is an account-check pattern but it is not for domestic payouts by a merchant | [S] https://apiportal.kasikornbank.com/product/public/All/Inward%20Remittance/Documentation ; https://www.nationthailand.com/in-focus/30367878 |
| Unofficial KBiz scrapers | Exist (private web-portal endpoints); **do not use** for money movement | [S] https://github.com/jumpogpo/KBiz-API |

**Risk:** if Corporate Fund Transfer is not granted to the school, payouts fall back to (a) KBiz bulk-transfer file upload by staff (manual, UNCONFIRMED format), or (b) an aggregator transfer API (§5).

---

## 2. SCB (Siam Commercial Bank)

| Item | Value | Evidence |
|---|---|---|
| Auth | OAuth2. 2-legged (client credentials) `POST /v1/oauth/token`; 3-legged `GET /v2/oauth/authorize`, `POST /v1/oauth/token`, `POST /v1/oauth/token/refresh`. Access token valid 30 min, refresh 60 min | [F] https://developer.scb/assets/documents/documentation/basics/authentication.html |
| Token body/headers | Body `applicationKey`, `applicationSecret`; headers `resourceOwnerId` (= API key), `requestUId` (unique per request) | [S] search summary of the auth page; headers on other calls confirmed [F] below |
| Sandbox base | Create-QR page shows `https://api-sandbox.partners.scb/partners/sandbox/v1/...`; inquiry page shows `api-sandbox.scb.co.th/partners/sandbox/...`. **Hosts inconsistent across pages — confirm in portal.** Production base: UNCONFIRMED | [F] https://developer.scb/assets/documents/api-reference-index/qr-payments/post-qrcode-create.html ; [F] .../get-billpayment-inquiry.html |
| Create QR | `POST /v1/payment/qrcode/create`; headers `content-type`, `resourceOwnerId`, `requestUId`, `authorization`, optional `accept-language`. Body: `qrType` (`PP`=QR30, `CS`=card scheme, `PPCS`), `amount`, and for QR30 `ppType`=`BILLERID`, `ppId` (15-char biller ID), `ref1` (≤20 uppercase alnum), `ref2` (conditional), `ref3` (prefix+value, ≤20). Response `status.code/description`, `data.qrRawData`, `data.qrImage` (base64), `data.poi`, `data.amount`, `data.currencyCode` (764), `data.channels` | [F] .../post-qrcode-create.html |
| Callback | HTTPS `POST` to URL registered on the app (must be valid https cert). Fields: `transactionId`, `amount`, `transactionDateandTime` (ISO-8601), `currencyCode`, `transactionType`, `paymentMethod`, `billPaymentRef1/2/3`, (`qrId` for some QR types). Merchant must reply `{"resCode":"00","resDesc":"success","transactionId":"<echo>","confirmId":"<optional>"}`. Retries: up to 3 times, 12 s apart; then details emailed. **No signature/auth documented** | [F] https://developer.scb/assets/documents/documentation/qr-payment/payment-confirmation.html |
| Inquiry | `GET /partners/v1/payment/billpayment/inquiry` with `eventCode` (`00300100` = Thai QR tag 30), `transactionDate` (yyyy-MM-dd), `billerId`, `reference1` (required for 00300100), `reference2`, `amount`. Response includes `payeeProxyId`, `payeeName`, `payerName`, `amount`, `transactionId`, `transactionDateandTime`, `sendingBankCode`, `receivingBankCode`, `channelCode`, refs. SCB recommends it as the backup when no confirmation arrived | [F] https://developer.scb/assets/documents/api-reference-index/qr-payments/get-billpayment-inquiry.html |
| Cancel/void | UNCONFIRMED | — |
| Payout API | **No public SCB payout/corporate-transfer API found** (portal shows payment/QR/slip/customer APIs). UNCONFIRMED | search only |
| Onboarding | Register at https://developer.scb , create app, sandbox simulator; production needs biller ID/merchant agreement — UNCONFIRMED details | [S] https://developer.scb.co.th |

Usable `payerName`/`sendingBankCode` in the inquiry gives a basis for fraud checks but **not** the payer's account number (needed for refunds).

---

## 3. Other banks — realistic backups

Selection rule: public developer documentation + QR collection and/or corporate payout.

| Rank | Bank | Why | Collection | Payout | Evidence |
|---|---|---|---|---|---|
| 1 | **SCB** | Only bank with fully public, readable collection spec (create, callback, inquiry). Weakness: no public payout API | Yes | UNCONFIRMED | §2 |
| 2 | **Krungsri (BAY)** | Only backup with *both* QR transaction APIs (QR Transaction Initiation, Business Support QR Transaction Confirmation, PromptPay Alert) and a corporate **Fund Transfer** API with Initiation → Confirmation → Status, six rails (Direct Credit, Smart Credit, Smart Same Day, Smart Next Day, BAHTNET, PromptPay by account no. or PromptPay ID). OAuth2 plus certificate exchange/signature verification. Endpoint URLs and fields are login-gated | Yes (UNCONFIRMED details) | Yes (details UNCONFIRMED) | [F] https://developers.krungsri.com/usecases/financial-services/fund-transfer ; [F] https://developers.krungsri.com/apis/payment/business-support-qr-transaction-confirmation ; [F] https://developers.krungsri.com/home ; contact developer.portal@krungsri.com, 02-695-1412 |
| 3 | **Bangkok Bank (BBL)** | Public "QR Payment" API ("receive QR payments from any bank's mobile banking"), payment notification + "Thai QR Payment Inquiry API". OAuth: sandbox `https://api-sandbox.bangkokbank.com/oauth/accesstoken`, prod `https://api.bangkokbank.com/oauth/accesstoken` (consumer ID/secret). Portal TLS cert was expired at fetch time (could not read the doc directly); no payout API found | Yes | UNCONFIRMED | [S] https://apiportal.bangkokbank.com/en/api/qr-payment/api-documents ; [S] https://apiportal.bangkokbank.com/en/api/qr-payment |
| Payout-only alt. | **Krungthai (KTB)** | Public APIs: Fund Transfer to Krungthai account, to **other bank account**, to **PromptPay**; Direct Debit; Paotang authentication. Free sandbox; 3-step onboarding (request → documents → invitation link). **No public QR-collection API** → only useful if the school's payout account is at KTB | No | Yes (fields UNCONFIRMED) | [F] https://developers.krungthai.com/ ; [F] https://developers.krungthai.com/faq ; contact.developers@krungthai.com, 02 111 9999 |

Recommendation: build adapters for **SCB, Krungsri, BBL**; keep KTB as a payout-only adapter if the school wants it.

---

## 4. Thai QR / PromptPay interoperability

- Thai QR Payment follows the BOT "Standardized Thai QR Code for Payment Transactions" policy built on EMVCo Merchant-Presented-Mode, so any participating bank/e-wallet app can pay it [S] https://www.bot.or.th/content/dam/bot/fipcs/documents/FPG/2562/EngPDF/25620084.pdf ; PromptPay is operated by National ITMX under BOT oversight [F] https://en.wikipedia.org/wiki/Thai_QR_Payment .
- **Tag 30 (Bill Payment)**: GUID `A000000677010112` (domestic), sub-tags `01` Biller ID, `02` Reference 1, `03` Reference 2. **Tag 29 (PromptPay credit transfer)**: GUID `A000000677010111`, sub-tags mobile / national ID / e-wallet ID / bank account. CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) [F] https://thai-qr-payment.js.org/reference/spec/ .
- BBL states its QR Payment receives payments "from any bank's mobile banking system" [S] https://apiportal.bangkokbank.com/en/api/qr-payment ; KBank's QR Payment is likewise described as receiving from all banks [S] https://flowaccount.com/faq/knowledge-base/%E0%B9%80%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD%E0%B8%A1%E0%B8%95%E0%B9%88%E0%B8%AD-qr-payment-by-kbank-%E0%B8%81%E0%B8%B1%E0%B8%9A-flowaccount/ (FlowAccount KBank QR FAQ, via search).

**Implications**
1. Collection works from **any** customer bank; "supporting other banks" only matters for **which bank holds the school's receiving account**, because the biller ID (tag 30) / merchant account is registered with that acquiring bank, and only that bank can send you a payment confirmation and inquiry.
2. A plain tag-29 PromptPay QR to the school's PromptPay ID would also be payable but yields **no API confirmation** to the merchant (bank statement only) — not acceptable for automatic verification. Use the bank's bill-payment (tag 30) dynamic QR with a per-order reference.
3. Matching key: put the order number into `ref1` (SCB: ref1 ≤20 uppercase alnum; KBank: `reference1-4`, `partnerTxnUid` ≤15 chars). Keep order refs ≤15 chars, uppercase alphanumeric to be safe on all banks.
4. Multi-bank adapters only make sense if the school (or deployments for other schools) will move/hold accounts at several banks.

---

## 5. Aggregators (fallback if direct bank onboarding is slow)

Aggregators settle to the **merchant** (the school), so they cover *collection*; per-order escrow remains your own ledger. Payout to farmers needs an extra capability.

| Provider | PromptPay QR + webhook | Third-party payout | Evidence / notes |
|---|---|---|---|
| **Opn Payments (Omise)** | Charge with `source.type=promptpay`; QR at `charge.source.scannable_code.image.download_uri`; default expiry 24 h, `expires_at` max 24 h; webhook event `charge.complete`; **PromptPay cannot be voided/refunded** | **Yes**: `POST https://api.omise.co/transfers`, recipients via `POST https://api.omise.co/recipients` (Thai banks e.g. `kbank`, `bbl`); third-party recipients must be **verified by Omise** (`PATCH /recipients/{id}/verify`); fee + VAT per transfer; statuses `sent`/`paid`/`sendable` | [F] https://docs.omise.co/promptpay ; [F] https://docs.omise.co/transfers-api ; [F] https://docs.omise.co/recipients-api . Best fallback: only one confirmed to have both. Webhook signature verification: UNCONFIRMED here |
| **GB Prime Pay** | QR Cash `POST {ENV}/v3/qrcode` (+ `/v3/qrcode/text`), `backgroundUrl` callback, `referenceNo`; Enquiry API | UNCONFIRMED | [S] https://doc.gbprimepay.com/qrcash , https://doc.gbprimepay.com/enquiry (page content unreadable via fetch) |
| **Beam** | Payment Links/Charges API, QR PromptPay, webhooks `charge.succeeded`/`charge.failed`; auto-settlement, PromptPay T+1 working day | UNCONFIRMED | [S] https://docs.beamcheckout.com/charges/charges-integration ; https://docs.beamcheckout.com/payment-links/payment-links |
| **ChillPay** | Payment result via `notifyPayment` + `inquiryPayment`; **MD5 `Checksum`** (32 char) | **Yes (exists)**: PayOut API / "ChillPayOut", with checksum | [S] https://docs.chillpay.co/document/payout/ ; https://docs.chillpay.co/document/transaction-2/ ; field list UNCONFIRMED |
| **2C2P** | PromptPay QR supported; hosted page / Direct API | Mass payout product advertised; API UNCONFIRMED | [S] https://developer.2c2p.com/docs/reference-payment-channels ; https://go.2c2p.com/thailand/ |

Pros/cons: aggregators = fast onboarding, signed webhooks (ChillPay MD5), refund still not possible for PromptPay; cons = fees, VAT, settlement delay (T+1) so escrowed funds are not in the school's bank account until settled, extra regulatory party.

---

## 6. Non-technical risk to check with the school/legal (UNCONFIRMED)

Holding buyers' money and later paying third-party sellers resembles a payment-intermediary/escrow service; whether it needs a Bank of Thailand/MOF licence, or whether bank corporate-transfer products allow paying many unrelated third parties from a school account, is **UNCONFIRMED** and should be asked of the bank and counsel before launch.

---

## 7. Recommended adapter design (Supabase Edge Functions / Deno)

### 7.1 Interfaces

```ts
// supabase/functions/_shared/payments/types.ts
export type Money = { amount: string; currency: 'THB' };      // "123.45" - never float

export interface CollectAdapter {
  readonly bank: 'kbank_openapi' | 'kbank_kpgw' | 'scb' | 'krungsri' | 'bbl' | 'opn';

  createPayment(i: {
    paymentId: string;          // our UUID, idempotency key
    orderRef: string;           // <=15 chars, [A-Z0-9], put in bank ref1 / partnerTxnUid
    amount: Money;
    expiresAt: Date;
    description?: string;
  }): Promise<{
    qrPayload: string;          // EMV string; app renders QR (also qrImageBase64? if bank gives)
    providerRef: string;        // bank txn id / charge id / qrId
    expiresAt: Date;
    raw: unknown;               // persisted for audit
  }>;

  getPaymentStatus(i: { paymentId: string; orderRef: string; providerRef?: string; createdAt: Date }):
    Promise<{ status: 'pending'|'paid'|'expired'|'failed'; paidAmount?: Money;
              bankTxnId?: string; paidAt?: Date; payerName?: string; payerBankCode?: string; raw: unknown }>;

  // Parse + authenticate the inbound callback. Never trusted alone (see 7.3).
  verifyWebhook(req: Request): Promise<
    | { ok: true; orderRef: string; providerRef?: string; claimedAmount?: Money; bankTxnId?: string; ack: Response }
    | { ok: false; reason: string; ack: Response }>;

  cancel?(i: { paymentId: string; providerRef: string }): Promise<{ cancelled: boolean; raw: unknown }>;
  // optional: KPGW void (pre-settlement); others: mark expired locally only
}

export interface PayoutAdapter {
  readonly bank: string;

  lookupAccount(i: { bankCode: string; accountNo?: string; promptPayId?: string }):
    Promise<{ valid: boolean; accountName?: string; raw: unknown }>;  // name-match before first payout; UNCONFIRMED per bank

  transfer(i: {
    payoutId: string;           // idempotency key (unique per order payout)
    amount: Money;
    to: { bankCode: string; accountNo?: string; promptPayId?: string; accountName: string };
    memo?: string;
  }): Promise<{ status: 'accepted'|'processing'|'paid'|'failed'; bankTxnId?: string; raw: unknown }>;

  getTransferStatus(i: { payoutId: string; bankTxnId?: string }):
    Promise<{ status: 'processing'|'paid'|'failed'|'unknown'; failureReason?: string; raw: unknown }>;
}

export const collectAdapters: Record<string, () => CollectAdapter>;   // resolved from system_settings.collect_provider
export const payoutAdapters: Record<string, () => PayoutAdapter>;     // resolved from system_settings.payout_provider
```

Keep collect and payout provider choices independent (e.g. KBank QR in, KBank or Opn transfers out).

### 7.2 Data model (new migration)

- `payments(id uuid, order_group_id, provider, order_ref unique, amount, status, provider_ref, bank_txn_id unique, expires_at, paid_at, raw jsonb)` — one payment can cover several seller orders created from a single cart.
- `payment_events(id, payment_id, source 'webhook'|'poll', payload jsonb, received_at)` — append-only audit.
- `payouts(id, order_id unique, seller_id, amount, status 'pending'|'processing'|'paid'|'failed', provider, bank_txn_id, attempts, last_error)` — **unique(order_id)** is the double-pay guard.
- `seller_bank_accounts(seller_id, bank_code, account_no, account_name, verified_at)` — verified via `lookupAccount`.
- Escrow stays logical: `orders.escrow_status` ('held' → 'released'/'refunded') now flips on bank-confirmed payment rather than wallet debit; `release_order_payment` enqueues a `payouts` row instead of crediting a wallet.

### 7.3 Rules

1. **Webhook = hint, inquiry = truth.** KBank and SCB document no callback signature. On webhook: authenticate what you can (mTLS client, IP allowlist, secret random token in callback URL path), then **call `getPaymentStatus` and only mark `paid` if amount == expected and ref matches**. Reply per bank contract (SCB requires `{"resCode":"00",...}`).
2. Idempotent processing keyed by `bank_txn_id`; ignore duplicates (SCB retries 3×12 s).
3. Poll `getPaymentStatus` from a scheduled function for every `pending` payment (webhook may be lost) — SCB explicitly recommends inquiry fallback.
4. Underpayment/overpayment/late payment → `needs_review`, never auto-release.
5. Refunds cannot be assumed via API for QR → implement as `payouts` row of type `refund` to a buyer-supplied PromptPay ID after `lookupAccount`.
6. Payouts: service-role only, one row per order, state machine `pending → processing → paid|failed`, retry only after `getTransferStatus` says `failed` (never blind re-send); daily reconcile against bank statement.
7. Secrets in Supabase secrets/Vault; mTLS cert+key as secrets; if Edge cannot do mTLS or static IP, run a small relay and call it from Edge Functions.

---

## 8. What the school must obtain

| Bank / provider | Obtain | Notes |
|---|---|---|
| **KBank — Open API QR** | Juristic-entity corporate account (receiving account); Open API portal developer account (https://apiportal.kasikornbank.com/open-api/register); production approval for **QR Payment** product; Consumer ID + Consumer Secret; Partner ID; Merchant ID (+ Terminal ID); **client certificate (X.509) registered with KBank truststore**; **static outbound IP(s) allowlisted**; callback URL registered; sandbox + production credential sets | Registration/cert/IP steps from Katalyst blog [F] https://katalyst.kasikornbank.com/th/blog/Pages/api-with-kbank.html ; contact katalyst@kasikornbank.com [F] https://katalyst.kasikornbank.com/th/open-api/Pages/index.html |
| **KBank — KPGW (alternative)** | Merchant application (https://www.kasikornbank.com/en/Download/Pages/TermAndCondition/TC_KPaymentGateway.pdf , not read); test + prod Public Key, Secret Key, QR Merchant ID, Terminal ID, merchant portal login; QR Notify URL submitted to KBank; settlement account | e-commerce contact ecommerce@kasikornbank.com [S] |
| **KBank — Corporate Fund Transfer** | Corporate agreement enabling API fund-transfer product; consumer ID/secret for that app; mTLS cert/IP as above; confirm: supports payout to other banks and PromptPay IDs, name lookup, status inquiry, daily/per-txn limits, fees, whether paying many third parties is permitted | Details UNCONFIRMED |
| **SCB** | developer.scb account; app with `applicationKey`/`applicationSecret`; biller ID (15 chars) + reference configuration (ref1/ref2/ref3 prefix) approved by merchant onboarding; HTTPS callback URL registered; production approval | Payout product: ask SCB |
| **Krungsri** | developers.krungsri.com account; subscription to QR Transaction Initiation/Confirmation and Fund Transfer APIs; certificate exchange (signature verification); corporate account types (current/savings); OTP/authorization arrangement if applicable | developer.portal@krungsri.com |
| **BBL** | apiportal.bangkokbank.com developer account; consumer ID/secret for QR Payment app; merchant/biller registration with the bank | Payout: ask BBL |
| **Krungthai** | developers.krungthai.com registration + documents + invitation link; sandbox project | Payout-only |
| **Opn (Omise)** | Merchant account (KYC, school juristic docs); public/secret keys; webhook endpoint; recipients created and verified for each farmer (third-party recipients are verified by Omise) | Fallback |
| **All** | Written confirmation of: settlement timing, immediate availability of funds for payout, QR expiry max, whether partial/over-payments are credited, refund/void policy, fees/VAT, rate limits, sandbox simulator for "paid" events, regulatory permission to hold buyer funds and pay sellers |

---

## 9. Source index

- KBank: https://apiportal.kasikornbank.com/product ; https://apiportal.kasikornbank.com/product/public/All/Corporate%20%20Fund%20Transfer/Documentation ; https://apiportal.kasikornbank.com/product/public/All/Inward%20Remittance/Documentation ; https://apiportal.kasikornbank.com/product/content/All/K%20PAYMENT%20GATEWAY/API%20Reference/Void%20QR%20Transaction%20API ; https://katalyst.kasikornbank.com/th/blog/Pages/api-with-kbank.html ; https://katalyst.kasikornbank.com/th/open-api/Pages/index.html ; https://www.blognone.com/node/110154 ; https://creativedev.co.th/blog/api-4/api-kbank-ep-2-oauth-2-0-6 ; https://www.codebee.co.th/labs/%E0%B8%AA%E0%B8%A3%E0%B9%89%E0%B8%B2%E0%B8%87-qr-code-%E0%B8%8A%E0%B8%B3%E0%B8%A3%E0%B8%B0%E0%B9%80%E0%B8%87%E0%B8%B4%E0%B8%99-%E0%B8%94%E0%B9%89%E0%B8%A7%E0%B8%A2-kbank-open-api-%E0%B8%94%E0%B9%89/ ; https://github.com/farzai/kbank-kapi-php ; https://salesone.co/en/c/kb/How-to-set-up-a-connection-Payment-Gateway-with-Kbank ; https://docs.portone.cloud/docs/k-bank ; https://docs.antom.com/ac/antomop/kbank
- SCB: https://developer.scb/assets/documents/documentation/basics/authentication.html ; https://developer.scb/assets/documents/api-reference-index/qr-payments/post-qrcode-create.html ; https://developer.scb/assets/documents/documentation/qr-payment/payment-confirmation.html ; https://developer.scb/assets/documents/api-reference-index/qr-payments/get-billpayment-inquiry.html
- Others: https://apiportal.bangkokbank.com/en/api/qr-payment ; https://developers.krungsri.com/home ; https://developers.krungsri.com/usecases/financial-services/fund-transfer ; https://developers.krungsri.com/apis/payment/business-support-qr-transaction-confirmation ; https://developers.krungthai.com/ ; https://developers.krungthai.com/faq
- Thai QR: https://thai-qr-payment.js.org/reference/spec/ ; https://www.bot.or.th/content/dam/bot/fipcs/documents/FPG/2562/EngPDF/25620084.pdf ; https://en.wikipedia.org/wiki/Thai_QR_Payment
- Aggregators: https://docs.omise.co/promptpay ; https://docs.omise.co/transfers-api ; https://docs.omise.co/recipients-api ; https://doc.gbprimepay.com/qrcash ; https://docs.beamcheckout.com/charges/charges-integration ; https://docs.chillpay.co/document/payout/ ; https://developer.2c2p.com/docs/reference-payment-channels
