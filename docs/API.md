# jesan-api: API রেফারেন্স (frontend-এর জন্য)

`jesan-web` (Next.js) যে API ডাকবে তার পুরো চুক্তি। এখানের প্রতিটা নমুনা চালানো API-র আসল উত্তর থেকে নেওয়া; শুধু id, নাম ও ইমেইল উদাহরণ-মান, আর পাসওয়ার্ডের জায়গায় `<password>`। কোনো আসল secret, token বা পাসওয়ার্ড এখানে নেই।

API বদলালে এই ফাইলও একই PR-এ হালনাগাদ হবে।

## সূচি

1. [সাধারণ নিয়ম](#১-সাধারণ-নিয়ম)
2. [Cookie ও token](#২-cookie-ও-token)
3. [Refresh কখন ও কীভাবে](#৩-refresh-কখন-ও-কীভাবে)
4. [CORS ও credentials](#৪-cors-ও-credentials)
5. [Endpoint তালিকা](#৫-endpoint-তালিকা)
6. [Health](#৬-health)
7. [Auth](#৭-auth)
8. [Settings API](#৮-settings-api)
9. [মাস্টার ডেটা (dealership)](#৯-মাস্টার-ডেটা-dealership)
10. [কেনা ও স্টক](#১০-কেনা-ও-স্টক)
11. [অর্ডার, ডেলিভারি ও আদায়](#১১-অর্ডার-ডেলিভারি-ও-আদায়)
12. [সংশোধনের অনুরোধ ও অনুমোদন](#১২-সংশোধনের-অনুরোধ-ও-অনুমোদন)
13. [খরচ, ক্যাশ বই ও মূল রিপোর্ট](#১৩-খরচ-ক্যাশ-বই-ও-মূল-রিপোর্ট)
14. [হিসাব (Accounts)](#১৪-হিসাব-accounts)
    14-ক. [ড্যাশবোর্ড: নগদ অবস্থান ও মাসিক সারসংক্ষেপ](#১৪-ক-ড্যাশবোর্ড-নগদ-অবস্থান-ও-মাসিক-সারসংক্ষেপ)
    14-খ. [শুরুর হিসাব (Opening balances)](#১৪-খ-শুরুর-হিসাব-opening-balances)
    14-ঘ. [Development: ডাটাবেস রিসেট](#১৪-ঘ-development-ডাটাবেস-রিসেট)
    14-ঙ. [ব্যাংক ও মোবাইল অ্যাকাউন্ট](#১৪-ঙ-ব্যাংক-ও-মোবাইল-অ্যাকাউন্ট-নতুন-২০২৬-১২-২২)
    14-ছ. [কর্মচারী ও বেতন (payroll)](#১৪-ছ-কর্মচারী-ও-বেতন-payroll-নতুন-২০২৬-১২-৩১)
15. [ত্রুটির রূপ ও কোড](#১৫-ত্রুটির-রূপ-ও-কোড)
16. [রোল ও অনুমতি](#১৬-রোল-ও-অনুমতি)

---

## ১. সাধারণ নিয়ম

| বিষয়             | মান                                                                                                                                                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base URL (লোকাল) | `http://localhost:4000/api/v1`                                                                                                                                                                                                     |
| Request/Response | JSON (`Content-Type: application/json`), UTF-8                                                                                                                                                                                     |
| সময়              | ISO 8601, UTC (`"2026-11-17T07:35:26.027Z"`)                                                                                                                                                                                       |
| id               | UUID (v7, সময়ক্রমে সাজানো), স্ট্রিং                                                                                                                                                                                                   |
| প্রমাণীকরণ        | সব route ডিফল্টে লগইন লাগে; শুধু health ও `login`/`refresh`/`logout` খোলা                                                                                                                                                             |
| ব্যবসার route     | `/b/:businessSlug/...`, যেমন `/b/akij-cement/users`                                                                                                                                                                                |
| তালিকা           | প্রতি পাতায় ১০টা, `?page=1` থেকে শুরু; উত্তর `{ items, page, pageSize, total }`                                                                                                                                                        |
| টাকা             | **স্ট্রিং**, ঠিক দুই দশমিক (`"570.00"`); পাঠানোর সময়ও স্ট্রিং, সংখ্যা নয়। পাঠানো টাকা **পূর্ণ টাকা** (`"570"`, বা `"570.00"`); পয়সা (`"570.50"`) 400 `VALIDATION_FAILED` (মালিক, ২০২৬-১২-০৮)। আগের রেকর্ডে পয়সা থাকলে তা যেমন আছে তেমনই আসে |

- **Rate limit (সব route):** এক IP থেকে প্রতি মিনিটে `API_RATE_LIMIT` (ডিফল্ট ৩০০)-এর বেশি অনুরোধে 429 `RATE_LIMITED` (`Retry-After` header), সব endpoint-এ। লগইন, পাসওয়ার্ড বদল ইত্যাদির নিজস্ব কড়া সীমা এর উপরেই আলাদাভাবে চলে (অংশ ৭, ১৩, ১৪-ঘ)।
- request body-তে অঘোষিত কোনো ফিল্ড পাঠালে 400 (`property x should not exist`)।
- টাকা কখনো JavaScript-এর `number` হিসেবে হিসাব করবেন না (দশমিকের ভুল হয়); দেখানোর জন্য স্ট্রিংটাই ফরম্যাট করুন।
- অন্য ব্যবসার কোনো রেকর্ডের id দিলে উত্তর 404 (রেকর্ডটা "নেই"), কখনো অন্য ব্যবসার ডেটা নয়।
- response-এ এমন কোনো ফিল্ড থাকে না যা এখানে লেখা নেই। কোনো ফিল্ড দেখার অনুমতি না থাকলে সেটা response-এ **একেবারেই থাকে না** (`null` নয়)। তাই frontend-এ `if ('margin' in row)` বা `row.margin !== undefined` দিয়ে দেখুন।

---

## ২. Cookie ও token

লগইনের পর API দুটো cookie বসায়। token কখনো response body-তে আসে না।

| Cookie     | কাজ                           | মেয়াদ                      | Path           | ধরন                                                |
| ---------- | ----------------------------- | -------------------------- | -------------- | -------------------------------------------------- |
| `jesan_at` | access token (JWT)            | ১৫ মিনিট (`Max-Age=900`)   | `/`            | `HttpOnly; SameSite=Lax` (+ production-এ `Secure`) |
| `jesan_rt` | refresh token (এলোমেলো স্ট্রিং) | ৩০ দিন (`Max-Age=2592000`); "এই ডিভাইসে মনে রাখো" বন্ধ থাকলে `Max-Age` নেই (browser বন্ধ হলে শেষ) | `/api/v1/auth` | `HttpOnly; SameSite=Lax` (+ production-এ `Secure`) |

আসল `Set-Cookie` header (মান সরানো):

```
Set-Cookie: jesan_at=<redacted>; Max-Age=900; Path=/; Expires=Tue, 17 Nov 2026 07:50:25 GMT; HttpOnly; SameSite=Lax
Set-Cookie: jesan_rt=<redacted>; Max-Age=2592000; Path=/api/v1/auth; Expires=Thu, 17 Dec 2026 07:35:25 GMT; HttpOnly; SameSite=Lax
```

- `HttpOnly`: পাতার JavaScript এগুলো পড়তে পারে না (`document.cookie`-তে দেখা যায় না)। frontend token নিয়ে কিছু করে না; ব্রাউজার নিজে পাঠায়।
- refresh cookie শুধু `/api/v1/auth/...` পথে যায়, অন্য API ডাকে যায় না।
- **সেশনের মেয়াদ (২০২৭-০১-০২):** প্রতিটা সেশনের দুটো সীমা। (১) **নিষ্ক্রিয়তার সীমা**: প্রতিবার refresh-এ নতুন করে শুরু। (২) **পূর্ণ সীমা**: লগইনের সময় থেকে গোনা, refresh এটা বাড়ায় না। "মনে রাখো" (ডিফল্ট): নিষ্ক্রিয়তা ৩০ দিন, পূর্ণ ৯০ দিন। "মনে রাখো" বন্ধ: cookie শুধু browser খোলা থাকা পর্যন্ত, সার্ভারেও নিষ্ক্রিয়তা ১২ ঘণ্টা, পূর্ণ ২৪ ঘণ্টা। refresh cookie-র `Max-Age` প্রতিবার পূর্ণ সীমার বেশি হয় না।
- লগইন অবস্থা জানতে `GET /auth/me` ডাকুন (200 মানে লগইন আছে, 401 মানে নেই)।
- `Authorization: Bearer <access token>` header-ও গ্রহণযোগ্য (পরীক্ষা বা ভবিষ্যতের মোবাইল অ্যাপের জন্য)। ব্রাউজারের frontend cookie-ই ব্যবহার করবে।

---

## ৩. Refresh কখন ও কীভাবে

- **কখন:** কোনো অনুরোধে **401** এলে (access token-এর ১৫ মিনিট শেষ), একবার `POST /auth/refresh` ডাকুন। সফল (200) হলে নতুন cookie বসে যায়; তখন মূল অনুরোধটা আবার পাঠান।
- **refresh নিজে 401 দিলে:** সেশন শেষ (৩০ দিন পার, logout, পাসওয়ার্ড বদল বা রিসেট, ইউজার নিষ্ক্রিয়, বা চুরি সন্দেহে বাতিল)। API cookie মুছে দেয়; ইউজারকে লগইন পাতায় পাঠান।
- **একসাথে একটাই refresh:** অনেকগুলো অনুরোধ একসাথে 401 পেলে প্রত্যেকে আলাদা refresh ডাকবে না। একটা refresh চলুক, বাকিরা তার ফলের জন্য অপেক্ষা করুক (নিচের নমুনা)। প্রতিটা refresh পুরনো refresh token বাতিল করে; বাতিল token ১০ সেকেন্ড পরে আবার এলে API ধরে নেয় চুরি হয়েছে এবং পুরো সেশন বাতিল করে।
- **দুই ট্যাব একসাথে:** একটা ট্যাব refresh করার ১০ সেকেন্ডের মধ্যে অন্যটাও পুরনো cookie নিয়ে refresh করলে সেটা 401 পায়, কিন্তু সেশন বাতিল হয় না। ব্রাউজারে ততক্ষণে নতুন cookie এসে গেছে, তাই মূল অনুরোধটা একবার আবার পাঠালেই চলে।
- **refresh-কে retry করবেন না** (refresh-এর 401-এ আবার refresh নয়), আর `login`/`refresh`/`logout`-এর 401-এ refresh ডাকবেন না।
- ঐচ্ছিক: সক্রিয় ইউজারের জন্য ১৪ মিনিট পর পর আগেভাগে refresh করা যায়, তাতে 401 কম দেখা যায়।

```ts
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

let refreshing: Promise<boolean> | null = null;

/** Only one refresh at a time; everyone else waits for its result. */
function refreshOnce(): Promise<boolean> {
  refreshing ??= fetch(`${API}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () =>
    fetch(`${API}${path}`, {
      ...init,
      credentials: 'include', // always: sends and receives the cookies
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  let response = await send();
  if (response.status === 401 && !AUTH_PATHS.includes(path)) {
    if (await refreshOnce()) {
      response = await send(); // retry once with the new cookie
    } else {
      window.location.assign('/login'); // the session is over
    }
  }
  return response;
}
```

Next.js-এর Server Component বা Route Handler থেকে ডাকলে ব্রাউজারের cookie নিজে যায় না; আসা অনুরোধের `Cookie` header API-তে পাঠাতে হবে, আর API-র `Set-Cookie` ব্রাউজারে ফেরত দিতে হবে।

---

## ৪. CORS ও credentials

- API শুধু `CORS_ORIGIN`-এ লেখা origin-কে (হুবহু, স্কিম ও পোর্টসহ) cookie-সহ উত্তর দেয়। লোকালে ডিফল্ট `http://localhost:3000`। উত্তরে থাকে `Access-Control-Allow-Origin: http://localhost:3000` ও `Access-Control-Allow-Credentials: true`।
- প্রতিটা `fetch`-এ `credentials: 'include'` লাগবে, না হলে ব্রাউজার cookie পাঠাবে না, নেবেও না।
- **CSRF সুরক্ষা:** cookie দিয়ে লগইন করা অবস্থায় `POST`/`PUT`/`PATCH`/`DELETE` অনুরোধের `Origin` header তালিকার বাইরে হলে **403 `Origin not allowed`**। ব্রাউজার `Origin` নিজে বসায়, frontend-কে কিছু করতে হয় না। `GET`-এ এই চেক নেই।
- **লোকালে:** `localhost:3000` আর `localhost:4000` একই "সাইট" (পোর্ট ধরা হয় না), তাই cookie কোনো বাড়তি সেটিং ছাড়াই যায়।
- **ডিপ্লয়ের শর্ত:** web ও API একই সাইটে থাকতে হবে: কাস্টম ডোমেইনের সাবডোমেইন (`app.` ও `api.`) অথবা Next.js proxy (`rewrites`)। `xxx.vercel.app` আর `xxx.up.railway.app` আলাদা সাইট; সেখানে cookie যাবে না এবং `me` 401 দেবে। বিস্তারিত README-র "ডিপ্লয়ের শর্ত" অংশে।

---

## ৫. Endpoint তালিকা

সব পথ base URL (`/api/v1`)-এর পরে।

| Method | পথ                                                                                                                                    | লগইন                | অনুমতি                                                                                                                   | সফল status                                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| GET    | `/health`                                                                                                                             | না                  | -                                                                                                                       | 200                                               |
| GET    | `/health/ready`                                                                                                                       | না                  | -                                                                                                                       | 200 (ডাটাবেস না পেলে 503)                         |
| POST   | `/auth/login`                                                                                                                         | না                  | -                                                                                                                       | 200                                               |
| POST   | `/auth/refresh`                                                                                                                       | না (refresh cookie) | -                                                                                                                       | 200                                               |
| POST   | `/auth/logout`                                                                                                                        | না                  | -                                                                                                                       | 204                                               |
| GET    | `/auth/sessions`                                                                                                                      | হ্যাঁ                 | -                                                                                                                       | 200                                               |
| POST   | `/auth/sessions/revoke-others`                                                                                                        | হ্যাঁ                 | -                                                                                                                       | 200                                               |
| DELETE | `/auth/sessions/:sessionId`                                                                                                           | হ্যাঁ                 | -                                                                                                                       | 204                                               |
| GET    | `/auth/me`                                                                                                                            | হ্যাঁ                 | -                                                                                                                       | 200                                               |
| POST   | `/auth/change-password`                                                                                                               | হ্যাঁ                 | -                                                                                                                       | 204                                               |
| PATCH  | `/auth/me`                                                                                                                            | হ্যাঁ                 | -                                                                                                                       | 200                                               |
| POST   | `/auth/me/avatar`                                                                                                                     | হ্যাঁ                 | -                                                                                                                       | 200                                               |
| DELETE | `/auth/me/avatar`                                                                                                                     | হ্যাঁ                 | -                                                                                                                       | 200                                               |
| POST   | `/admin/reset-database`                                                                                                               | হ্যাঁ                 | শুধু platform owner + `ALLOW_DB_RESET=true` (শুধু development)                                                              | 200                                               |
| GET    | `/admin/backup`                                                                                                                       | হ্যাঁ                 | শুধু platform owner                                                                                                       | 200                                               |
| POST   | `/admin/backup`                                                                                                                       | হ্যাঁ                 | শুধু platform owner + নিজের পাসওয়ার্ড                                                                                      | 200 (ZIP)                                         |
| GET    | `/b/:businessSlug/roles/permissions`                                                                                                  | হ্যাঁ                 | `roles.manage` (owner-only)                                                                                             | 200                                               |
| PUT    | `/b/:businessSlug/roles/:roleKey/permissions`                                                                                         | হ্যাঁ                 | `roles.manage` (owner-only)                                                                                             | 200                                               |
| GET    | `/b/:businessSlug/users?page=1`                                                                                                       | হ্যাঁ                 | `users.view`                                                                                                            | 200                                               |
| POST   | `/b/:businessSlug/users`                                                                                                              | হ্যাঁ                 | `users.manage` (owner-only)                                                                                             | 201                                               |
| POST   | `/b/:businessSlug/users/lookup`                                                                                                       | হ্যাঁ                 | `users.manage` (owner-only); প্রতি ইউজার মিনিটে ২০টা                                                                     | 200                                               |
| POST   | `/b/:businessSlug/users/:userId/access`                                                                                               | হ্যাঁ                 | `users.manage` (owner-only)                                                                                             | 200                                               |
| PATCH  | `/b/:businessSlug/users/:userId/role`                                                                                                 | হ্যাঁ                 | `users.manage` (owner-only)                                                                                             | 200                                               |
| DELETE | `/b/:businessSlug/users/:userId/access`                                                                                               | হ্যাঁ                 | `users.manage` (owner-only)                                                                                             | 204                                               |
| PATCH  | `/b/:businessSlug/users/:userId/status`                                                                                               | হ্যাঁ                 | `users.manage` (owner-only)                                                                                             | 204                                               |
| POST   | `/b/:businessSlug/users/:userId/reset-password`                                                                                       | হ্যাঁ                 | `users.manage` (owner-only)                                                                                             | 204                                               |
| GET    | `/b/:businessSlug/settings/letterhead`                                                                                                | হ্যাঁ                 | ব্যবসার যেকোনো সদস্য                                                                                                      | 200                                               |
| PUT    | `/b/:businessSlug/settings/letterhead`                                                                                                | হ্যাঁ                 | `settings.manage` (owner-only)                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/product-units`                                                                                                      | হ্যাঁ                 | `product.view`                                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/product-categories?active=`                                                                                         | হ্যাঁ                 | `product.view`                                                                                                          | 200                                               |
| POST   | `/b/:businessSlug/product-categories`                                                                                                 | হ্যাঁ                 | `product.manage`                                                                                                        | 201                                               |
| PATCH  | `/b/:businessSlug/product-categories/:id`                                                                                             | হ্যাঁ                 | `product.manage` (+ নিষ্ক্রিয়ে `product.deactivate`)                                                                      | 200                                               |
| GET    | `/b/:businessSlug/products?search=&categoryId=&active=&page=`                                                                         | হ্যাঁ                 | `product.view`                                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/products/:id`                                                                                                       | হ্যাঁ                 | `product.view`                                                                                                          | 200                                               |
| POST   | `/b/:businessSlug/products`                                                                                                           | হ্যাঁ                 | `product.manage`                                                                                                        | 201                                               |
| PATCH  | `/b/:businessSlug/products/:id`                                                                                                       | হ্যাঁ                 | `product.manage` (+ নিষ্ক্রিয়ে `product.deactivate`)                                                                      | 200                                               |
| GET    | `/b/:businessSlug/customer-areas?active=&sort=&territoryId=`                                                                          | হ্যাঁ                 | `customer.view`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/customer-areas`                                                                                                     | হ্যাঁ                 | `territory.manage` (বদল ২০২৬-১২-২৯)                                                                                     | 201                                               |
| PATCH  | `/b/:businessSlug/customer-areas/:id`                                                                                                 | হ্যাঁ                 | `territory.manage` (+ নিষ্ক্রিয়ে `customer.deactivate`)                                                                   | 200                                               |
| GET    | `/b/:businessSlug/territory?active=`                                                                                                  | হ্যাঁ                 | `territory.view`                                                                                                        | 200                                               |
| POST   | `/b/:businessSlug/zones`                                                                                                              | হ্যাঁ                 | `territory.manage`                                                                                                      | 201                                               |
| PATCH  | `/b/:businessSlug/zones/:id`                                                                                                          | হ্যাঁ                 | `territory.manage` (+ নিষ্ক্রিয়ে `customer.deactivate`)                                                                   | 200                                               |
| POST   | `/b/:businessSlug/territories`                                                                                                        | হ্যাঁ                 | `territory.manage`                                                                                                      | 201                                               |
| PATCH  | `/b/:businessSlug/territories/:id`                                                                                                    | হ্যাঁ                 | `territory.manage` (+ নিষ্ক্রিয়ে `customer.deactivate`)                                                                   | 200                                               |
| POST   | `/b/:businessSlug/routes`                                                                                                             | হ্যাঁ                 | `territory.manage`                                                                                                      | 201                                               |
| PATCH  | `/b/:businessSlug/routes/:id`                                                                                                         | হ্যাঁ                 | `territory.manage` (+ নিষ্ক্রিয়ে `customer.deactivate`)                                                                   | 200                                               |
| POST   | `/b/:businessSlug/markets`                                                                                                            | হ্যাঁ                 | `territory.manage`                                                                                                      | 201                                               |
| PATCH  | `/b/:businessSlug/markets/:id`                                                                                                        | হ্যাঁ                 | `territory.manage` (+ নিষ্ক্রিয়ে `customer.deactivate`)                                                                   | 200                                               |
| GET    | `/b/:businessSlug/sr-assignments?status=&userId=&areaId=&territoryId=&page=`                                                          | হ্যাঁ                 | `territory.view`                                                                                                        | 200                                               |
| GET    | `/b/:businessSlug/sr-assignments/salesmen`                                                                                            | হ্যাঁ                 | `sr.assign`                                                                                                             | 200                                               |
| POST   | `/b/:businessSlug/sr-assignments`                                                                                                     | হ্যাঁ                 | `sr.assign`                                                                                                             | 201                                               |
| POST   | `/b/:businessSlug/sr-assignments/:id/end`                                                                                             | হ্যাঁ                 | `sr.assign`                                                                                                             | 200                                               |
| GET    | `/b/:businessSlug/territory-scope`                                                                                                    | হ্যাঁ                 | `customer.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/sr-performance?month=&page=`                                                                                        | হ্যাঁ                 | `sr.performance.view`                                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/sr-performance/me?month=`                                                                                           | হ্যাঁ                 | বিক্রয়কর্মী নিজে (যেকোনো সদস্য; অন্যরা 404)                                                                                 | 200                                               |
| GET    | `/b/:businessSlug/sr-performance/:userId?month=`                                                                                      | হ্যাঁ                 | `sr.performance.view`                                                                                                   | 200                                               |
| PUT    | `/b/:businessSlug/sr-targets`                                                                                                         | হ্যাঁ                 | `sr.target.manage`                                                                                                      | 200                                               |
| GET    | `/b/:businessSlug/customers?search=&active=&zoneId=&territoryId=&areaId=&routeId=&marketId=&hasArea=&srId=&sort=&page=`               | হ্যাঁ                 | `customer.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/customers/summary?active=&zoneId=&territoryId=&areaId=&routeId=&marketId=&hasArea=&srId=`                           | হ্যাঁ                 | `customer.view` + `customer.due.view`                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/customers/:id`                                                                                                      | হ্যাঁ                 | `customer.view`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/customers`                                                                                                          | হ্যাঁ                 | `customer.manage` (+ বাকি/সীমায় `customer.due.view`)                                                                    | 201                                               |
| PATCH  | `/b/:businessSlug/customers/:id`                                                                                                      | হ্যাঁ                 | `customer.manage` (+ বাকি/সীমায় `customer.balance.edit`, নিষ্ক্রিয়ে `customer.deactivate`)                                | 200                                               |
| GET    | `/b/:businessSlug/suppliers?search=&active=&hasDue=&sort=&page=`                                                                      | হ্যাঁ                 | `supplier.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/suppliers/summary`                                                                                                  | হ্যাঁ                 | `supplier.due.view`                                                                                                     | 200                                               |
| GET    | `/b/:businessSlug/suppliers/:id`                                                                                                      | হ্যাঁ                 | `supplier.view`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/suppliers`                                                                                                          | হ্যাঁ                 | `supplier.manage` (+ বাকি/সীমায় `supplier.due.view`)                                                                    | 201                                               |
| PATCH  | `/b/:businessSlug/suppliers/:id`                                                                                                      | হ্যাঁ                 | `supplier.manage` (+ বাকি/সীমায় `supplier.due.view` ও `supplier.balance.edit`, নিষ্ক্রিয়ে `supplier.deactivate`)          | 200                                               |
| GET    | `/b/:businessSlug/suppliers/:id/ledger?from=&to=&page=`                                                                               | হ্যাঁ                 | `supplier.due.view`                                                                                                     | 200                                               |
| POST   | `/b/:businessSlug/purchases`                                                                                                          | হ্যাঁ                 | `purchase.create` + `product.cost.view`                                                                                 | 201 (একই `Idempotency-Key` আবার: 200)             |
| GET    | `/b/:businessSlug/purchases?from=&to=&supplierId=&productId=&status=&page=`                                                           | হ্যাঁ                 | `purchase.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/purchases/summary?from=&to=`                                                                                        | হ্যাঁ                 | `purchase.view` (টাকায় `product.cost.view`)                                                                             | 200                                               |
| GET    | `/b/:businessSlug/purchases/summary/windows`                                                                                          | হ্যাঁ                 | `purchase.view` (টাকায় `product.cost.view`)                                                                             | 200                                               |
| GET    | `/b/:businessSlug/purchases/:id`                                                                                                      | হ্যাঁ                 | `purchase.view`                                                                                                         | 200                                               |
| PATCH  | `/b/:businessSlug/purchases/:id`                                                                                                      | হ্যাঁ                 | নোট/রেফারেন্সে `purchase.create`; তারিখ/বস্তা/দাম/`paidAmount`/`paymentMethod`-এ `purchase.edit` + `reason`               | 200                                               |
| POST   | `/b/:businessSlug/purchases/:id/void`                                                                                                 | হ্যাঁ                 | `purchase.void`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/supplier-payments`                                                                                                  | হ্যাঁ                 | `supplier.payment.create`                                                                                               | 201 (একই `Idempotency-Key` আবার: 200)             |
| GET    | `/b/:businessSlug/supplier-payments?from=&to=&supplierId=&purchaseId=&method=&status=&page=`                                          | হ্যাঁ                 | `supplier.payment.view`                                                                                                 | 200                                               |
| GET    | `/b/:businessSlug/supplier-payments/:id`                                                                                              | হ্যাঁ                 | `supplier.payment.view`                                                                                                 | 200                                               |
| PATCH  | `/b/:businessSlug/supplier-payments/:id`                                                                                              | হ্যাঁ                 | `supplier.payment.edit` + `reason`                                                                                      | 200                                               |
| POST   | `/b/:businessSlug/supplier-payments/:id/void`                                                                                         | হ্যাঁ                 | `supplier.payment.void`                                                                                                 | 200                                               |
| GET    | `/b/:businessSlug/supplier-payment-methods`                                                                                           | হ্যাঁ                 | `supplier.payment.create`                                                                                               | 200                                               |
| GET    | `/b/:businessSlug/stock?search=&categoryId=&active=&page=`                                                                            | হ্যাঁ                 | `stock.view`                                                                                                            | 200                                               |
| GET    | `/b/:businessSlug/stock/:productId/movements?from=&to=&kind=&page=`                                                                   | হ্যাঁ                 | `stock.view`                                                                                                            | 200                                               |
| POST   | `/b/:businessSlug/stock/adjustments`                                                                                                  | হ্যাঁ                 | `stock.adjust` (দৈনিক সীমার বেশি হলে `stock.adjust.large`)                                                              | 201                                               |
| GET    | `/b/:businessSlug/purchase-counters?year=`                                                                                            | হ্যাঁ                 | `commission.view` (owner-only)                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/commission-entries?page=`                                                                                           | হ্যাঁ                 | `commission.view` (owner-only)                                                                                          | 200                                               |
| POST   | `/b/:businessSlug/commission-entries`                                                                                                 | হ্যাঁ                 | `commission.manage` (owner-only)                                                                                        | 201                                               |
| GET    | `/b/:businessSlug/commission-entries/:id`                                                                                             | হ্যাঁ                 | `commission.view` (owner-only)                                                                                          | 200                                               |
| PATCH  | `/b/:businessSlug/commission-entries/:id`                                                                                             | হ্যাঁ                 | `commission.manage` (owner-only)                                                                                        | 200                                               |
| GET    | `/b/:businessSlug/commission-summary?year=` বা `?fiscalYear=`                                                                         | হ্যাঁ                 | `commission.view` (owner-only)                                                                                          | 200                                               |
| POST   | `/b/:businessSlug/orders`                                                                                                             | হ্যাঁ                 | `sale.create`                                                                                                           | 201 (একই `Idempotency-Key`: 200)                  |
| GET    | `/b/:businessSlug/orders?status=&customerId=&srId=&areaId=&territoryId=&from=&to=&page=`                                              | হ্যাঁ                 | `sale.view.all` বা নিজের অর্ডারে `sale.view.own`                                                                         | 200                                               |
| GET    | `/b/:businessSlug/orders/summary`                                                                                                     | হ্যাঁ                 | `sale.view.all` বা নিজের অর্ডারে `sale.view.own` (`deliveries`-এ `delivery.view`, `sales`-এ `report.view`)               | 200                                               |
| GET    | `/b/:businessSlug/orders/:id`                                                                                                         | হ্যাঁ                 | `sale.view.all` বা নিজের অর্ডারে `sale.view.own`                                                                         | 200                                               |
| PATCH  | `/b/:businessSlug/orders/:id`                                                                                                         | হ্যাঁ                 | `sale.edit` + `reason`                                                                                                  | 200                                               |
| POST   | `/b/:businessSlug/orders/:id/void`                                                                                                    | হ্যাঁ                 | `sale.void`                                                                                                             | 200                                               |
| POST   | `/b/:businessSlug/deliveries`                                                                                                         | হ্যাঁ                 | `delivery.create` (block মোডে সীমা পারে `delivery.credit.override`)                                                     | 201 (একই key: 200)                                |
| GET    | `/b/:businessSlug/deliveries?orderId=&customerId=&srId=&areaId=&territoryId=&status=&from=&to=&page=`                                 | হ্যাঁ                 | `delivery.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/deliveries/:id`                                                                                                     | হ্যাঁ                 | `delivery.view`                                                                                                         | 200                                               |
| PATCH  | `/b/:businessSlug/deliveries/:id`                                                                                                     | হ্যাঁ                 | `delivery.edit` + `reason`                                                                                              | 200                                               |
| POST   | `/b/:businessSlug/deliveries/:id/void`                                                                                                | হ্যাঁ                 | `delivery.void`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/collections`                                                                                                        | হ্যাঁ                 | `collection.create`                                                                                                     | 201 (একই key: 200)                                |
| GET    | `/b/:businessSlug/collections?customerId=&orderId=&srId=&areaId=&territoryId=&method=&status=&from=&to=&page=`                        | হ্যাঁ                 | `collection.view`                                                                                                       | 200                                               |
| GET    | `/b/:businessSlug/collections/summary`                                                                                                | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/collections/:id`                                                                                                    | হ্যাঁ                 | `collection.view`                                                                                                       | 200                                               |
| PATCH  | `/b/:businessSlug/collections/:id`                                                                                                    | হ্যাঁ                 | `collection.edit` + `reason`                                                                                            | 200                                               |
| POST   | `/b/:businessSlug/collections/:id/void`                                                                                               | হ্যাঁ                 | `collection.void`                                                                                                       | 200                                               |
| GET    | `/b/:businessSlug/collection-methods`                                                                                                 | হ্যাঁ                 | `collection.create`                                                                                                     | 200                                               |
| GET    | `/b/:businessSlug/customers/:id/ledger?from=&to=&page=`                                                                               | হ্যাঁ                 | `customer.due.view`                                                                                                     | 200                                               |
| POST   | `/b/:businessSlug/change-requests/preview`                                                                                            | হ্যাঁ                 | `change.request` বা `change.approve`                                                                                    | 200                                               |
| POST   | `/b/:businessSlug/change-requests`                                                                                                    | হ্যাঁ                 | `change.request` (+ রেকর্ড দেখার অনুমতি)                                                                                  | 201 (একই `Idempotency-Key` আবার: 200)             |
| GET    | `/b/:businessSlug/change-requests/mine?status=&page=`                                                                                 | হ্যাঁ                 | `change.view.own`                                                                                                       | 200                                               |
| GET    | `/b/:businessSlug/change-requests?status=&entityType=&entityId=&requestedBy=&from=&to=&page=`                                         | হ্যাঁ                 | `change.view.all`                                                                                                       | 200                                               |
| GET    | `/b/:businessSlug/change-requests/pending-count`                                                                                      | হ্যাঁ                 | `change.view.all`                                                                                                       | 200                                               |
| GET    | `/b/:businessSlug/change-requests/:id`                                                                                                | হ্যাঁ                 | নিজের হলে `change.view.own`, নইলে `change.view.all`                                                                     | 200                                               |
| POST   | `/b/:businessSlug/change-requests/:id/approve`                                                                                        | হ্যাঁ                 | `change.approve` + সংশ্লিষ্ট সরাসরি-অনুমতি; নিজের নয়                                                                       | 200                                               |
| POST   | `/b/:businessSlug/change-requests/:id/reject`                                                                                         | হ্যাঁ                 | `change.approve`; নিজের নয়                                                                                              | 200                                               |
| POST   | `/b/:businessSlug/change-requests/:id/cancel`                                                                                         | হ্যাঁ                 | `change.view.own`; শুধু নিজের                                                                                             | 200                                               |
| GET    | `/b/:businessSlug/expense-categories?active=`                                                                                         | হ্যাঁ                 | `expense.view`                                                                                                          | 200                                               |
| POST   | `/b/:businessSlug/expense-categories`                                                                                                 | হ্যাঁ                 | `expense.category.manage`                                                                                               | 201                                               |
| PATCH  | `/b/:businessSlug/expense-categories/:id`                                                                                             | হ্যাঁ                 | `expense.category.manage` (নিষ্ক্রিয়ে `reason`)                                                                           | 200                                               |
| GET    | `/b/:businessSlug/expense-methods`                                                                                                    | হ্যাঁ                 | `expense.create`                                                                                                        | 200                                               |
| POST   | `/b/:businessSlug/expenses`                                                                                                           | হ্যাঁ                 | `expense.create`                                                                                                        | 201 (একই `Idempotency-Key`: 200)                  |
| GET    | `/b/:businessSlug/expenses?from=&to=&categoryId=&method=&status=&page=`                                                               | হ্যাঁ                 | `expense.view`                                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/expenses/:id`                                                                                                       | হ্যাঁ                 | `expense.view`                                                                                                          | 200                                               |
| PATCH  | `/b/:businessSlug/expenses/:id`                                                                                                       | হ্যাঁ                 | `expense.edit` + `reason`                                                                                               | 200                                               |
| POST   | `/b/:businessSlug/expenses/:id/void`                                                                                                  | হ্যাঁ                 | `expense.void`                                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/cash-book?from=&to=&page=`                                                                                          | হ্যাঁ                 | `cashbook.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/cash-book/:date`                                                                                                    | হ্যাঁ                 | `cashbook.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/reports/sales?groupBy=&from=&to=&page=&all=`                                                                        | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/reports/collections?groupBy=&from=&to=&page=&all=`                                                                  | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/reports/dues?page=&all=`                                                                                            | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/reports/purchases?groupBy=&from=&to=&page=&all=`                                                                    | হ্যাঁ                 | `report.view` + `purchase.view` (টাকা `product.cost.view`)                                                              | 200                                               |
| GET    | `/b/:businessSlug/reports/commission?groupBy=&from=&to=&page=&all=`                                                                   | হ্যাঁ                 | `report.view` + `commission.view` (owner-only)                                                                          | 200                                               |
| GET    | `/b/:businessSlug/reports/combined?from=&to=`                                                                                         | হ্যাঁ                 | `report.view` (প্রতিটা অংশ নিজের অনুমতিতে, নিচে)                                                                          | 200                                               |
| GET    | `/b/:businessSlug/reports/fiscal-year?fiscalYear=`                                                                                    | হ্যাঁ                 | `report.view` (কেনার টাকা `product.cost.view`, বস্তা `purchase.view`, কমিশন `commission.view`, বাকি `customer.due.view`) | 200                                               |
| GET    | `/b/:businessSlug/reports/stock?page=&all=`                                                                                           | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/reports/stock-movements?from=&to=&page=&all=`                                                                       | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/reports/expenses?groupBy=&from=&to=&page=&all=`                                                                     | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/reports/daily-summary?date=`                                                                                        | হ্যাঁ                 | `report.view` (নগদ অংশ `cashbook.view`)                                                                                 | 200                                               |
| GET    | `/b/:businessSlug/accounts/summary?from=&to=`                                                                                         | হ্যাঁ                 | `ledger.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/accounts/ledger?from=&to=&type=&page=`                                                                              | হ্যাঁ                 | `ledger.view`                                                                                                           | 200                                               |
| GET    | `/b/:businessSlug/accounts/ledger/:id`                                                                                                | হ্যাঁ                 | `ledger.view`                                                                                                           | 200                                               |
| POST   | `/b/:businessSlug/accounts/entries`                                                                                                   | হ্যাঁ                 | `ledger.entry.create`                                                                                                   | 201 (একই `Idempotency-Key`: 200)                  |
| POST   | `/b/:businessSlug/accounts/payments`                                                                                                  | হ্যাঁ                 | `payment.create`                                                                                                        | **বন্ধ:** সবসময় 403 `SUPPLIER_PAYMENT_NOT_ALLOWED` |
| GET    | `/b/:businessSlug/payment-accounts`                                                                                                   | হ্যাঁ                 | ব্যবসার যে কেউ (পুরো নম্বর `payment.account.manage`)                                                                       | 200                                               |
| GET    | `/b/:businessSlug/payment-accounts/balances`                                                                                          | হ্যাঁ                 | `cashbook.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/payment-accounts/:id/statement?from=&to=&page=`                                                                     | হ্যাঁ                 | `cashbook.view`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/payment-accounts`                                                                                                   | হ্যাঁ                 | `payment.account.manage`                                                                                                | 201 (একই `Idempotency-Key`: 200)                  |
| PATCH  | `/b/:businessSlug/payment-accounts/:id`                                                                                               | হ্যাঁ                 | `payment.account.manage`                                                                                                | 200                                               |
| GET    | `/b/:businessSlug/dashboard/cashbook?from=&to=`                                                                                       | হ্যাঁ                 | `cashbook.view`                                                                                                         | 200                                               |
| GET    | `/b/:businessSlug/dashboard/overview?dayFrom=&dayTo=&monthFrom=&monthTo=&prevFrom=&prevTo=&fiscalFrom=&fiscalTo=&fiscalYear=&part=`   | হ্যাঁ                 | `report.view` (কমিশনের অংশ `commission.view`, ক্যাশ-বইয়ের অংশ `cashbook.view`; প্রতিটা ঘর নিজের endpoint-এর নিয়মে)        | 200                                               |
| GET    | `/b/:businessSlug/dashboard/finance-summary?from=&to=`                                                                                | হ্যাঁ                 | `report.view` (খরচ ও লাভের ঘর `profit.view`, কমিশন রসিদ `commission.view` owner-only)                                   | 200                                               |
| GET    | `/b/:businessSlug/inventory/batches?productId=&supplierId=&purchaseFrom=&purchaseTo=&deliveryFrom=&deliveryTo=&result=&source=&page=` | হ্যাঁ                 | `profit.view` (owner-only)                                                                                              | 200                                               |
| GET    | `/b/:businessSlug/inventory/batches/:id`                                                                                              | হ্যাঁ                 | `profit.view` (owner-only)                                                                                              | 200                                               |
| GET    | `/b/:businessSlug/dashboard/kpis?from=&to=&prevFrom=&prevTo=`                                                                         | হ্যাঁ                 | `report.view` (কেনার বস্তা `purchase.view`)                                                                              | 200                                               |
| GET    | `/b/:businessSlug/dashboard/monthly-series?year=` বা `?fiscalYear=`                                                                   | হ্যাঁ                 | `report.view` (কেনার টাকায় `product.cost.view`)                                                                         | 200                                               |
| GET    | `/b/:businessSlug/dashboard/commission-series?year=` বা `?fiscalYear=`                                                                | হ্যাঁ                 | `commission.view` (owner-only)                                                                                          | 200                                               |
| GET    | `/b/:businessSlug/dashboard/settings`                                                                                                 | হ্যাঁ                 | `report.view`                                                                                                           | 200                                               |
| PUT    | `/b/:businessSlug/dashboard/settings`                                                                                                 | হ্যাঁ                 | `dashboard.settings.manage` (owner-only)                                                                                | 200                                               |
| GET    | `/b/:businessSlug/opening-balances?fiscalYear=&page=`                                                                                 | হ্যাঁ                 | `opening.balance.view` বা `opening.balance.manage`                                                                      | 200                                               |
| POST   | `/b/:businessSlug/opening-balances`                                                                                                   | হ্যাঁ                 | `opening.balance.manage`                                                                                                | 201                                               |
| PATCH  | `/b/:businessSlug/opening-balances/:id`                                                                                               | হ্যাঁ                 | `opening.balance.manage` + `reason`                                                                                     | 200                                               |
| GET    | `/b/:businessSlug/employee-designations?active=&sort=`                                                                                | হ্যাঁ                 | `employee.view`                                                                                                         | 200                                               |
| POST   | `/b/:businessSlug/employee-designations`                                                                                              | হ্যাঁ                 | `employee.designation.manage`                                                                                           | 201                                               |
| PATCH  | `/b/:businessSlug/employee-designations/:id`                                                                                          | হ্যাঁ                 | `employee.designation.manage` (+ নিষ্ক্রিয়ে `employee.deactivate` ও `reason`)                                             | 200                                               |
| GET    | `/b/:businessSlug/employees?search=&designationId=&active=&sort=&page=`                                                               | হ্যাঁ                 | `employee.view` (বেতনের ঘর `employee.salary.view`)                                                                      | 200                                               |
| GET    | `/b/:businessSlug/employees/summary`                                                                                                  | হ্যাঁ                 | `employee.view` (মাসিক বেতনের মোট `employee.salary.view`)                                                               | 200                                               |
| GET    | `/b/:businessSlug/employees/:id`                                                                                                      | হ্যাঁ                 | `employee.view` (বেতনের ঘর `employee.salary.view`)                                                                      | 200                                               |
| POST   | `/b/:businessSlug/employees`                                                                                                          | হ্যাঁ                 | `employee.manage` (+ বেতন দিলে `employee.salary.view`)                                                                  | 201                                               |
| PATCH  | `/b/:businessSlug/employees/:id`                                                                                                      | হ্যাঁ                 | `employee.manage`                                                                                                       | 200                                               |
| GET    | `/b/:businessSlug/employees/:id/salary-history?page=`                                                                                 | হ্যাঁ                 | `employee.salary.view`                                                                                                  | 200                                               |
| POST   | `/b/:businessSlug/employees/:id/salary`                                                                                               | হ্যাঁ                 | `employee.salary.view` + `employee.salary.edit` + `reason`                                                              | 201                                               |
| POST   | `/b/:businessSlug/employees/:id/deactivate`                                                                                           | হ্যাঁ                 | `employee.view` + `employee.deactivate` + `reason`                                                                      | 201                                               |
| POST   | `/b/:businessSlug/employees/:id/activate`                                                                                             | হ্যাঁ                 | `employee.view` + `employee.deactivate` + `reason`                                                                      | 201                                               |
| GET    | `/b/:businessSlug/salary-payments?employeeId=&periodMonth=&method=&status=&from=&to=&page=&all=`                                       | হ্যাঁ                 | `salary.payment.view`                                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/salary-payments/methods`                                                                                            | হ্যাঁ                 | `salary.payment.view`                                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/salary-payments/summary?periodMonth=`                                                                               | হ্যাঁ                 | `salary.payment.view`                                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/salary-payments/month?periodMonth=&designationId=&page=`                                                             | হ্যাঁ                 | `salary.payment.view`                                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/salary-payments/monthly?year=` বা `?fiscalYear=`                                                                    | হ্যাঁ                 | `salary.payment.view`                                                                                                   | 200                                               |
| GET    | `/b/:businessSlug/salary-payments/:id`                                                                                                | হ্যাঁ                 | `salary.payment.view`                                                                                                   | 200                                               |
| POST   | `/b/:businessSlug/salary-payments`                                                                                                    | হ্যাঁ                 | `salary.payment.create` (`Idempotency-Key` ঐচ্ছিক)                                                                      | 201 / 201 (`created:false`)                       |
| POST   | `/b/:businessSlug/salary-payments/batch`                                                                                              | হ্যাঁ                 | `salary.payment.create` (`Idempotency-Key` ঐচ্ছিক)                                                                      | 201 / 201 (`created:false`)                       |
| POST   | `/b/:businessSlug/salary-payments/:id/void`                                                                                           | হ্যাঁ                 | `salary.payment.void` + `reason`                                                                                        | 200                                               |

`/b/:businessSlug/...` পথে আগে যাচাই হয় ইউজার ওই ব্যবসায় ঢুকতে পারেন কি না, তারপর অনুমতি। অজানা ব্যবসা আর ঢোকার অনুমতি নেই, দুটোই একই 403।

---

## ৬. Health

### `GET /health`

অ্যাপ বেঁচে আছে কি না। কোনো ডাটাবেস দেখে না, সবসময় দ্রুত 200।

```json
{ "status": "ok" }
```

### `GET /health/ready`

ডাটাবেস পৌঁছানো যায় কি না।

| অবস্থা                | Status | Body                                                                       |
| -------------------- | ------ | -------------------------------------------------------------------------- |
| ডাটাবেস চালু          | 200    | `{ "status": "ok", "database": "up" }`                                     |
| `DATABASE_URL` নেই   | 200    | `{ "status": "ok", "database": "not_configured" }`                         |
| ডাটাবেস পাওয়া যায় না | 503    | `{ "status": "error", "database": "down", "code": "SERVICE_UNAVAILABLE" }` |

---

## ৭. Auth

### `POST /auth/login`

email **বা** phone, একটাই `identifier` ফিল্ডে। email-এর বড়-ছোট হাতের অক্ষর ও আগে-পরের ফাঁকা জায়গা ধরা হয় না। phone `01712345678`, `8801712345678` বা `+8801712345678` যেভাবেই লিখুন, একই নম্বর।

Request:

```json
{ "identifier": "owner@example.com", "password": "<password>", "remember": true }
```

`remember` ঐচ্ছিক boolean (**নতুন ২০২৭-০১-০২**; না দিলে `true`, আগের আচরণ)। `false` হলে refresh cookie-তে `Max-Age` থাকে না আর সার্ভারও সেশন ১২ ঘণ্টা নিষ্ক্রিয় বা ২৪ ঘণ্টা পরে শেষ করে: শেয়ার করা কম্পিউটারের জন্য। boolean ছাড়া অন্য কিছু দিলে 400 `VALIDATION_FAILED`।

Response 200 (সাথে দুটো `Set-Cookie`, অংশ ২ দেখুন):

```json
{
  "user": {
    "id": "01a1e86e-8c23-786b-8210-923026b5cbc3",
    "name": "Jesan Owner",
    "email": "owner@example.com",
    "phone": null,
    "isPlatformOwner": true
  }
}
```

ব্যর্থ হলে (ভুল পাসওয়ার্ড, অজানা ইউজার, নিষ্ক্রিয়, লক, বা phone/email কোনোটাই না) **সবসময় একই** উত্তর:

```json
{ "message": "Invalid credentials", "error": "Unauthorized", "statusCode": 401 }
```

- একই অ্যাকাউন্টে একই IP থেকে ১৫ মিনিটে ৫ বার ভুল পাসওয়ার্ডে সেই IP ১৫ মিনিট ওই অ্যাকাউন্টে ঢুকতে পারে না (অন্য IP থেকে মালিক ঢুকতে পারেন, যাতে অচেনা কেউ মালিককে আটকাতে না পারে); সব IP মিলিয়ে ৫০ বার ভুল হলে অ্যাকাউন্টই ১৫ মিনিট লক। লক অবস্থায় সঠিক পাসওয়ার্ডেও ওই একই 401। frontend কারণ জানতে পারে না, তাই বার্তা হিসেবে "ইমেইল/ফোন বা পাসওয়ার্ড ভুল, অথবা অ্যাকাউন্ট সাময়িকভাবে বন্ধ" দেখানো ভালো।
- এক IP থেকে প্রতি মিনিটে ১০টার বেশি চেষ্টায় **429** (অংশ ১৩)।
- লগইনের পর ব্যবসা ও অনুমতি পেতে `GET /auth/me` ডাকুন।

### `POST /auth/refresh`

Body লাগে না; refresh cookie থেকে পড়ে। সফল হলে দুটো নতুন cookie বসে।

```json
{ "status": "ok" }
```

ব্যর্থ হলে 401 (`{ "message": "Unauthorized", "statusCode": 401 }`) এবং দুটো cookie মুছে দেয়। তখন লগইন পাতায় পাঠান।

**গুরুত্বপূর্ণ:** refresh একবার সফল হলেই সার্ভারে token বদলে যায়। উত্তর না পৌঁছালে (timeout) পুরনো token আর চলে না; ১০ সেকেন্ডের পর সেটা আবার পাঠালে সেশন "চুরি" ধরে বাতিল হয়। তাই উত্তরের অপেক্ষায় থেমে যাবেন না: ঘুমন্ত সার্ভারের জন্য আগে `GET /health` দিয়ে জাগিয়ে তারপর refresh পাঠান, আর ফল না পেলে লগইনে না পাঠিয়ে "সার্ভার পাওয়া যাচ্ছে না" দেখান।

### `POST /auth/logout`

Body লাগে না। এই ডিভাইসের সেশন শেষ করে, access token-ও সঙ্গে সঙ্গে অকেজো, দুটো cookie মুছে দেয়। লগইন না থাকলেও 204; বারবার ডাকা নিরাপদ।

Response: **204**, body নেই।

### `GET /auth/me`

ইউজার, তিনি যে ব্যবসাগুলোতে ঢুকতে পারেন, আর প্রতিটায় রোল ও অনুমতি। frontend-এর Enterprise Dashboard (ব্যবসার কার্ড), ব্যবসা switcher, sidebar ও বাটন দেখানো এখান থেকে।

- `businesses` সাজানো থাকে dashboard-এর ক্রমে (`sortOrder`, তারপর নাম)। শুধু সক্রিয় ব্যবসা থাকে।
- `permissions` বর্ণানুক্রমে সাজানো অনুমতির key-র তালিকা।
- `isPlatformOwner: true` হলে ইউজার সব ব্যবসায় ঢুকতে পারেন এবং সব অনুমতি পান (owner-only সহ); তার `role` দেখায় `owner`।
- `principalSupplier`: এই ব্যবসা যে manufacturer/সরবরাহকারীর পণ্য ডিলার করে, তার নাম (ব্যবসার Settings/`config`-এ ঠিক করা); না থাকলে `null`। Enterprise Dashboard-এর কার্ডে, আর কেনার ফর্মে ডিফল্ট সরবরাহকারী হিসেবে দেখানো হয়।
- `cardHeading`: Enterprise Dashboard-এর কার্ডের উপরের শিরোনাম এই ব্যবসার জন্য আলাদা হলে (ভিন্ন trading entity-র ব্যবসা); না থাকলে `null`, আর frontend নিজের ডিফল্ট লেখা ("Jesan Enterprise") দেখায়।

**উদাহরণ ১: platform owner**

```json
{
  "user": {
    "id": "01a1e86e-8c23-786b-8210-923026b5cbc3",
    "name": "Jesan Owner",
    "email": "owner@example.com",
    "phone": null,
    "avatarUrl": "https://api.example.com/uploads/avatars/abc123.webp",
    "isActive": true,
    "isPlatformOwner": true
  },
  "businesses": [
    {
      "id": "01a1e5eb-5eaa-7284-8da2-132c3b0a60c1",
      "slug": "akij-cement",
      "nameEn": "Jesan Enterprise",
      "nameBn": "জিসান এন্টারপ্রাইজ",
      "type": "dealership",
      "principalSupplier": {
        "nameEn": "Akij Cement Company Ltd.",
        "nameBn": "আকিজ সিমেন্ট কোম্পানি লিমিটেড"
      },
      "cardHeading": { "nameEn": "Jesan Enterprise", "nameBn": "জিসান এন্টারপ্রাইজ" },
      "role": {
        "id": "01a1e5eb-5ea6-7ded-b2b8-34910b19362a",
        "key": "owner",
        "nameEn": "Owner",
        "nameBn": "মালিক"
      },
      "permissions": [
        "audit.view",
        "change.approve",
        "change.request",
        "change.view.all",
        "change.view.own",
        "collection.create",
        "collection.edit",
        "collection.view",
        "collection.void",
        "commission.manage",
        "commission.view",
        "customer.balance.edit",
        "customer.deactivate",
        "customer.due.view",
        "customer.manage",
        "customer.view",
        "dashboard.settings.manage",
        "delivery.create",
        "delivery.credit.override",
        "delivery.edit",
        "delivery.view",
        "delivery.void",
        "expense.create",
        "ledger.entry.create",
        "ledger.view",
        "payment.create",
        "product.cost.view",
        "product.deactivate",
        "product.manage",
        "product.view",
        "profit.view",
        "purchase.create",
        "purchase.edit",
        "purchase.view",
        "purchase.void",
        "reports.finance.view",
        "roles.manage",
        "sale.create",
        "sale.edit",
        "sale.view.all",
        "sale.view.own",
        "sale.void",
        "settings.manage",
        "settings.view",
        "stock.adjust",
        "stock.adjust.large",
        "stock.view",
        "summary.finance.view",
        "supplier.view",
        "territory.manage",
        "territory.view",
        "users.manage",
        "users.view"
      ]
    }
  ]
}
```

**উদাহরণ ২: ম্যানেজার** (কমিশন, লাভ, টাকার সারাংশ বা ব্যবস্থাপনার কোনো অনুমতি নেই)

```json
{
  "user": {
    "id": "01a1e86e-9e22-720b-bd46-0235039e175b",
    "name": "Rahim Uddin",
    "email": "manager@example.com",
    "phone": "+8801712345678",
    "isActive": true,
    "isPlatformOwner": false
  },
  "businesses": [
    {
      "id": "01a1e5eb-5eaa-7284-8da2-132c3b0a60c1",
      "slug": "akij-cement",
      "nameEn": "Jesan Enterprise",
      "nameBn": "জিসান এন্টারপ্রাইজ",
      "type": "dealership",
      "principalSupplier": {
        "nameEn": "Akij Cement Company Ltd.",
        "nameBn": "আকিজ সিমেন্ট কোম্পানি লিমিটেড"
      },
      "cardHeading": { "nameEn": "Jesan Enterprise", "nameBn": "জিসান এন্টারপ্রাইজ" },
      "role": {
        "id": "01a1e5eb-5ea8-7ae4-aa8c-ede97af2b5e4",
        "key": "manager",
        "nameEn": "Manager",
        "nameBn": "ম্যানেজার"
      },
      "permissions": [
        "change.request",
        "change.view.own",
        "collection.create",
        "collection.view",
        "customer.due.view",
        "customer.manage",
        "customer.view",
        "delivery.create",
        "delivery.view",
        "product.cost.view",
        "product.manage",
        "product.view",
        "purchase.create",
        "purchase.view",
        "sale.create",
        "sale.view.all",
        "settings.view",
        "stock.adjust",
        "stock.view",
        "supplier.view",
        "territory.manage",
        "territory.view",
        "users.view"
      ]
    }
  ]
}
```

কোনো ব্যবসায় অ্যাক্সেস না থাকলে `businesses` খালি তালিকা (`[]`)।

### `POST /auth/change-password`

নিজের পাসওয়ার্ড বদল। এই ডিভাইস লগইন থাকে, **অন্য সব ডিভাইস লগআউট** হয়।

Request:

```json
{ "currentPassword": "<current password>", "newPassword": "<new password>" }
```

Response: **204**, body নেই।

ত্রুটি: বর্তমান পাসওয়ার্ড ভুল হলে 400 `CURRENT_PASSWORD_INCORRECT` (`currentPassword`); ১৫ মিনিটে ৫ বার ভুল হলে বা মিনিটে ১০টির বেশি অনুরোধে 429 `RATE_LIMITED` (১৫ মিনিট পর আবার চেষ্টা); নতুন পাসওয়ার্ড নিয়ম না মানলে 400 `PASSWORD_TOO_SHORT` / `PASSWORD_TOO_LONG` / `PASSWORD_MATCHES_IDENTITY` (`newPassword`)। সব code অংশ ১৩-এ।

**পাসওয়ার্ডের নিয়ম:** ১০ থেকে ১২৮ অক্ষর; ইউজারের নিজের email বা phone হতে পারবে না; চিহ্ন বা বড় হাতের অক্ষর বাধ্যতামূলক নয়।

**forgot-password এখন নেই।** পাসওয়ার্ড ভুলে গেলে মালিক Settings থেকে `reset-password` দিয়ে নতুন পাসওয়ার্ড বসাবেন।

### `GET /auth/sessions`: আমার সাইন-ইন থাকা ডিভাইস

(নতুন ২০২৭-০১-০২) যে ডিভাইসগুলোতে এই ইউজার এখনো লগইন আছেন (বাতিল বা মেয়াদ-শেষ সেশন আসে না), সবচেয়ে সাম্প্রতিক ব্যবহার আগে। প্রতি পাতায় ১০টা, `?page=` (১ থেকে; ০ বা অক্ষর দিলে 400)। যেকোনো লগইন-করা ইউজার, নিজের সেশনই শুধু দেখেন।

```json
{
  "items": [
    {
      "id": "01a1e86e-8c23-786b-8210-923026b5cbc3",
      "current": true,
      "remember": true,
      "browser": "Chrome",
      "os": "Windows",
      "ip": "203.0.113.7",
      "createdAt": "2027-01-02T08:00:00.000Z",
      "lastUsedAt": "2027-01-02T09:15:00.000Z",
      "expiresAt": "2027-02-01T09:15:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

- `current`: এই অনুরোধ যে ডিভাইস থেকে এসেছে। `browser` ও `os` ব্রাউজারের User-Agent থেকে নেওয়া সংক্ষিপ্ত নাম (`Chrome`, `Edge`, `Safari`, `Firefox`, `Samsung Internet`, `Opera` / `Windows`, `macOS`, `Android`, `iOS`, `Linux`, `ChromeOS`); চেনা না গেলে `null`। কাঁচা User-Agent বা কোনো token/hash কখনো আসে না।
- `remember`: লগইনে "মনে রাখো" ছিল কিনা। `expiresAt`: এই মুহূর্তের নিষ্ক্রিয়তার সীমা (পূর্ণ সীমা দেখানো হয় না)।
- `lastUsedAt` শেষ refresh-এর সময় (অর্থাৎ access token-এর ১৫ মিনিটের ধাপে), প্রতি অনুরোধে বদলায় না।

### `DELETE /auth/sessions/:sessionId`: একটা অন্য ডিভাইস থেকে বের করে দেওয়া

(নতুন ২০২৭-০১-০২) Response **204**। ওই ডিভাইসের access token সঙ্গে সঙ্গে অকেজো হয় আর refresh চলে না। `audit_logs`-এ `auth.session_revoked`। নিজের এই ডিভাইসের id দিলে 400 `SESSION_CURRENT_NOT_ALLOWED` (এটার জন্য `POST /auth/logout`)। অন্যের বা না-থাকা বা আগেই শেষ হওয়া id-তে একই 404 `SESSION_NOT_FOUND`। মিনিটে ৩০টির বেশি অনুরোধে 429।

### `POST /auth/sessions/revoke-others`: এটা বাদে সব ডিভাইস থেকে বের করা

(নতুন ২০২৭-০১-০২) Body লাগে না। Response **200**: `{ "revoked": 2 }` (যত সেশন শেষ হলো; কিছু না থাকলে `0`)। `audit_logs`-এ `auth.other_sessions_revoked`। মিনিটে ১০টির বেশি অনুরোধে 429।

### `PATCH /auth/me`

নিজের প্রোফাইল (নাম, ইমেইল) বদল। শুধু বদলানো ফিল্ড পাঠাও।

Request:

```json
{ "name": "নতুন নাম", "email": "new@example.com" }
```

Response: **200**

```json
{
  "id": "...",
  "name": "নতুন নাম",
  "email": "new@example.com",
  "phone": "01700000000",
  "avatarUrl": "https://api.example.com/uploads/avatars/abc123.webp",
  "isPlatformOwner": true
}
```

ত্রুটি: `EMAIL_DUPLICATE` (409, `email`) — এই ইমেইল অন্য ইউজারের আছে; `EMAIL_REQUIRED` (400, `email`) — ফোন না থাকলে ইমেইল মুছা যায় না।

### `POST /auth/me/avatar`

প্রোফাইল ছবি আপলোড। `multipart/form-data`, ফিল্ডের নাম `avatar`। শুধু JPEG, PNG ও WebP, সর্বোচ্চ 2 MB। সার্ভার 256×256 WebP-এ বদলে রাখে।

Response: **200** — `PATCH /auth/me`-র মতো একই ফর্ম্যাটে ইউজার অবজেক্ট, `avatarUrl`-সহ।

ত্রুটি: `AVATAR_REQUIRED` (400, `avatar`) — ফাইল পাঠানো হয়নি; `AVATAR_INVALID` (400, `avatar`) — ফর্ম্যাট ভুল; `AVATAR_TOO_LARGE` (400, `avatar`) — 2 MB-র বেশি।

### `DELETE /auth/me/avatar`

প্রোফাইল ছবি মুছে ফেলা।

Response: **200** — ইউজার অবজেক্ট, `avatarUrl: null`।

---

## ৮. Settings API

সব পথ `/api/v1/b/:businessSlug/...`। ছক দেখা ও সব বদল শুধু **platform owner** পারেন (owner-only অনুমতি); ইউজারের তালিকা দেখতে `users.view` যথেষ্ট (ম্যানেজারের ডিফল্টে আছে)। প্রতিটা বদল সার্ভারের audit log-এ লেখা হয় এবং সঙ্গে সঙ্গে কার্যকর হয়।

### `GET roles/permissions`: রোল × অনুমতির ছক

- `permissions`: এই ব্যবসার ধরনে প্রযোজ্য সব অনুমতি, কোডে ঘোষণার ক্রমে (Settings পাতার সারির ক্রম হিসেবে ব্যবহার করুন)। `ownerOnly: true` মানে কোনো রোলকে দেওয়া যায় না (ছকে ওই সারি নিষ্ক্রিয় দেখান)।
- `roles`: চারটা রোল, Settings-এর কলামের ক্রমে। প্রতিটায় চালু অনুমতির তালিকা।
- `locked: true` (শুধু `owner` রোলে): এই রোলের অনুমতি বদলানো যায় না; সবসময় সব owner-only-বহির্ভূত অনুমতি।

Response 200 (`permissions` সংক্ষিপ্ত; আসলে ৫০টা, অংশ ১৬-এর টেবিলে সব):

```json
{
  "permissions": [
    { "key": "settings.view", "module": "core", "ownerOnly": false },
    { "key": "settings.manage", "module": "core", "ownerOnly": true },
    { "key": "users.view", "module": "core", "ownerOnly": false },
    { "key": "users.manage", "module": "core", "ownerOnly": true },
    { "key": "roles.manage", "module": "core", "ownerOnly": true },
    { "key": "audit.view", "module": "core", "ownerOnly": true },
    { "key": "product.view", "module": "dealership", "ownerOnly": false },
    { "key": "stock.view", "module": "dealership", "ownerOnly": false },
    { "key": "commission.view", "module": "dealership", "ownerOnly": true },
    { "key": "profit.view", "module": "dealership", "ownerOnly": true }
  ],
  "roles": [
    {
      "key": "owner",
      "nameEn": "Owner",
      "nameBn": "মালিক",
      "locked": true,
      "permissions": ["change.approve", "change.request", "...", "users.view"]
    },
    {
      "key": "manager",
      "nameEn": "Manager",
      "nameBn": "ম্যানেজার",
      "locked": false,
      "permissions": ["change.request", "change.view.own", "...", "users.view"]
    },
    {
      "key": "accountant",
      "nameEn": "Accountant",
      "nameBn": "হিসাবরক্ষক",
      "locked": false,
      "permissions": [
        "change.request",
        "change.view.own",
        "collection.create",
        "collection.view",
        "customer.due.view",
        "customer.view",
        "expense.create",
        "ledger.entry.create",
        "ledger.view",
        "payment.create",
        "settings.view"
      ]
    },
    {
      "key": "salesman",
      "nameEn": "Salesman",
      "nameBn": "বিক্রয়কর্মী",
      "locked": false,
      "permissions": [
        "change.request",
        "change.view.own",
        "customer.manage",
        "customer.view",
        "product.view",
        "sale.create",
        "sale.view.own",
        "stock.view"
      ]
    }
  ]
}
```

(`"..."` শুধু এই ডকুমেন্টে জায়গা বাঁচাতে; আসল উত্তরে পুরো তালিকা থাকে।)

### `PUT roles/:roleKey/permissions`: একটা রোলের অনুমতি বসানো

ওই রোলের এই ব্যবসার **পুরো** অনুমতির তালিকা পাঠান (যোগ-বিয়োগ নয়, সম্পূর্ণ তালিকা)। এক transaction-এ হয়; অন্য ব্যবসায় প্রভাব পড়ে না।

Request (`PUT /b/akij-cement/roles/salesman/permissions`):

```json
{
  "permissions": [
    "product.view",
    "customer.view",
    "customer.manage",
    "stock.view",
    "sale.create",
    "sale.view.own",
    "customer.due.view"
  ]
}
```

Response 200 (কী যোগ হলো, কী বাদ গেল):

```json
{ "role": "salesman", "added": ["customer.due.view"], "removed": [] }
```

ত্রুটি: `owner` রোল → 400 `OWNER_ROLE_FIXED`; অজানা রোল → 404 `ROLE_NOT_FOUND`; অজানা অনুমতি → 400 `PERMISSION_UNKNOWN` (`permissions`); owner-only অনুমতি → 400 `PERMISSION_OWNER_ONLY` (`permissions`)।

### `GET users?page=1`: ব্যবসার ইউজার

প্রতি পাতায় ১০ জন; `page` ১ থেকে শুরু। ক্রম: এই ব্যবসায় শেষে যোগ করা ইউজার আগে।

```json
{
  "items": [
    {
      "id": "01a1e86e-9e22-720b-bd46-0235039e175b",
      "name": "Rahim Uddin",
      "email": "manager@example.com",
      "phone": "+8801712345678",
      "isActive": true,
      "isPlatformOwner": false,
      "lastLoginAt": "2026-11-17T07:35:26.027Z",
      "role": "manager"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

প্রতিটা item-এ ঠিক এই ফিল্ডগুলো থাকে, এর বেশি কিছু নয়:

| ফিল্ড              | টাইপ                     | মানে                                                              |
| ----------------- | ------------------------ | ----------------------------------------------------------------- |
| `id`              | string (UUID)            | ইউজারের id                                                        |
| `name`            | string                   | নাম                                                               |
| `email`           | string \| null           | ইমেইল (না থাকলে `null`)                                           |
| `phone`           | string \| null           | ফোন, `+880...` রূপে (না থাকলে `null`)                              |
| `isActive`        | boolean                  | `false` = নিষ্ক্রিয়, লগইন করতে পারেন না (সব ব্যবসায়)                 |
| `isPlatformOwner` | boolean                  | platform owner কি না (নিচে দেখুন; এই তালিকায় কার্যত সবসময় `false`)  |
| `lastLoginAt`     | string (ISO সময়) \| null | শেষ সফল লগইন; কখনো লগইন না করলে `null`                            |
| `role`            | string                   | এই ব্যবসায় রোলের key: `owner`, `manager`, `accountant`, `salesman` |

পাসওয়ার্ড, hash বা লকের তথ্য কখনো আসে না। মোট পাতা = `Math.ceil(total / pageSize)`।

**platform owner কি তালিকায় আসেন?** না। platform owner (`isPlatformOwner: true`) সব ব্যবসায় এমনিই ঢোকেন, তাঁর কোনো ব্যবসায় সদস্যপদের সারি থাকে না, আর এই API দিয়ে তাঁকে কোনো ব্যবসায় যোগ বা বদল করা যায় না। তাই তালিকায় শুধু এই ব্যবসার সদস্যরা আসেন। Settings পেজে platform owner-কে দেখাতে চাইলে `GET /auth/me`-এর `user` থেকে নিজেকে আলাদা করে দেখান।

**ইউজারকে `owner` রোল দেওয়া যায় কি?** হ্যাঁ। platform owner কোনো ইউজারকে এক বা একাধিক ব্যবসায় ব্যবসা-স্তরের `owner` রোল দিতে পারেন (তৈরির সময় `roleKey: "owner"`, অথবা `access`/`role` endpoint দিয়ে)। সেই ইউজার ওই ব্যবসায় সব অনুমতি পান **শুধু owner-only গুলো ছাড়া** (কমিশন, লাভ, Settings বদল, ইউজার ও রোল ব্যবস্থাপনা, audit)। তাই তিনি Settings API ব্যবহার করতে বা অন্যকে রোল দিতে পারেন না। কাউকে platform owner বানানো শুধু কমান্ড-লাইনে (`npm run admin:create`), API দিয়ে নয়।

### `POST users/lookup`: বিদ্যমান ইউজার খোঁজা

কেউ আগে থেকেই অন্য ব্যবসায় কাজ করেন (একই ইমেইল বা ফোন), তাঁকে এই ব্যবসায় যোগ করার আগে খোঁজার জন্য। শুধু platform owner (`users.manage`)। ইমেইল বা ফোন body-তে যায় (URL-এ নয়), যাতে সার্ভারের লগে না থাকে।

Request:

```json
{ "identifier": "manager@example.com" }
```

ইমেইলের বড়-ছোট হাতের অক্ষর ধরা হয় না; ফোন `01712345678` বা `+8801712345678` দুভাবেই চলে।

Response 200:

```json
{
  "id": "01a1e86e-9e22-720b-bd46-0235039e175b",
  "name": "Rahim Uddin",
  "isActive": true,
  "isPlatformOwner": false,
  "hasAccess": false,
  "role": null
}
```

| ফিল্ড        | মানে                                                                  |
| ----------- | --------------------------------------------------------------------- |
| `hasAccess` | এই ব্যবসায় আগে থেকে ঢুকতে পারেন কি না (platform owner হলে সবসময় `true`) |
| `role`      | এই ব্যবসায় বর্তমান রোলের key; সদস্য না হলে বা platform owner হলে `null`  |

উত্তরে ইমেইল, ফোন বা অন্য কোন কোন ব্যবসায় আছেন, তা থাকে না। পরের ধাপ: `hasAccess: false` হলে `POST users/:id/access` দিয়ে রোলসহ যোগ করুন; `isPlatformOwner: true` হলে কিছু করার নেই।

- না মিললে (বা identifier ইমেইল/ফোন না হলে) **404** `User not found`; খালি হলে 400।
- **Rate limit:** প্রতি ইউজার প্রতি মিনিটে ২০টা খোঁজ; বেশি হলে **429** (`Retry-After` header দেখুন)।
- প্রতিটা খোঁজ audit log-এ যায় (কে, কোন ব্যবসায়, ইমেইল নাকি ফোন দিয়ে, পাওয়া গেল কি না); খোঁজার ইমেইল বা ফোন লগে রাখা হয় না।

### `POST users`: ইউজার তৈরি ও রোল বরাদ্দ

`email` বা `phone` অন্তত একটা লাগবে (দুটোও দেওয়া যায়)। phone আন্তর্জাতিক রূপে (`+880...`) জমা হয়। পাসওয়ার্ডের নিয়ম অংশ ৭-এ।

Request:

```json
{
  "name": "Rahim Uddin",
  "email": "manager@example.com",
  "phone": "01712345678",
  "password": "<password>",
  "roleKey": "manager"
}
```

Response **201**:

```json
{ "id": "01a1e86e-9e22-720b-bd46-0235039e175b", "role": "manager" }
```

ত্রুটি: একই email বা phone আগে থেকে থাকলে 409 `USER_ALREADY_EXISTS`। এই উত্তরে বিদ্যমান ইউজারের id **থাকে না**; id পেতে `POST users/lookup` দিয়ে খুঁজুন, তারপর `access` endpoint দিয়ে যোগ করুন; অজানা রোল 400 `ROLE_NOT_FOUND` (`roleKey`); email ও phone কোনোটাই না থাকলে 400 `EMAIL_OR_PHONE_REQUIRED`; ভুল ফোন 400 `PHONE_INVALID` (`phone`)।

### `POST users/:userId/access`: বিদ্যমান ইউজারকে এই ব্যবসায় যোগ

যেমন Akij-এর একজন হিসাবরক্ষককে BSRM-এও দেওয়া। আগে থেকে থাকলে রোল বদলায়।

Request: `{ "roleKey": "accountant" }` → Response 200: `{ "id": "<userId>", "role": "accountant" }`

### `PATCH users/:userId/role`: রোল বদল

Request: `{ "roleKey": "salesman" }` → Response 200: `{ "id": "<userId>", "role": "salesman" }`

### `DELETE users/:userId/access`: এই ব্যবসা থেকে সরানো

ইউজার মোছা হয় না, শুধু এই ব্যবসায় আর ঢুকতে পারেন না (সঙ্গে সঙ্গে)। Response: **204**।

### `PATCH users/:userId/status`: সক্রিয় বা নিষ্ক্রিয়

Request: `{ "isActive": false, "password": "<আপনার নিজের পাসওয়ার্ড>" }` → Response: **204**। নিষ্ক্রিয় করলে ইউজার **সব ব্যবসা** থেকে সঙ্গে সঙ্গে লগআউট হন এবং লগইন করতে পারেন না। নিজেকে নিষ্ক্রিয় করা যায় না (400)।

**বদল ২০২৭-০১-০২:** নিষ্ক্রিয় করতে (`isActive: false`) **যিনি করছেন তাঁর নিজের পাসওয়ার্ড** `password`-এ দিতে হয়; না দিলে 400 `PASSWORD_REQUIRED` (`password`), ভুল হলে 400 `PASSWORD_INVALID` (`password`); ১৫ মিনিটে ৫ বার ভুল হলে ১৫ মিনিট 429 `RATE_LIMITED`। আবার সক্রিয় করতে (`isActive: true`) পাসওয়ার্ড লাগে না। কারণ: লম্বা সময় লগইন থাকা ডিভাইসে কেউ বসে অন্যকে বন্ধ করে দিতে না পারে।

### `POST users/:userId/reset-password`: নতুন পাসওয়ার্ড বসানো

Request: `{ "newPassword": "<new password>", "password": "<আপনার নিজের পাসওয়ার্ড>" }` → Response: **204**। ইউজারের সব সেশন শেষ হয়, আর লক থাকলে খুলে যায়। নতুন পাসওয়ার্ড ইউজারকে নিরাপদ পথে জানান।

**বদল ২০২৭-০১-০২:** `password` (যিনি রিসেট করছেন তাঁর নিজের পাসওয়ার্ড) **বাধ্যতামূলক**: না দিলে 400 `PASSWORD_REQUIRED` (`password`), ভুল হলে 400 `PASSWORD_INVALID` (`password`), বারবার ভুলে 429। নতুন পাসওয়ার্ডের নিয়ম আগে যাচাই হয় (`PASSWORD_TOO_SHORT` ইত্যাদি, `newPassword`)।

### `GET settings/letterhead` ও `PUT settings/letterhead`: ছাপার লেটারহেড

প্রতিটা ব্যবসা নিজের ইনভয়েস, ভাউচার ও রিপোর্টের মাথায় যা ছাপে — তার কাগজের প্যাডে যেমন লেখা আছে, হুবহু তেমন। **প্রতি ব্যবসায় আলাদা**: জেসান এন্টারপ্রাইজের ইনভয়েসে জেসানের মাথা, পিআর ট্রেডের ইনভয়েসে পিআর ট্রেডের।

- **`GET settings/letterhead`** — ব্যবসার **যেকোনো সদস্য** পড়তে পারেন (বিক্রয়কর্মী ডেলিভারি স্লিপ ছাপেন, স্লিপে মাথা থাকে)। কিছু বসানো না থাকলে সব ঘর `null`, `phones` খালি; frontend তখন শুধু ব্যবসার নিজের নাম ছাপে।
- **`PUT settings/letterhead`** (`settings.manage`, owner-only) — **পুরো মাথা বদলে বসায়**: body-তে যে ঘর নেই সেটা মুছে যায়, তাই যা ফর্মে দেখা গেছে ঠিক তাই ছাপে। `null` বা `""` পাঠালে ঘর খালি হয়; আগে-পরের ফাঁকা জায়গা কেটে নেওয়া হয়; খালি ফোন বাদ যায়। বদল `audit_logs`-এ (`letterhead.updated`, ঘরভিত্তিক আগের/পরের মান)।

মান ব্যবসার `config` JSONB-র `letterhead`-এ থাকে, তাই নতুন লাইন যোগ করতে migration লাগে না।

| ঘর                                | ধরন            | সর্বোচ্চ                     | পাডে যা                                  |
| --------------------------------- | -------------- | -------------------------- | ---------------------------------------- |
| `tradeNameEn` / `tradeNameBn`     | string \| null | ১৬০                        | ব্যবসার ছাপার নাম (`M/S …`)               |
| `proprietorEn` / `proprietorBn`   | string \| null | ১৬০                        | `Proprietor: …`                          |
| `taglineEn` / `taglineBn`         | string \| null | ১৬০                        | কী কারবার (`All Kind of Rod WholeSaler`) |
| `distributorEn` / `distributorBn` | string \| null | ১৬০                        | `Exclusive Distributor: …`               |
| `addressEn` / `addressBn`         | string \| null | ২০০                        | ঠিকানা এক লাইনে                          |
| `phones`                          | string[]       | সর্বোচ্চ ৫টা, প্রতিটা ৩২ অক্ষর | মোবাইল নম্বর, যে ক্রমে ছাপবে               |

**`GET` উদাহরণ (বসানো আছে):**

```json
{
  "tradeNameEn": "M/S Example Enterprise",
  "tradeNameBn": "এম/এস এক্সাম্পল এন্টারপ্রাইজ",
  "proprietorEn": "A. Proprietor",
  "proprietorBn": "এ. স্বত্বাধিকারী",
  "taglineEn": "All Kind of Rod WholeSaler",
  "taglineBn": "সব ধরনের রডের পাইকারি বিক্রেতা",
  "distributorEn": "Exclusive Distributor: Example Cement Co. LTD.",
  "distributorBn": "এক্সক্লুসিভ ডিস্ট্রিবিউটর: এক্সাম্পল সিমেন্ট কোং লিঃ",
  "addressEn": "1/1, Example Ferry Ghat, Example Town",
  "addressBn": "১/১, এক্সাম্পল ফেরিঘাট, এক্সাম্পল টাউন",
  "phones": ["01700000000", "01800000000", "01900000000"]
}
```

`PUT`-এর body একই রূপ; সাড়া 200-এ সদ্য সংরক্ষিত মাথা।

**ত্রুটি:** লাইন সীমার বেশি লম্বা, `phones` পাঁচটার বেশি, বা ঘরের ধরন ভুল হলে 400 (`VALIDATION_FAILED`, `errors[]`-এ ঘরভিত্তিক বার্তা)। `settings.manage` না থাকলে `PUT`-এ 403 `ACCESS_DENIED`; ব্যবসার সদস্য না হলে দুটোতেই 403।

### ইউজার-সংক্রান্ত সাধারণ ত্রুটি

- `:userId` UUID না হলে 400 `Validation failed (uuid is expected)`।
- ইউজার নেই, বা এই ব্যবসার সদস্য নন → 404 `User not found`।
- লক্ষ্য ইউজার platform owner হলে → 400 `Platform owner accounts cannot be changed here` (platform owner শুধু কমান্ড-লাইনে পরিচালিত)।

---

## ৯. মাস্টার ডেটা (dealership)

ক্যাটাগরি, পণ্য, গ্রাহক ও সরবরাহকারী। সব পথ `/api/v1/b/:businessSlug/...`; প্রতিটা ব্যবসার ডেটা সম্পূর্ণ আলাদা (একই নাম বা ফোন অন্য ব্যবসায় থাকতে পারে)। **কিছুই মোছা যায় না**, শুধু নিষ্ক্রিয় (`isActive: false`)।

### সাধারণ নিয়ম

- **তালিকার query:** `page` (১ থেকে), `search` (সর্বোচ্চ ১০০ অক্ষর), `active` = `true` (ডিফল্ট) | `false` | `all`। পণ্যে বাড়তি `categoryId`। ক্যাটাগরির তালিকা ছোট, তাই পাতা নেই।
- **অনুসন্ধান:** অংশ মিললেই হয়, বড়-ছোট হাতের অক্ষর ধরা হয় না। পণ্য: ইংরেজি নাম, বাংলা নাম, কোড। গ্রাহক: ইংরেজি নাম, বাংলা নাম, ফোন, কোড। ফোন `01712...` লিখলেও `+8801712...`-তে মেলে।
- **সাজানো (বদল ২০২৬-১২-২৫):** শেষে যোগ করাটা সবার আগে। ফর্মের বাছাই-তালিকার জন্য `?sort=name`: ইংরেজি নাম অনুযায়ী (ক্যাটাগরি ও area `sortOrder`, তারপর নাম; সরবরাহকারীতে প্রিন্সিপাল আগে)। `sort` চলে `products`, `customers`, `suppliers`, `product-categories`, `customer-areas`, `expense-categories` ও `investors`-এ; মান `newest` (ডিফল্ট) | `name`। **সরবরাহকারীতে (নতুন ২০২৬-১২-২৬)** `sort=balance` অতিরিক্ত: বর্তমান বাকি সবচেয়ে বেশি যার, সে আগে — "ট্রেড ক্রেডিট" তালিকার জন্য।
- **সরবরাহকারীর ফিল্টার (নতুন ২০২৬-১২-২৬):** `hasDue=true` রাখে শুধু যাদের `currentBalance > 0` (এই মুহূর্তে বাকি আছে); `hasDue=false` রাখে শুধু যারা `currentBalance <= 0` (অগ্রিম দেওয়া বা শূন্য); দিলেই না বা `hasDue=all` — সবাই। `?active=` ও `?search=`-এর সঙ্গে স্বাভাবিকভাবে মেলে। `?sort=balance`-এর সঙ্গে ব্যবহার হয় Capital পেজের "ক্রেডিট দেওয়া সরবরাহকারী" তালিকায়।
- **গ্রাহকের তালিকার সাজানো (area, ২০২৬-১২-২৫):** `GET customers`-এ `sort`-এর ডিফল্ট `area`: area-র `sortOrder` অনুযায়ী দল (যে area আগে, তার গ্রাহক আগে), area-হীন গ্রাহক শেষে, একই area-র ভেতরে নতুনটা আগে। `sort=newest` বা `sort=name` দিলে area-দল উপেক্ষা করে। **`sort=balance` (নতুন ২০২৬-১২-২৯):** বর্তমান বাকি সবচেয়ে বেশি যার, সে আগে (সমান হলে id); শুধু `customer.due.view` থাকলে, না থাকলে 403। `?areaId=<id>` দিলে শুধু ওই area-র গ্রাহক।
- **সব তালিকায় একই নিয়ম (২০২৬-১২-২৫):** অর্ডার, ডেলিভারি, আদায়, কেনা, সরবরাহকারী পেমেন্ট, খরচ, কমিশন, পুঁজি, টাকা সরানো, ঋণ, স্টক, ইউজার ও ব্যাংক অ্যাকাউন্টও এন্ট্রির ক্রমে, শেষেরটা আগে; পুরনো তারিখের এন্ট্রি আজ দিলেও উপরে। ব্যতিক্রম: ছাপার তালিকা (`all=true`), স্টেটমেন্ট, খাতা, ক্যাশ বই, রিপোর্ট ও FIFO ব্যাচ তারিখের ক্রমেই।
- **কোড:** স্বয়ংক্রিয়, বদলানো যায় না: পণ্য `P-0001`, গ্রাহক `C-00001`, সরবরাহকারী `S-001` (prefix ব্যবসার settings থেকে, যেমন অন্য ব্যবসায় `R-0001`)। একসাথে অনেক তৈরি হলেও কখনো ডুপ্লিকেট হয় না।
- **সংবেদনশীল সংশোধন:** তৈরির পরে শুরুর বাকি, ক্রেডিট সীমা বদলানো আর নিষ্ক্রিয়/সক্রিয় করা শুধু মালিক-স্তরের (platform owner ও `owner` রোল; অনুমতি `product.deactivate`, `customer.balance.edit`, `customer.deactivate`)। পণ্যে কোনো দাম হাতে বসানো বা বদলানো যায় না। এতে body-তে `reason` (৩-৫০০ অক্ষর) বাধ্যতামূলক, আর audit log-এ আগের ও পরের মান লেখা হয়। নাম, ঠিকানা, ফোন, ক্যাটাগরির বদল `product.manage` / `customer.manage` দিয়েই চলে। ম্যানেজার সংবেদনশীল বদলের জন্য "সংশোধনের অনুরোধ" পাঠান (অংশ ১২)।
- **PATCH:** শুধু যা বদলাবেন সেটা পাঠান। আগের মানের সমান মান পাঠালে সেটা বদল ধরা হয় না (অনুমতিও লাগে না)। কিছুই না বদলালে 400 `Nothing to change`।
- **লুকানো ফিল্ড:** শেষ কেনা-দাম ও তারিখ (`lastPurchasePrice`, `lastPurchasedAt`) `product.cost.view` ছাড়া, আর গ্রাহকের `openingBalance`, `currentBalance`, `creditLimit` `customer.due.view` ছাড়া response-এ থাকেই না। অনুমতি ছাড়া এগুলো পাঠালে 403।

### `GET product-units`

ব্যবসা কোন এককে বেচে (settings থেকে)। পণ্যের ফর্মের ড্রপডাউনের জন্য।

```json
{
  "defaultUnitKey": "bag",
  "items": [{ "key": "bag", "nameEn": "Bag", "nameBn": "বস্তা", "decimals": 0 }]
}
```

`decimals`: পরিমাণে কত দশমিক চলে (বস্তায় ০ = পূর্ণ সংখ্যা)।

### ক্যাটাগরি

`GET product-categories?active=true`:

```json
{
  "items": [
    {
      "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb44",
      "nameEn": "OPC",
      "nameBn": "ওপিসি",
      "sortOrder": 1,
      "isActive": true,
      "createdAt": "2026-11-17T08:38:04.236Z",
      "updatedAt": "2026-11-17T08:38:04.236Z"
    }
  ]
}
```

`POST product-categories` → 201, একই রূপের একটা ক্যাটাগরি:

```json
{ "nameEn": "Special", "nameBn": "বিশেষ", "sortOrder": 3 }
```

`PATCH product-categories/:id`: `nameEn`, `nameBn`, `sortOrder`; নিষ্ক্রিয় করতে `{ "isActive": false, "reason": "..." }`। একই নাম (বড়-ছোট হাতের অক্ষর নির্বিশেষে) থাকলে 409 `A category with this name already exists`।

### গ্রাহকের area (এলাকা)

ক্যাটাগরির মতোই সাজানো তালিকা; গ্রাহকের area এখান থেকে বাছা হয়। `sortOrder` গ্রাহকের তালিকায় কোন area আগে দেখাবে তা ঠিক করে। area এখন territory ব্যবস্থার একটা স্তর (নিচে "Territory"): প্রতিটা area-র ঐচ্ছিক `territoryId` (নতুন ২০২৬-১২-২৯), `?territoryId=` দিলে শুধু সেই territory-র area।

`GET customer-areas?active=true&sort=name` (ফর্মের জন্য `sort=name`: `sortOrder` তারপর নাম):

```json
{
  "items": [
    {
      "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb55",
      "territoryId": "01a1e8a7-f6d0-7858-ba94-86452eb3eb60",
      "nameEn": "Kuliarchar",
      "nameBn": "কুলিয়ারচর",
      "sortOrder": 10,
      "isActive": true,
      "createdAt": "2026-12-25T08:38:04.236Z",
      "updatedAt": "2026-12-25T08:38:04.236Z"
    }
  ]
}
```

`POST customer-areas` (`territory.manage`, ডিফল্টে ম্যানেজার; **বদল ২০২৬-১২-২৯:** আগে `customer.manage`, বিক্রয়কর্মী আর area যোগ করেন না) → 201, একই রূপের একটা area। `territoryId` ঐচ্ছিক, ওই ব্যবসার সক্রিয় territory হতে হবে (নইলে 400 `TERRITORY_NOT_FOUND_OR_INACTIVE`, `territoryId`):

```json
{
  "nameEn": "Bhairab",
  "nameBn": "ভৈরব",
  "sortOrder": 20,
  "territoryId": "01a1e8a7-f6d0-7858-ba94-86452eb3eb60"
}
```

`PATCH customer-areas/:id` (`territory.manage`): `nameEn`, `nameBn`, `sortOrder`, `territoryId` (`null` দিলে territory থেকে বের হয়; area সরালে তার গ্রাহকেরাও নতুন territory-তে দেখায়); নিষ্ক্রিয় করতে `{ "isActive": false, "reason": "..." }` (`customer.deactivate`, মালিক-স্তর)। একই নাম (বড়-ছোট হাতের অক্ষর নির্বিশেষে) থাকলে 409 `AREA_NAME_DUPLICATE` (`nameEn`)।

### Territory: Zone → Territory → Area → Route → Market (নতুন ২০২৬-১২-২৯)

পাঁচ স্তরের এলাকা-ব্যবস্থা; প্রতিটা স্তর ক্যাটাগরির মতো ছোট, ব্যবসার নিজের তালিকা (নাম বাংলা-ইংরেজি, `sortOrder`, সক্রিয়/নিষ্ক্রিয়; মোছা নেই)।

- **Zone** (যেমন কিশোরগঞ্জ): সবার উপরে, ঐচ্ছিক।
- **Territory**: `zoneId` ঐচ্ছিক — zone ছাড়াও territory থাকে। zone-এ একটাই territory হলে zone বানানোর সময় `alsoTerritory: true` দিলে একই নামের territory সেই zone-এর ভেতরে একই transaction-এ তৈরি হয়।
- **Area**: আগের `customer-areas` (উপরে), `territoryId` ঐচ্ছিক।
- **Route**: সবসময় একটা area-র ভেতরে (`areaId` বাধ্যতামূলক)।
- **Market**: সবসময় একটা route-এর উপর (`routeId` বাধ্যতামূলক)।
- নাম unique (ছোট-বড় হাতের অক্ষর নির্বিশেষে): zone ও territory ব্যবসায়, route তার area-র ভেতরে, market তার route-এর উপর।
- অনুমতি: পড়া `territory.view` (ডিফল্টে ম্যানেজার, বিক্রয়কর্মী, হিসাবরক্ষক); যোগ ও বদল `territory.manage` (ডিফল্টে ম্যানেজার); নিষ্ক্রিয় বা আবার সক্রিয় `customer.deactivate` + `reason` (মালিক-স্তর)।
- গ্রাহক থাকে area, route ও market-এ (নিচে "গ্রাহক"); territory ও zone আসে area থেকে, তাই area অন্য territory-তে সরালে বা territory অন্য zone-এ সরালে গ্রাহকেরাও সঙ্গে যায়। route বা market অন্য area/route-এ সরানো যায় শুধু যতক্ষণ কোনো গ্রাহক সেখানে নেই (409 `SALES_ROUTE_ALREADY_USED` / `MARKET_ALREADY_USED`)।

`GET territory?active=true|false|all` (ডিফল্ট `true`): পুরো গাছ, প্রতিটা স্তর আলাদা সমতল তালিকায়, `sortOrder` তারপর নাম অনুযায়ী (তালিকা ছোট, তাই পাতা নেই)। `customerCount` = সক্রিয় গ্রাহক: area, route ও market-এ সরাসরি সেখানে থাকা গ্রাহক; territory-তে তার area-গুলোর যোগফল, zone-এ তার territory-গুলোর যোগফল (নিষ্ক্রিয় area-র গ্রাহকসহ)। `customersWithoutArea` = area ছাড়া সক্রিয় গ্রাহক।

```json
{
  "zones": [
    {
      "id": "…z1",
      "nameEn": "Kishoreganj",
      "nameBn": "কিশোরগঞ্জ",
      "sortOrder": 0,
      "isActive": true,
      "customerCount": 42,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "territories": [
    {
      "id": "…t1",
      "zoneId": "…z1",
      "nameEn": "Bhairab-Kuliarchar",
      "nameBn": "ভৈরব-কুলিয়ারচর",
      "sortOrder": 0,
      "isActive": true,
      "customerCount": 42,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "areas": [
    {
      "id": "…a1",
      "territoryId": "…t1",
      "nameEn": "Bhairab",
      "nameBn": "ভৈরব",
      "sortOrder": 10,
      "isActive": true,
      "customerCount": 30,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "routes": [
    {
      "id": "…r1",
      "areaId": "…a1",
      "nameEn": "Station Road",
      "nameBn": "স্টেশন রোড",
      "sortOrder": 0,
      "isActive": true,
      "customerCount": 12,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "markets": [
    {
      "id": "…m1",
      "routeId": "…r1",
      "nameEn": "Chawk Bazar",
      "nameBn": "চকবাজার",
      "sortOrder": 0,
      "isActive": true,
      "customerCount": 5,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "customersWithoutArea": 3
}
```

`POST zones` → 201: zone, সঙ্গে `territory` (`alsoTerritory` দিলে তৈরি হওয়া territory, নইলে `null`)। territory-র নাম আগে থেকে থাকলে 409 `TERRITORY_NAME_DUPLICATE` এবং zone-ও তৈরি হয় না।

```json
{ "nameEn": "Kishoreganj", "nameBn": "কিশোরগঞ্জ", "sortOrder": 0, "alsoTerritory": true }
```

`POST territories` `{ nameEn, nameBn, sortOrder?, zoneId? }`; `POST routes` `{ nameEn, nameBn, sortOrder?, areaId }`; `POST markets` `{ nameEn, nameBn, sortOrder?, routeId }` → 201, তালিকার একই রূপ (`customerCount` ছাড়া)।

`PATCH zones/:id`, `territories/:id` (+ `zoneId`, `null` = zone থেকে বের), `routes/:id` (+ `areaId`), `markets/:id` (+ `routeId`): `nameEn`, `nameBn`, `sortOrder`; নিষ্ক্রিয় করতে `{ "isActive": false, "reason": "..." }`। কিছু না বদলালে 400 `NOTHING_TO_CHANGE`। নতুন উপরের স্তর ওই ব্যবসার ও সক্রিয় হতে হবে। নিষ্ক্রিয় স্তর নতুন করে বাছা যায় না, তবে যেসব গ্রাহক আগে থেকে সেখানে, তারা থাকে।

ত্রুটি: 409 `ZONE_NAME_DUPLICATE` / `TERRITORY_NAME_DUPLICATE` / `SALES_ROUTE_NAME_DUPLICATE` / `MARKET_NAME_DUPLICATE` (`nameEn`); 400 `ZONE_NOT_FOUND_OR_INACTIVE` (`zoneId`), `TERRITORY_NOT_FOUND_OR_INACTIVE` (`territoryId`), `AREA_NOT_FOUND_OR_INACTIVE` (`areaId`), `SALES_ROUTE_NOT_FOUND_OR_INACTIVE` (`routeId`); 409 `SALES_ROUTE_ALREADY_USED` (`areaId`), `MARKET_ALREADY_USED` (`routeId`); 404 `ZONE_NOT_FOUND` / `TERRITORY_NOT_FOUND` / `SALES_ROUTE_NOT_FOUND` / `MARKET_NOT_FOUND` (অন্য ব্যবসার id-তেও একই)। route-এর code-এ `SALES_ROUTE` কারণ `ROUTE_NOT_FOUND` আগে থেকেই "এমন API পথ নেই" অর্থে প্রকাশিত।

### বিক্রয়কর্মী (SR) ও তাঁর এলাকা (নতুন ২০২৬-১২-২৯, phase 2)

একজন বিক্রয়কর্মীকে (role `salesman`) এক বা একাধিক area বা territory-র দায়িত্ব দেওয়া যায়। territory দিলে তার সব area তাঁর, তবে ওই territory-র কোনো area আলাদা করে অন্য কাউকে দিলে সেই area তাঁর (area-র নিজের দায়িত্ব territory-র চেয়ে আগে)। একটা area বা territory-তে একসময়ে একজনই। দায়িত্ব শুরু ও শেষ হয় ব্যবসার "আজ"-এর তারিখে; পুরনো দায়িত্ব মোছে না, ইতিহাসে থাকে।

**কে কী দেখে (territory scope):** `territory.all` (ডিফল্টে ম্যানেজার ও হিসাবরক্ষক; মালিক-স্তর সবসময়) থাকলে সব গ্রাহক। না থাকলে (ডিফল্টে বিক্রয়কর্মী) শুধু নিজের এলাকার গ্রাহক; কোনো দায়িত্ব না থাকলে **কোনো গ্রাহকই নয়**, area ছাড়া গ্রাহকও নয়। এর প্রভাব:

- `GET customers` শুধু নিজের এলাকার; `GET customers/:id`, `customers/:id/ledger`, `reports/customers/:id`, `PATCH customers/:id` এলাকার বাইরের গ্রাহকে 404 `CUSTOMER_NOT_FOUND` (না-থাকা গ্রাহকের মতো)।
- `POST customers`: `areaId` বাধ্যতামূলক (নইলে 400 `AREA_ID_REQUIRED`, `areaId`) এবং নিজের এলাকার হতে হবে (নইলে 400 `AREA_NOT_FOUND_OR_INACTIVE`)। `PATCH`-এ area বদলালেও একই; `areaId: null` 400 `AREA_ID_REQUIRED`।
- `POST orders`: এলাকার বাইরের গ্রাহক 400 `CUSTOMER_NOT_FOUND_OR_INACTIVE` (`customerId`)। `POST collections`: 404 `CUSTOMER_NOT_FOUND` (`customerId`)। `POST deliveries`: বাইরের গ্রাহকের অর্ডার 404 `ORDER_NOT_FOUND` (`orderId`)।
- গ্রাহকের সংশোধন-অনুরোধ (`entityType: "customer"`): বাইরের গ্রাহক 404 `RECORD_NOT_FOUND`।
- `GET territory`: গ্রাহকের সংখ্যা শুধু নিজের এলাকার; `customersWithoutArea` 0।

**বিক্রয়কর্মীর ডিফল্ট অনুমতিতে যোগ (বদল ২০২৬-১২-২৯):** `delivery.create`, `collection.create`, `customer.due.view` (নিজের গ্রাহকের বাকি দেখা; ফলে গ্রাহক তৈরির সময় প্রারম্ভিক বাকি দেওয়াও যায়)। আগে থেকে চলা ব্যবসায় migration এগুলো যোগ করে (`audit_logs`-এ `role_permissions.updated`); মালিক রোলের ছকে সরাতে পারেন। নতুন অনুমতি: `sr.assign` (দায়িত্ব দেওয়া ও শেষ করা; ডিফল্টে ম্যানেজার), `territory.all` (সব এলাকা; ডিফল্টে ম্যানেজার, হিসাবরক্ষক)।

`GET territory-scope` (`customer.view`) → 200, ফর্মে area বাছাইয়ের জন্য: `all: true` হলে `areaIds` খালি (সব area), নইলে নিজের area-গুলো।

```json
{ "all": false, "areaIds": ["0196f3a0-0000-7000-8000-000000000001"] }
```

`GET sr-assignments/salesmen` (`sr.assign`) → 200, দায়িত্ব দেওয়ার মতো সক্রিয় বিক্রয়কর্মী, নামের ক্রমে: `{ "items": [{ "id": "…", "name": "Karim" }] }`।

`GET sr-assignments?status=open|ended|all&userId=&areaId=&territoryId=&page=` (`territory.view`; ডিফল্ট `open`) → 200, প্রতি পাতায় ১০, শেষেরটা আগে:

```json
{
  "items": [
    {
      "id": "…",
      "user": { "id": "…", "name": "Karim" },
      "area": null,
      "territory": { "id": "…", "nameEn": "Bhairab Territory", "nameBn": "ভৈরব টেরিটরি" },
      "startsOn": "2026-12-29",
      "endsOn": null,
      "endReason": null,
      "createdAt": "2026-12-29T08:00:00.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 10
}
```

`POST sr-assignments` (`sr.assign`) `{ userId, areaId? , territoryId?, replace? }` → 201, উপরের একটা item। `areaId` ও `territoryId`-এর ঠিক একটা দিতে হবে (নইলে 400 `SR_TARGET_INVALID`)। অন্য কারো দায়িত্বে থাকলে 409 `AREA_ALREADY_ASSIGNED` (`areaId`) / `TERRITORY_ALREADY_ASSIGNED` (`territoryId`); `replace: true` দিলে আগের জনের দায়িত্ব আজ শেষ হয় (`endReason: "Handed over"`) ও নতুনজনের শুরু, একই transaction-এ। একই জন আগে থেকেই থাকলে 409 `SR_ASSIGNMENT_DUPLICATE` (`userId`)। বিক্রয়কর্মী নন, নিষ্ক্রিয়, বা এই ব্যবসার নন: 400 `SR_NOT_FOUND_OR_INACTIVE` (`userId`); area বা territory নেই বা নিষ্ক্রিয়: 400 `AREA_NOT_FOUND_OR_INACTIVE` / `TERRITORY_NOT_FOUND_OR_INACTIVE`।

`POST sr-assignments/:id/end` (`sr.assign`) `{ reason? }` (৩–৫০০ অক্ষর) → 200, শেষ হওয়া item। নেই বা অন্য ব্যবসার: 404 `SR_ASSIGNMENT_NOT_FOUND`; আগেই শেষ: 409 `SR_ASSIGNMENT_ALREADY_ENDED`। দায়িত্ব দেওয়া ও শেষ `audit_logs`-এ (`sr_assignment.created` / `sr_assignment.ended`)।

**উত্তরে SR:** `GET territory`-র প্রতিটা territory ও area-তে `sr` (`{ id, name, assignmentId }` বা `null`, ওই স্তরের নিজের দায়িত্ব); গ্রাহকের উত্তরে `sr` (`{ id, name }` বা `null`: area-র নিজের, না থাকলে তার territory-র বিক্রয়কর্মী)। `GET customers?srId=` সেই বিক্রয়কর্মীর এলাকার গ্রাহক।

### বিক্রয়কর্মীর মাসিক লক্ষ্য ও কাজ (নতুন ২০২৬-১২-২৯, territory phase 4)

প্রতি বিক্রয়কর্মীর প্রতি মাসে **মূল লক্ষ্য এককে** (`quantities`: কত বস্তা, কত টন; ব্যবসার `product-units`-এর একক, ২০২৬-১২-২৯ থেকে), আর ঐচ্ছিক দুটো টাকার লক্ষ্য: বিক্রি (`salesTarget`) ও আদায় (`collectionTarget`)। আগে বসানো লক্ষ্যের টাকা যেমন ছিল তেমনই থাকে। এককের অর্জন: মাসের সক্রিয় ডেলিভারির সক্রিয় লাইনের পরিমাণ, পণ্যের একক (`unitKey`) অনুযায়ী যোগ। অর্জন জমা রাখা হয় না, প্রতিবার পড়া হয়: মাসের **সক্রিয়** ডেলিভারির মোট (`salesAmount`) ও সক্রিয় আদায়ের মোট (`collectionAmount`, গাড়ি ভাড়ার আদায়সহ), যেগুলো তৈরির সময় তাঁর নামে বসেছিল (phase 3)। বাতিল হলে আর গোনা হয় না; মাস হলো রেকর্ডের তারিখের মাস (ব্যবসার সময়-অঞ্চলে)।

নতুন অনুমতি: `sr.target.manage` (লক্ষ্য বসানো; ডিফল্টে ম্যানেজার), `sr.performance.view` (সবার মাস দেখা; ডিফল্টে ম্যানেজার, হিসাবরক্ষক)।

`GET sr-performance?month=YYYY-MM&page=` (`sr.performance.view`; `month` না দিলে এই মাস) → 200, সক্রিয় বিক্রয়কর্মীরা নামের ক্রমে, প্রতি পাতায় ১০:

```json
{
  "month": "2026-12",
  "items": [
    {
      "user": { "id": "…", "name": "Karim" },
      "target": {
        "quantities": [{ "unitKey": "bag", "quantity": "500" }],
        "salesTarget": "120000.00",
        "collectionTarget": "80000.00",
        "note": null,
        "version": 2,
        "updatedBy": { "id": "…", "name": "Manager" },
        "updatedAt": "2026-12-29T10:00:00.000Z"
      },
      "units": [{ "unitKey": "bag", "target": "500", "delivered": "12", "progress": 2 }],
      "salesAmount": "6000.00",
      "salesProgress": 5,
      "collectionAmount": "1500.00",
      "collectionProgress": 1,
      "customerCount": 3,
      "dueAmount": "5500.00",
      "dueCustomerCount": 1
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 2
}
```

- `target`: ওই মাসে বসানো না থাকলে `null`। `target.quantities` ব্যবসার এককের ক্রমে (লক্ষ্য না থাকলে `[]`); `salesTarget` / `collectionTarget` না দিলে `null`।
- `units`: যে এককে লক্ষ্য আছে **বা** এই মাসে ডেলিভারি হয়েছে, ব্যবসার এককের ক্রমে। `target` (লক্ষ্য না থাকলে `null`), `delivered` (পরিমাণ স্ট্রিং, যেমন `"12"`, `"1.5"`), `progress` (পূর্ণ শতাংশ, নিচের দিকে, ১০০ পার হতে পারে; লক্ষ্য না থাকলে `null`)। কিছুই না থাকলে `[]`।
- `salesProgress` / `collectionProgress`: লক্ষ্যের কত শতাংশ হলো, পূর্ণসংখ্যা (নিচের দিকে; ১০০ পার হতে পারে); লক্ষ্য না থাকলে বা ০ হলে `null`। হিসাব সার্ভারে (Decimal)।
- `customerCount`: যে area-গুলোর দায়িত্বে তিনি **এখন** আছেন (নিজের area, আর নিজের territory-র যে area অন্য কারো নয়), সেখানকার সক্রিয় গ্রাহক।
- `dueAmount` / `dueCustomerCount`: সেই গ্রাহকদের এখনকার পাওনা (শুধু ধনাত্মক ব্যালেন্সের যোগফল; অগ্রিম বাদ) ও কতজন বাকিতে। শুধু `customer.due.view` থাকলে; না থাকলে ঘর দুটোই নেই। কোন গ্রাহকের কত বাকি: `GET customers?srId=`।
- `month` ভুল (`YYYY-MM` নয়): 400 `VALIDATION_FAILED` (`errors[]`-এ `MONTH_INVALID`)।

`GET sr-performance/:userId?month=` (`sr.performance.view`, নতুন ২০২৬-১২-২৯) → 200, `me`-র মতো একটা item ও `month`: একজন বিক্রয়কর্মীর পাতার জন্য। ব্যবসার সদস্য ও রোল বিক্রয়কর্মী হতে হবে (নিষ্ক্রিয় হলেও চলে, যাতে পুরনো জনের পাতা খোলে); অন্য কেউ, অন্য ব্যবসার বা না-থাকা id হলে 404 `SR_NOT_FOUND_OR_INACTIVE`।

`GET sr-performance/me?month=` (যেকোনো সদস্য) → 200, উপরের একটা item ও `month`: নিজের মাস। শুধু বিক্রয়কর্মী রোলের জন্য; অন্যদের 404 `SR_NOT_FOUND_OR_INACTIVE`। `dueAmount` একই নিয়মে (`customer.due.view`)।

`PUT sr-targets` (`sr.target.manage`) `{ userId, month: "YYYY-MM", quantities?: [{ unitKey, quantity }], salesTarget?, collectionTarget?, note? }` → 200, ওই মাসের `GET sr-performance/me`-এর মতো উত্তর (সেই বিক্রয়কর্মীর)। নেই তো তৈরি, আছে তো বদল (`version` বাড়ে)। পুরো লক্ষ্য একসাথে বসে: যা পাঠানো হয়নি (একক বা টাকা) তা আর থাকে না। অন্তত একটা লক্ষ্য লাগে (একক বা টাকা), নইলে 400 `SR_TARGET_REQUIRED`। `quantities` সর্বোচ্চ ২০টা: `unitKey` ব্যবসার একক না হলে 400 `UNIT_UNKNOWN` (`quantities.<n>.unitKey`), একই একক দুবার 400 `UNIT_DUPLICATE` (`quantities.<n>.unitKey`), পরিমাণ শূন্য বা এককের দশমিক নিয়ম ভাঙে (বস্তা পূর্ণসংখ্যা) 400 `QUANTITY_INVALID` (`quantities.<n>.quantity`); পরিমাণ স্ট্রিং না হলে `VALIDATION_FAILED`। টাকা (দিলে) পূর্ণ টাকার স্ট্রিং, ০ বা বেশি, `null` মানে নেই (`SALES_TARGET_INVALID` / `COLLECTION_TARGET_INVALID` `VALIDATION_FAILED`-এর ভেতরে); `note` ≤৫০০ অক্ষর, না দিলে মুছে যায়। `userId` এই ব্যবসার সক্রিয় বিক্রয়কর্মী নন: 400 `SR_NOT_FOUND_OR_INACTIVE` (`userId`)। প্রতিটা বসানো ও বদল `audit_logs`-এ (`sr_target.created` / `sr_target.updated`, বদলে আগের ও পরের মান, এককের লক্ষ্য `quantities: { "<unitKey>": "<পরিমাণ>" }` রূপে)। লক্ষ্য মোছা হয় না; ০ বসানো যায়।

### পণ্য

`GET products?search=opc%2050&page=1`, ম্যানেজারের উত্তর:

```json
{
  "items": [
    {
      "id": "01a1e8a7-f6d8-774d-b0c9-bedc6b889618",
      "code": "P-0001",
      "category": {
        "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb44",
        "nameEn": "OPC",
        "nameBn": "ওপিসি"
      },
      "nameEn": "Sample OPC 50kg",
      "nameBn": "নমুনা ওপিসি ৫০ কেজি",
      "unitKey": "bag",
      "lastPurchasePrice": null,
      "lastPurchasedAt": null,
      "isActive": true,
      "createdAt": "2026-11-17T08:38:04.236Z",
      "updatedAt": "2026-11-17T08:38:04.236Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

বিক্রয়কর্মীর উত্তর একই, শুধু `lastPurchasePrice` আর `lastPurchasedAt` ফিল্ড দুটো **নেই**। `GET products/:id` একটা পণ্য, একই রূপে।

**শেষ কেনা-দাম শুধু-পড়া।** `lastPurchasePrice` (টাকার স্ট্রিং) আর `lastPurchasedAt` (ISO সময়) হলো শেষ বৈধ কেনার দাম ও সময়। কেনা নিশ্চিত হলে একই transaction-এ বসে; কেনা বাতিল বা সংশোধন হলে শেষ বৈধ কেনা থেকে আবার হিসাব হয় (কেনা আসবে Step 5a-তে)। কোনো কেনা না হলে দুটোই `null`; দুটো সবসময় একসাথে থাকে বা একসাথে `null`। তৈরি বা সম্পাদনায় কেনা-দাম নেওয়া হয় না: `purchasePrice` পাঠালে 400 `PURCHASE_PRICE_NOT_ALLOWED`, `lastPurchasePrice` পাঠালে 400 `LAST_PURCHASE_PRICE_NOT_ALLOWED`। কেনার ভুল দাম ঠিক হবে কেনার রেকর্ডের সংশোধনে (`purchase.edit`, অংশ ১২-এর অনুরোধ)।

`POST products` (`unitKey` না দিলে ব্যবসার প্রধান একক):

```json
{
  "categoryId": "01a1e8a7-f6d0-7858-ba94-86452eb3eb44",
  "nameEn": "Sample OPC 40kg",
  "nameBn": "নমুনা ওপিসি ৪০ কেজি"
}
```

→ 201, তৈরি হওয়া পণ্য (`"code": "P-0005"`, `"lastPurchasePrice": null`)।

**পণ্যে বিক্রয়মূল্য নেই।** মালিক প্রতি গ্রাহকের কাছে আলাদা দামে বেচেন; দাম বসবে বিক্রির সময় ইনভয়েসে (Step 5)। `defaultSalePrice` পাঠালে 400 (অচেনা ফিল্ড), আর উত্তরেও এই ফিল্ড আসে না।

`PATCH products/:id`: `nameEn`, `nameBn`, `categoryId`, `unitKey` (`product.manage`); `isActive` (`product.deactivate` + `reason`)। উদাহরণ (মালিক):

```json
{ "isActive": false, "reason": "Akij stopped this product" }
```

ত্রুটি: একই নাম 409 `NAME_EN_DUPLICATE` (`nameEn`); অজানা বা নিষ্ক্রিয় ক্যাটাগরি 400 `CATEGORY_NOT_FOUND_OR_INACTIVE` (`categoryId`); settings-এ নেই এমন একক 400 `UNIT_UNKNOWN` (`unitKey`); কেনা-দাম পাঠালে 400 `PURCHASE_PRICE_NOT_ALLOWED` / `LAST_PURCHASE_PRICE_NOT_ALLOWED`; কারণ ছাড়া দাম বা অবস্থা বদলে 400 `REASON_REQUIRED` (`reason`)।

### গ্রাহক

**সব গ্রাহক মিলিয়ে (KPI কার্ড, নতুন ২০২৬-১২-২৯):** `GET customers/summary` (অনুমতি `customer.view` ও `customer.due.view`, না থাকলে 403)। query তালিকার মতোই `active` (ডিফল্ট `true`), `zoneId`, `territoryId`, `areaId`, `routeId`, `marketId`, `hasArea`, `srId`; `search`, `sort` ও `page` নেয় না। তাই কার্ড দেখায় তালিকার ফিল্টারের সব গ্রাহকের যোগফল, খোঁজা যা-ই হোক। বিক্রয়কর্মী সবসময় শুধু নিজের area-র গ্রাহকের যোগফল পান (অন্যের `srId` দিলে ০)।

```json
{
  "customerCount": 4,
  "due": "1200.00",
  "dueCount": 2,
  "advance": "300.00",
  "advanceCount": 1,
  "creditLimit": "6500.00",
  "creditLimitCount": 3,
  "overLimitCount": 1,
  "overLimitAmount": "500.00"
}
```

- `due` / `dueCount`: ধনাত্মক ব্যালেন্সের যোগফল ও কতজনের বাকি। `advance` / `advanceCount`: অগ্রিম (ঋণাত্মক ব্যালেন্স, ধনাত্মক করে)।
- `creditLimit` / `creditLimitCount`: যাঁদের সীমা আছে তাঁদের সীমার যোগফল ও সংখ্যা (`null` = সীমা নেই, গোনা হয় না)।
- `overLimitCount` / `overLimitAmount`: যাঁদের বাকি নিজের সীমার বেশি, কতজন ও সব মিলিয়ে কত বেশি।
- সব অঙ্ক সার্ভারের (Decimal), টাকা স্ট্রিং।

`GET customers?search=sample%20store%20two`, ম্যানেজার বা হিসাবরক্ষকের উত্তর:

```json
{
  "items": [
    {
      "id": "01a1e8a7-f6e4-7bd2-b880-de1971ef4cf0",
      "code": "C-00002",
      "nameEn": "Sample Store Two",
      "nameBn": "নমুনা স্টোর দুই",
      "phone": "+8801000000002",
      "address": null,
      "area": {
        "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb55",
        "nameEn": "Sample Area",
        "nameBn": "নমুনা এলাকা",
        "sortOrder": 0
      },
      "route": {
        "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb70",
        "nameEn": "Station Road",
        "nameBn": "স্টেশন রোড"
      },
      "market": null,
      "territory": {
        "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb60",
        "nameEn": "Bhairab-Kuliarchar",
        "nameBn": "ভৈরব-কুলিয়ারচর"
      },
      "zone": {
        "id": "01a1e8a7-f6d0-7858-ba94-86452eb3eb50",
        "nameEn": "Kishoreganj",
        "nameBn": "কিশোরগঞ্জ"
      },
      "openingBalance": "12500.00",
      "currentBalance": "12500.00",
      "creditLimit": null,
      "pendingDeliveryQuantity": "0",
      "deliveredAmount": "0.00",
      "collectedAmount": "0.00",
      "isActive": true,
      "createdAt": "2026-11-17T08:38:04.236Z",
      "updatedAt": "2026-11-17T08:38:04.236Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

- বিক্রয়কর্মীর উত্তরে `openingBalance`, `currentBalance`, `creditLimit`, `deliveredAmount`, `collectedAmount` **নেই**; `pendingDeliveryQuantity` (ডেলিভারি বাকি বস্তা) সবাই দেখেন (অংশ ১১)।
- বাকি: ধনাত্মক = গ্রাহক আমাদের কাছে দেনা; **ঋণাত্মক = অগ্রিম** (আমরা তার কাছে দেনা)।
- `currentBalance` সার্ভার নিজে হালনাগাদ রাখে (ডেলিভারি ও আদায়ে, অংশ ১১); সবসময় `openingBalance + deliveredAmount − collectedAmount`। frontend কখনো হিসাব করবে না।
- `creditLimit: null` মানে কোনো সীমা নেই।
- `area`: গ্রাহকের area, `{ id, nameEn, nameBn, sortOrder }` অবজেক্ট, বা area না থাকলে `null`। বসানো হয় `customer-areas`-এর id দিয়ে (`areaId`)।
- **Territory (নতুন ২০২৬-১২-২৯):** `route`, `market` (`{ id, nameEn, nameBn }` বা `null`) গ্রাহকে বসানো; `territory` ও `zone` (একই রূপ বা `null`) area থেকে পড়া, তাই area বা territory সরালে এগুলোও বদলায়।
- **ফিল্টার:** `zoneId`, `territoryId` (ওই zone/territory-র সব area-র গ্রাহক), `areaId`, `routeId`, `marketId`, `hasArea=false` (area ছাড়া গ্রাহক, গুছিয়ে নেওয়ার জন্য) বা `hasArea=true`; একসাথে দিলে সবগুলো মেলে এমন গ্রাহক।

`POST customers` (ফোন বাধ্যতামূলক, ব্যবসায় unique; বিক্রয়কর্মী শুধু নাম-ফোন-ঠিকানা দিয়ে যোগ করতে পারেন; `areaId`, `routeId`, `marketId` ঐচ্ছিক, ওই ব্যবসার সক্রিয় স্তর হতে হবে। সবচেয়ে নিচের স্তরটাই ঠিক করে: `marketId` দিলে তার route ও area নিজে থেকে বসে, `routeId` দিলে তার area। সঙ্গে উপরের স্তর দিলে মিলতে হবে, নইলে 400 `SALES_ROUTE_INVALID` (`routeId`) বা `MARKET_INVALID` (`marketId`)):

```json
{
  "nameEn": "Karim Store",
  "nameBn": "করিম স্টোর",
  "phone": "01000000099",
  "areaId": "01a1e8a7-f6d0-7858-ba94-86452eb3eb55"
}
```

→ 201 (`"code": "C-00006"`, `"phone": "+8801000000099"`)। বাকি ও সীমাসহ (`customer.due.view` লাগে):

```json
{ "nameEn": "Due Shop", "phone": "01700000000", "openingBalance": "12500", "creditLimit": "50000" }
```

`PATCH customers/:id`: `nameEn`, `nameBn`, `phone`, `address` (`customer.manage`; `null` বা `""` দিলে খালি), `areaId` (`null` দিলে area সরে যায়), `routeId`, `marketId` (একই নিয়ম; শুধু উপরের স্তর বদলালে যে route/market আর মেলে না তা নিজে থেকে মুছে যায়; `null` দিলে সেই স্তর ও তার নিচের সব খালি); `openingBalance`, `creditLimit` (`customer.balance.edit` + `reason`; `creditLimit: null` = সীমা তুলে দেওয়া); `isActive` (`customer.deactivate` + `reason`)। শুরুর বাকি বদলালে বর্তমান বাকিও একই পরিমাণ সরে। উদাহরণ (মালিক):

```json
{ "openingBalance": "13000", "creditLimit": "50000", "reason": "opening balance was mistyped" }
```

ত্রুটি: একই ফোন 409 `PHONE_DUPLICATE` (`phone`); ভুল ফোন 400 `PHONE_INVALID` (`phone`); বিক্রয়কর্মী বাকি পাঠালে 403 `ACCESS_DENIED`; অজানা, অন্য ব্যবসার বা নিষ্ক্রিয় area 400 `AREA_NOT_FOUND_OR_INACTIVE` (`areaId`); route বা market-এর একই রকম 400 `SALES_ROUTE_NOT_FOUND_OR_INACTIVE` (`routeId`) / `MARKET_NOT_FOUND_OR_INACTIVE` (`marketId`); না মেলা স্তর 400 `SALES_ROUTE_INVALID` / `MARKET_INVALID`।

### সরবরাহকারী

প্রিন্সিপাল সরবরাহকারী (যেমন Akij Cement) ব্যবসার settings থেকে আসে। এখন সরবরাহকারী সফটওয়্যারেই তৈরি করা যায় (Akij, BSRM, Unique ছাড়াও যতগুলো লাগে): "constant" কোনো তালিকা নয়।

`GET suppliers?search=akij`, ম্যানেজার বা হিসাবরক্ষকের উত্তর:

```json
{
  "items": [
    {
      "id": "01a1e8a7-f5e1-74da-acca-262544b16a00",
      "code": "S-001",
      "nameEn": "Akij Cement",
      "nameBn": "আকিজ সিমেন্ট",
      "phone": null,
      "address": null,
      "isPrincipal": true,
      "openingBalance": "0.00",
      "currentBalance": "0.00",
      "creditLimit": null,
      "purchasedAmount": "394000.00",
      "paidAmount": "394000.00",
      "availableCredit": null,
      "creditUsagePercent": null,
      "isActive": true,
      "createdAt": "2026-11-17T08:38:04.236Z",
      "updatedAt": "2026-11-17T08:38:04.236Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

- অনুমতি: `supplier.view`। `openingBalance`, `currentBalance`, `creditLimit`, `purchasedAmount`, `paidAmount`, `availableCredit`, `creditUsagePercent` শুধু `supplier.due.view` থাকলে; না থাকলে ঘরগুলোই নেই।
- বাকি: ধনাত্মক = আমরা সরবরাহকারীকে দেনা (বাকিতে কেনা); **ঋণাত্মক = অগ্রিম** (সরবরাহকারী আমাদের কাছে দেনা, যেমন advance payment)। `currentBalance = openingBalance + purchasedAmount − paidAmount`, সার্ভার নিজে হালনাগাদ রাখে (কেনা ও supplier payment-এ, নিচে)।
- **সব সরবরাহকারী মিলিয়ে (নতুন ২০২৬-১২-২৪):** `GET suppliers/summary` (অনুমতি `supplier.due.view`, না থাকলে 403), কোনো query নেই:

  ```json
  {
    "supplierCount": 4,
    "due": "56000.00",
    "dueCount": 2,
    "advance": "3000.00",
    "advanceCount": 1,
    "openingBalance": "2000.00",
    "purchasedAmount": "54000.00",
    "paidAmount": "3000.00"
  }
  ```

  নিষ্ক্রিয় সরবরাহকারীও ধরা (দেনা থেকেই যায়)। `due` = যাদের কাছে আমরা দেনা তাদের বাকির যোগফল (`dueCount` জন), `advance` = যাদের অগ্রিম দেওয়া তাদের যোগফল (ধনাত্মক সংখ্যা); একজনের অগ্রিম আরেকজনের বাকি ঢাকে না। সবসময় `openingBalance + purchasedAmount − paidAmount = due − advance`।

- **`creditLimit` বাকিতে কেনা আটকায় (বদলেছে ২০২৬-১২-২৪, আগে শুধু তথ্যের জন্য ছিল):** কেনার বাকি অংশ (`totalAmount − paidAmount`) যোগ হয়ে `currentBalance` সীমার বেশি হলে 409 `SUPPLIER_DUE_TOO_LARGE`; ঠিক সীমা পর্যন্ত চলে। সবার জন্য এক, মালিকও পার হতে পারেন না (আগে সীমা বাড়াতে হয়)। `creditLimit: null` = কোনো সীমা নেই। নগদ (পুরো পরিশোধ) কেনা কখনো আটকায় না, আগে থেকেই সীমার উপরে থাকলেও। সীমা এখনকার বাকির নিচেও নামানো যায়।
- **`availableCredit` ও `creditUsagePercent` (নতুন ২০২৬-১২-২৫):** সরবরাহকারীর উত্তরে দুটো derived ঘর, UI-তে KPI কার্ডের জন্য। `availableCredit = creditLimit − currentBalance` (ব্যবসা ঐ সরবরাহকারীর খাতায় এর বেশি বাকি রাখতে পারবে না); `creditLimit` না থাকলে `null`। `creditUsagePercent = max(0, currentBalance) / creditLimit × 100`, এক দশমিক সোজা স্ট্রিং (যেমন `"35.4"`); `creditLimit` না থাকলে বা `0` হলে `null`, অগ্রিম (`currentBalance ≤ 0`) থাকলে `"0.0"`। অনুমতি `supplier.due.view`; হিসাবের নিয়ম বদলায় না, শুধু দেখানোর সংখ্যা।

`POST suppliers` (অনুমতি `supplier.manage`; নাম বাধ্যতামূলক):

```json
{
  "nameEn": "BSRM Steel",
  "nameBn": "বিএসআরএম স্টিল",
  "phone": "01700000000",
  "creditLimit": "500000"
}
```

→ 201 (`"code": "S-002"`)। `openingBalance`, `creditLimit` দিতে `supplier.due.view` লাগে।

`PATCH suppliers/:id`: `nameEn`, `nameBn`, `phone`, `address` (`supplier.manage`); `openingBalance`, `creditLimit` (`supplier.due.view` + `supplier.balance.edit` + `reason`; `creditLimit: null` = সীমা তুলে দেওয়া); `isActive` (`supplier.deactivate` + `reason`)। শুরুর বাকি বদলালে বর্তমান বাকিও একই পরিমাণ সরে।

`GET suppliers/:id/ledger?from=&to=&page=`: সরবরাহকারীর খাতা (অংশ ১০-এ, কেনা ও supplier payment একসাথে)।

---

## ১০. কেনা ও স্টক

নগদ, বাকি বা আংশিক — যেকোনো সরবরাহকারীর কাছ থেকে কেনা, স্টক আর মাসিক কেনার কাউন্টার। সব পথ `/api/v1/b/:businessSlug/...`-এর নিচে।

### সাধারণ নিয়ম

- **তারিখ** `YYYY-MM-DD`, ব্যবসার নিজের সময়-অঞ্চলে (ডিফল্ট Asia/Dhaka): রাত ১২টার পরে Dhaka-তে নতুন দিন, সার্ভারের ঘড়ি যা-ই বলুক।
- **পরিমাণ** স্ট্রিং, দশমিকের শূন্য বাদ দিয়ে: `"500"`, `"12.5"`। বস্তা পূর্ণসংখ্যা। কত দশমিক চলে তা পণ্যের একক ঠিক করে (`GET product-units`-এর `decimals`)।
- **টাকা** স্ট্রিং, দুই দশমিকে (`"570.00"`)। লাইন-মোট = পরিমাণ × দাম, **পূর্ণ টাকায় half up** রাউন্ড (যেমন `2.5 × 1333 = 3332.5` → `"3333.00"`, `0.005 × 1` → `"0.00"`)। ডাটাবেসের CHECK পূর্ণ টাকা অথবা (২০২৬-১২-০৯-এর আগের লাইনের জন্য) দুই দশমিকের রাউন্ড মানে। কেনা, অর্ডার ও ডেলিভারির লাইনে একই নিয়ম।
- **কেনা-দাম** (লাইনের `unitPrice`, `lineTotal`, কেনার `totalAmount`, স্টকে `lastPurchasePrice` ও `lastPurchasedAt`) শুধু `product.cost.view` থাকলে উত্তরে আসে; না থাকলে ফিল্ডগুলো থাকেই না। বস্তার সংখ্যা সবাই দেখেন।
- **স্টক কখনো শূন্যের নিচে নামে না।** নামাতে চাইলে 409 `STOCK_INSUFFICIENT`, সাথে `details: { productId, available, required }`।
- কিছুই মোছা যায় না: কেনা **বাতিল** (void) হয়। স্টকের প্রতিটা বদল শুধু-যোগ-হয় খাতায় (`movements`) থাকে।

### `POST purchases`: কেনা তৈরি

অনুমতি: `purchase.create` + `product.cost.view` (দাম লিখতে দাম দেখার অনুমতি লাগে)। ঐচ্ছিক header `Idempotency-Key` (অংশ ১২-এর মতো): একই ইউজার একই key আবার পাঠালে নতুন কেনা হয় না, আগেরটা 200-এ ফেরত আসে।

```json
{
  "supplierReference": "AK-CHALLAN-5521",
  "note": "Truck 12",
  "paidAmount": "200000",
  "paymentMethod": "bkash",
  "items": [
    { "productId": "01a1efa4-085a-7532-a66e-540998a1c2b1", "quantity": "500", "unitPrice": "570" },
    { "productId": "01a1efa4-0861-7465-81f3-11c47699ba70", "quantity": "200", "unitPrice": "545" }
  ]
}
```

| ঘর                                     | নিয়ম                                                                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`                                | ১–৫০টা লাইন; একটা পণ্য একবারই; পণ্য সক্রিয় ও এই ব্যবসার                                                                                                             |
| `items[].quantity`                     | শূন্যের বেশি, এককের দশমিক নিয়মে                                                                                                                                   |
| `items[].unitPrice`                    | টাকা, `0` বা বেশি                                                                                                                                               |
| `purchaseDate`                         | ঐচ্ছিক, না দিলে আজ। ভবিষ্যৎ নয়। `purchase.edit` না থাকলে শুধু শেষ ৭ দিন (ব্যবসার Settings: `backdateLimitDays`)                                                      |
| `supplierId`                           | ঐচ্ছিক, না দিলে প্রিন্সিপাল সরবরাহকারী (Akij); সক্রিয় হতে হবে                                                                                                       |
| `note` (৫০০), `supplierReference` (৬৪) | ঐচ্ছিক                                                                                                                                                           |
| `paidAmount`                           | ঐচ্ছিক, না দিলে পুরো `totalAmount` (নগদ কেনা, আগের মতোই)। `"0"` = পুরো বাকি; মাঝের যেকোনো মান = আংশিক নগদ + আংশিক বাকি। মোটের বেশি হলে 400 `PAID_AMOUNT_TOO_LARGE` |
| `paymentMethod`                        | ঐচ্ছিক, না দিলে `"cash"`। `paidAmount` শূন্যের বেশি হলে ব্যবসার `GET supplier-payment-methods`-এর একটা হতে হবে, নইলে 400 `PAYMENT_METHOD_UNKNOWN`                   |

উত্তর 201 (`GET purchases/:id`-এর রূপ):

```json
{
  "id": "01a1efa4-1f90-77eb-ae86-9f04b328a9f9",
  "code": "PUR-0001",
  "purchaseDate": "2026-11-18",
  "supplier": {
    "id": "01a1efa4-078e-7f2f-93ce-db6c0c7f3452",
    "code": "S-001",
    "nameEn": "Akij Cement",
    "nameBn": "আকিজ সিমেন্ট"
  },
  "paymentMethod": "bkash",
  "paidAmount": "200000.00",
  "itemCount": 2,
  "totalQuantity": "700",
  "totalAmount": "394000.00",
  "status": "active",
  "supplierReference": "AK-CHALLAN-5521",
  "createdBy": { "id": "01a1efa4-1e61-737e-a3b3-3e0915c6513c", "name": "Rahim Uddin" },
  "createdAt": "2026-11-18T17:11:13.040Z",
  "note": "Truck 12",
  "version": 1,
  "items": [
    {
      "id": "01a1efa4-1f93-701a-a8a7-68d4788e6b16",
      "product": {
        "id": "01a1efa4-085a-7532-a66e-540998a1c2b1",
        "code": "P-0001",
        "nameEn": "Sample OPC 50kg",
        "nameBn": "নমুনা ওপিসি ৫০ কেজি",
        "unitKey": "bag"
      },
      "quantity": "500",
      "returnedQuantity": "0",
      "unitPrice": "570.00",
      "lineTotal": "285000.00"
    },
    {
      "id": "01a1efa4-1f93-701a-a8a7-6e5dc92aaa59",
      "product": {
        "id": "01a1efa4-0861-7465-81f3-11c47699ba70",
        "code": "P-0003",
        "nameEn": "Sample PCC 50kg",
        "nameBn": "নমুনা পিসিসি ৫০ কেজি",
        "unitKey": "bag"
      },
      "quantity": "200",
      "returnedQuantity": "0",
      "unitPrice": "545.00",
      "lineTotal": "109000.00"
    }
  ],
  "voidedAt": null,
  "voidReason": null,
  "voidedBy": null,
  "updatedAt": "2026-11-18T17:11:13.040Z"
}
```

সেভ হয় এক transaction-এ। তার মধ্যে:

- নম্বর (`PUR-0001`, ব্যবসা ধরে) নেওয়া হয়।
- কেনা আর তার লাইন লেখা হয়।
- প্রতিটা পণ্যের স্টক বাড়ে, খাতায় movement যোগ হয়।
- পণ্যের শেষ কেনা-দাম বসে, যদি এটাই নতুনতম তারিখের কেনা হয়।
- কেনার **মাসের** কাউন্টারে বস্তা যোগ হয়।

এখনকার সংস্করণে কেনা সবসময় নগদ (`paymentMethod: "cash"`) ও পুরো পরিশোধিত।

### `GET purchases?from=&to=&supplierId=&productId=&status=&page=`

অনুমতি: `purchase.view`। ১০টা করে, শেষে এন্ট্রি করা কেনা আগে।

- `from`/`to` কেনার তারিখ, দুটোই অন্তর্ভুক্ত।
- `productId` দিলে শুধু সেই পণ্যের লাইন আছে এমন কেনা আসে।
- `status` হয় `active` বা `void`।

তালিকার প্রতিটা সারিতে লাইন থাকে না (`items` নেই), শুধু `itemCount`।

```json
{
  "items": [
    {
      "id": "01a1efa4-1f90-77eb-ae86-9f04b328a9f9",
      "code": "PUR-0001",
      "purchaseDate": "2026-11-18",
      "supplier": {
        "id": "01a1efa4-078e-7f2f-93ce-db6c0c7f3452",
        "code": "S-001",
        "nameEn": "Akij Cement",
        "nameBn": "আকিজ সিমেন্ট"
      },
      "paymentMethod": "cash",
      "itemCount": 2,
      "totalQuantity": "700",
      "totalAmount": "394000.00",
      "status": "active",
      "supplierReference": "AK-CHALLAN-5521",
      "createdBy": { "id": "01a1efa4-1e61-737e-a3b3-3e0915c6513c", "name": "Rahim Uddin" },
      "createdAt": "2026-11-18T17:11:13.040Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

### `GET purchases/summary?from=&to=`

অনুমতি: `purchase.view`। সক্রিয় (`active`) কেনার উপর একটা সরল যোগফল — কোনো `groupBy` বা পাতাভাগ নেই, `reports/*`-এর বদলে এখানে রাখা হয়েছে কারণ `reports/*`-এর কোনো endpoint-এ কেনা-দাম থাকে না (অংশ ৯-এর রিপোর্ট প্রসঙ্গ দেখো), কিন্তু এখানে `totalAmount` আসলে কেনা-দামের যোগফল। `from`/`to` না দিলে চলতি মাস (অন্য ranged endpoint-এর মতোই); রেঞ্জের প্রস্থে কোনো সীমা নেই। `totalAmount` শুধু `product.cost.view` থাকলে; না থাকলে ঘরটাই উত্তরে নেই। `[from, to]`-এর ভেতরে পড়া opening-balances মাসগুলোর `purchaseAmount`/`purchaseQuantity` এই দুই ঘরে যুক্ত হয় (`count`-এ নয়, কারণ ওই মাসের কোনো আলাদা কেনার সারি নেই)।

```json
{
  "from": "2026-11-01",
  "to": "2026-11-22",
  "count": 14,
  "totalQuantity": "9800",
  "totalAmount": "5523400.00"
}
```

### `GET purchases/summary/windows`: কেনা পাতার কার্ড

কেনা পাতার সব কার্ড এক উত্তরে (২০২৬-১২-২৪); কোনো query parameter নেই। আজ, চলতি মাস (১ তারিখ থেকে), চলতি অর্থবছর (১ জুলাই থেকে) আর সব মিলিয়ে, সব আজ পর্যন্ত, ব্যবসার সময়-অঞ্চলে।

```json
{
  "today": { "totalQuantity": "60", "totalAmount": "34260.00" },
  "thisMonth": { "totalQuantity": "100", "totalAmount": "67100.00" },
  "thisFiscalYear": { "totalQuantity": "935", "totalAmount": "539785.00" },
  "total": { "totalQuantity": "2515", "totalAmount": "1433985.00" }
}
```

- অনুমতি: `purchase.view`। প্রতিটা window-র সংখ্যা হুবহু একই তারিখের `GET purchases/summary?from=&to=`-এর (সক্রিয় কেনা + opening balance-এর মাস)।
- `totalAmount` শুধু `product.cost.view` থাকলে; না থাকলে ঘরটাই উত্তরে নেই।

### `GET purchases/:id`

অনুমতি: `purchase.view`। উত্তর উপরের 201-এর রূপ। অন্য ব্যবসার বা না-থাকা id হলে 404 `PURCHASE_NOT_FOUND`।

### কেনা বাতিল ও সংশোধন

**ম্যানেজার** সংশোধন বা বাতিলের অনুরোধ পাঠান (অংশ ১২, `entityType: "purchase"`)। মালিক-স্তর সেটা অনুমোদন করেন, অথবা নিজে সরাসরি করেন। দুই পথেই একই নিয়ম, এক transaction-এ।

**বাতিল:**

- সরাসরি করার পথ: `POST purchases/:id/void`, body `{ "reason": "Entered twice" }` (৩–৫০০ অক্ষর)। অনুমতি `purchase.void`। উত্তর 200, কেনা `"status": "void"` অবস্থায়।
- স্টক উল্টো এন্ট্রিতে কমে, তারিখ **বাতিলের দিন** (মূল এন্ট্রি অপরিবর্তিত)।
- কাউন্টার থেকে বস্তা বাদ যায় **কেনার মাসে**।
- শেষ কেনা-দাম আবার হিসাব হয় শেষ বৈধ কেনা থেকে, না থাকলে `null`।
- এর মধ্যে মাল বেরিয়ে গিয়ে স্টক কম থাকলে বাতিল **আটকায়**: 409 `STOCK_INSUFFICIENT`। আগে থেকেই বাতিল হলে 409 `PURCHASE_ALREADY_VOID`।

**সংশোধন:** সরাসরি করার পথ `PATCH purchases/:id`:

```json
{
  "purchaseDate": "2026-11-17",
  "items": [
    { "id": "01a1efa4-1f93-701a-a8a7-68d4788e6b16", "quantity": "490", "unitPrice": "565" }
  ],
  "note": "Truck 12",
  "reason": "Akij challan says 490 bags"
}
```

| বদল                                            | অনুমতি                                        | কারণ      |
| ---------------------------------------------- | -------------------------------------------- | --------- |
| `note`, `supplierReference`                    | `purchase.create`                            | লাগে না   |
| `purchaseDate`, লাইনের `quantity`, `unitPrice` | `purchase.edit` (দামে + `product.cost.view`) | বাধ্যতামূলক |

- লাইন যোগ, বাদ বা পণ্য বদল হয় না। তার জন্য বাতিল করে নতুন কেনা।
- স্টক শুধু পার্থক্যটুকু বদলায়, movement `purchase_edit` হিসেবে, **সংশোধনের দিনের** তারিখে। কমাতে গিয়ে স্টক না থাকলে 409 `STOCK_INSUFFICIENT` (`field`: `items.<id>.quantity`)।
- মোট, লাইন-মোট আর শেষ কেনা-দাম আবার হিসাব হয়।
- সংশোধনে সরবরাহকারীর বাকি বেড়ে তার `creditLimit` ছাড়ালে 409 `SUPPLIER_DUE_TOO_LARGE` (অনুরোধ অনুমোদনেও; preview-র `supplier.currentBalance` লাইনে আগে থেকেই `note` থাকে)। বাকি না বাড়লে বা কমলে আটকায় না।
- তারিখের মাস বদলালে বস্তা পুরনো মাসের কাউন্টার থেকে নতুন মাসে যায়।

**অনুরোধে ঘরের নাম:** `purchaseDate`, `note`, `supplierReference`, `paidAmount` (`product.cost.view` দেখায়), `paymentMethod`, আর লাইনের জন্য `items.<itemId>.quantity` / `items.<itemId>.unitPrice` (`itemId` = লাইনের `id`)। লাইন বদলালে আর `paidAmount` আলাদা না দিলে, আগে পুরো পরিশোধ থাকলে (নগদ কেনা) নতুন মোটও পুরো পরিশোধ থাকে (বাকি রাখা অংশ বদলায় না); আংশিক/বাকি কেনায় `paidAmount` অপরিবর্তিত থাকে, তাই নতুন মোট কমলে বাড়তি পরিশোধ সরবরাহকারীর অগ্রিম হয়ে যায়। `paidAmount` মোটের বেশি হলে 400 `PAID_AMOUNT_TOO_LARGE`, অচেনা `paymentMethod`-এ 400 `PAYMENT_METHOD_UNKNOWN`। যেমন:

```json
{
  "entityType": "purchase",
  "entityId": "01a1efa4-1f90-77eb-ae86-9f04b328a9f9",
  "kind": "edit",
  "reason": "Akij challan says 490 bags",
  "proposedChange": { "items.01a1efa4-1f93-701a-a8a7-68d4788e6b16.quantity": "490" }
}
```

প্রভাবের পূর্বরূপ (`impact`), মালিকের চোখে:

```json
[
  {
    "key": "stock.01a1efa4-085a-7532-a66e-540998a1c2b1",
    "label": "Stock P-0001",
    "before": "497",
    "after": "487",
    "delta": "-10",
    "unit": "bag"
  },
  {
    "key": "purchase.totalAmount",
    "label": "Purchase total",
    "before": "394000.00",
    "after": "388300.00",
    "delta": "-5700.00"
  },
  { "key": "purchaseCounter.2026-11", "label": "Bags bought in 2026-11", "delta": "-10" }
]
```

লাইনের `key`:

- `stock.<productId>`
- `purchase.totalAmount` (`product.cost.view`)
- `supplier.currentBalance` (`supplier.due.view`): মোট বা `paidAmount` বদলালে সরবরাহকারীর বাকির উপর প্রভাব
- `lastPurchasePrice.<productId>` (`product.cost.view`)
- `purchaseCounter.<YYYY-MM>`: শুধু `commission.view`, অর্থাৎ platform owner। ম্যানেজারের উত্তরে এই লাইন **থাকে না**।

বাতিলে সরবরাহকারীর পুরো বাকি (এই কেনার `totalAmount` আর `paidAmount`, দুটোই) ফেরত যায়: যা বাকি ছিল তা শূন্য হয়, যা নগদ/বাকি-পরিশোধ হয়েছিল তাও হিসাব থেকে সরে।

### সরবরাহকারীর পেমেন্ট (supplier payments)

কেনার পরে বাকি সরবরাহকারীকে টাকা দেওয়া — ঠিক `collections`-এর (অংশ ১১) সরবরাহকারীর পিঠ। `purchaseId` শুধু রেফারেন্স, কোনো allocation নয় (`collections`-এর `orderId`-এর মতোই); না দিলেও পেমেন্ট করা যায়, সেই টাকা সাধারণভাবে বাকি কমায়, বাকি না থাকলে **অগ্রিম**।

`POST supplier-payments` (অনুমতি `supplier.payment.create`; ঐচ্ছিক header `Idempotency-Key`):

```json
{
  "supplierId": "01a1efa4-078e-7f2f-93ce-db6c0c7f3452",
  "purchaseId": "01a1efa4-1f90-77eb-ae86-9f04b328a9f9",
  "method": "bkash",
  "amount": "100000",
  "reference": "TRX99812"
}
```

| ঘর                             | নিয়ম                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `supplierId`                   | বাধ্যতামূলক, সক্রিয় সরবরাহকারী                                                          |
| `purchaseId`                   | ঐচ্ছিক; দিলে সেই `supplierId`-র নিজের কেনা হতে হবে, নইলে 404 `PURCHASE_NOT_FOUND`     |
| `paymentDate`                  | ঐচ্ছিক, না দিলে আজ                                                                    |
| `method`                       | বাধ্যতামূলক, `GET supplier-payment-methods`-এর একটা, নইলে 400 `PAYMENT_METHOD_UNKNOWN` |
| `amount`                       | শূন্যের বেশি টাকা, নইলে 400 `AMOUNT_TOO_SMALL`                                         |
| `reference` (৬৪), `note` (৫০০) | ঐচ্ছিক                                                                                |

→ 201:

```json
{
  "id": "01a27b00-0000-7000-8000-000000000001",
  "code": "SPAY-0001",
  "supplier": {
    "id": "01a1efa4-078e-7f2f-93ce-db6c0c7f3452",
    "code": "S-001",
    "nameEn": "Akij Cement",
    "nameBn": "আকিজ সিমেন্ট"
  },
  "purchase": { "id": "01a1efa4-1f90-77eb-ae86-9f04b328a9f9", "code": "PUR-0001" },
  "paymentDate": "2026-12-15",
  "method": "bkash",
  "amount": "100000.00",
  "reference": "TRX99812",
  "note": null,
  "status": "active",
  "version": 1,
  "createdBy": { "id": "01a1efa4-1e61-737e-a3b3-3e0915c6513c", "name": "Rahim Uddin" },
  "createdAt": "2026-12-15T10:00:00.000Z",
  "voidedAt": null,
  "voidReason": null,
  "voidedBy": null,
  "updatedAt": "2026-12-15T10:00:00.000Z"
}
```

`GET supplier-payments?from=&to=&supplierId=&purchaseId=&method=&status=&page=` ও `GET supplier-payments/:id` (অনুমতি `supplier.payment.view`)।

**বাতিল ও সংশোধন** (purchase-এর মতোই, change-request বা সরাসরি, মালিক-স্তরে):

- `POST supplier-payments/:id/void` (অনুমতি `supplier.payment.void`, body `{ "reason": "..." }`): বাকি আবার বেড়ে যায় (এই টাকা দেওয়াই হয়নি ধরে)।
- `PATCH supplier-payments/:id` (অনুমতি `supplier.payment.edit` + `reason`): `paymentDate`, `method`, `amount`, `reference`, `note`। `amount` বদলালে বাকি পার্থক্যটুকু সরে।
- `entityType: "supplier_payment"` দিয়ে অংশ ১২-এর change-request পথও চলে।

`GET supplier-payment-methods` (অনুমতি `supplier.payment.create`): `{ "items": ["cash", "bkash", "nagad", "bank", "cheque"] }` (ব্যবসার Settings: `supplierPaymentMethods`, না থাকলে `collectionMethods`-ই ব্যবহার হয়)।

`GET suppliers/:id/ledger?from=&to=&page=`: সরবরাহকারীর খাতা, নতুন আগে (অনুমতি `supplier.due.view`)।

```json
{
  "supplier": {
    "id": "01a1efa4-078e-7f2f-93ce-db6c0c7f3452",
    "code": "S-001",
    "nameEn": "Akij Cement",
    "openingBalance": "0.00",
    "purchasedAmount": "394000.00",
    "paidAmount": "300000.00",
    "currentBalance": "94000.00",
    "creditLimit": null
  },
  "items": [
    {
      "id": "01a27b00-0000-7000-8000-000000000002",
      "kind": "payment",
      "amount": "-100000.00",
      "entryDate": "2026-12-15",
      "source": {
        "type": "supplier_payment",
        "id": "01a27b00-0000-7000-8000-000000000001",
        "code": "SPAY-0001"
      },
      "reason": null,
      "createdBy": { "id": "01a1efa4-1e61-737e-a3b3-3e0915c6513c", "name": "Rahim Uddin" },
      "createdAt": "2026-12-15T10:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

`kind`: `purchase` / `purchase_edit` / `purchase_void` / `payment` / `payment_edit` / `payment_void`। `amount` ধনাত্মক মানে বাকি বাড়ল (কেনা), ঋণাত্মক মানে কমল (পেমেন্ট)।

### `GET stock?search=&categoryId=&active=&page=`

অনুমতি: `stock.view`। পণ্য ধরে বর্তমান স্টক, ১০টা করে, শেষে যোগ করা পণ্য আগে। অনুসন্ধান নাম (ইংরেজি/বাংলা) ও কোডে।

```json
{
  "items": [
    {
      "id": "01a1efa4-085a-7532-a66e-540998a1c2b1",
      "code": "P-0001",
      "nameEn": "Sample OPC 50kg",
      "nameBn": "নমুনা ওপিসি ৫০ কেজি",
      "unitKey": "bag",
      "category": {
        "id": "01a1efa4-0853-714b-b709-2a3817325e1b",
        "nameEn": "OPC",
        "nameBn": "ওপিসি"
      },
      "currentStock": "500",
      "isActive": true,
      "lastPurchasePrice": "570.00",
      "lastPurchasedAt": "2026-11-17T18:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

বিক্রয়কর্মীর উত্তর একই, শুধু `lastPurchasePrice` ও `lastPurchasedAt` থাকে না। `lastPurchasedAt` হলো কেনার তারিখের শুরু, Asia/Dhaka-তে (উপরে ১৮ নভেম্বরের কেনা, তাই `2026-11-17T18:00:00.000Z`)।

### `GET stock/:productId/movements?from=&to=&kind=&page=`

অনুমতি: `stock.view`। একটা পণ্যের স্টক-ইতিহাস, নতুন আগে, ১০টা করে। সাথে পণ্যের বর্তমান অবস্থা (`product`)।

- `kind` হয় `purchase`, `purchase_edit`, `purchase_void` বা `adjustment`। Step 5b-তে যোগ হবে `delivery`, `delivery_void`।
- `from`/`to` হলো `movementDate`।

```json
{
  "product": {
    "id": "01a1efa4-085a-7532-a66e-540998a1c2b1",
    "code": "P-0001",
    "nameEn": "Sample OPC 50kg",
    "nameBn": "নমুনা ওপিসি ৫০ কেজি",
    "unitKey": "bag",
    "category": {
      "id": "01a1efa4-0853-714b-b709-2a3817325e1b",
      "nameEn": "OPC",
      "nameBn": "ওপিসি"
    },
    "currentStock": "497",
    "isActive": true
  },
  "items": [
    {
      "id": "01a1efa4-2092-72b2-858e-72fd735a49a6",
      "kind": "adjustment",
      "quantity": "-3",
      "balanceAfter": "497",
      "movementDate": "2026-11-18",
      "source": { "type": "adjustment", "id": null, "code": null },
      "purchaseUnitPrice": null,
      "reason": "Three bags torn while unloading",
      "createdBy": { "id": "01a1efa4-1e61-737e-a3b3-3e0915c6513c", "name": "Rahim Uddin" },
      "createdAt": "2026-11-18T17:11:13.298Z"
    },
    {
      "id": "01a1efa4-1f9a-74a2-9b0b-079020266c28",
      "kind": "purchase",
      "quantity": "500",
      "balanceAfter": "500",
      "movementDate": "2026-11-18",
      "source": {
        "type": "purchase",
        "id": "01a1efa4-1f90-77eb-ae86-9f04b328a9f9",
        "code": "PUR-0001"
      },
      "purchaseUnitPrice": "570.00",
      "reason": null,
      "createdBy": { "id": "01a1efa4-1e61-737e-a3b3-3e0915c6513c", "name": "Rahim Uddin" },
      "createdAt": "2026-11-18T17:11:13.050Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 2
}
```

- `quantity` চিহ্নসহ।
- `balanceAfter` হলো এই movement-এর পরের স্টক।
- `purchaseUnitPrice` হলো ঐ কেনায় এই পণ্যের প্রতি এককের দাম (`purchase`, `purchase_edit`, `purchase_void`-এ), সংশোধন হলে **এখনকার** দাম; কেনা ছাড়া অন্য সারিতে `null`। `product.cost.view` না থাকলে ফিল্ডটাই থাকে না।
- `movementDate` হলো যে ব্যবসার দিনে গোনা হয়: কেনায় কেনার তারিখ, বাতিল, সংশোধন বা সমন্বয়ে সেই দিন।

### `POST stock/adjustments`: স্টক সমন্বয়

অনুমতি: `stock.adjust`। ছেঁড়া বা পাওয়া বস্তার জন্য।

```json
{
  "productId": "01a1efa4-085a-7532-a66e-540998a1c2b1",
  "quantity": "-3",
  "reason": "Three bags torn while unloading"
}
```

- `quantity` চিহ্নসহ, শূন্য নয়।
- `reason` বাধ্যতামূলক, ৩–৫০০ অক্ষর।
- উত্তর 201, পণ্যের স্টকের সারি (`GET stock`-এর একটা item)।
- audit-এ আগে আর পরের সংখ্যা লেখা হয়।

**সীমা:**

- `stock.adjust.large` নেই এমন ইউজার **একটা পণ্যে একদিনে** (Dhaka) মোট সর্বোচ্চ ১০ বস্তা সমন্বয় করতে পারেন (ব্যবসার Settings: `stockAdjustmentLimit`)। হিসাব হয় সব সমন্বয়ের পরম মান যোগ করে, তাই ভাগ ভাগ করে সীমা এড়ানো যায় না।
- সীমা পার হলে 403 `ADJUSTMENT_APPROVAL_REQUIRED`:

```json
{
  "statusCode": 403,
  "error": "Forbidden",
  "message": "This adjustment is above your daily limit; send a change request instead",
  "code": "ADJUSTMENT_APPROVAL_REQUIRED",
  "field": "quantity",
  "errors": [
    {
      "field": "quantity",
      "code": "ADJUSTMENT_APPROVAL_REQUIRED",
      "message": "This adjustment is above your daily limit; send a change request instead"
    }
  ],
  "details": { "limit": "10", "usedToday": "3" }
}
```

তখন অনুরোধ পাঠান (অংশ ১২):

```json
{
  "entityType": "product_stock",
  "entityId": "<productId>",
  "kind": "edit",
  "reason": "Thirty bags spoiled by water in the store",
  "proposedChange": { "adjustBy": "-30" }
}
```

- `adjustBy` একটা চিহ্নসহ **পরিমাণ**, লক্ষ্য-সংখ্যা নয়। তাই এর মধ্যে কেনা হলেও অনুরোধ stale হয় না।
- অনুমোদন দিতে লাগে `stock.adjust.large` (মালিক-স্তর)।

### `GET purchase-counters?year=`

অনুমতি: `commission.view` (**owner-only**: শুধু platform owner)। কেনার তারিখের মাস ধরে মোট কেনা বস্তা (সব পণ্য মিলিয়ে), বাতিল বাদে। সবসময় ১২টা মাস আসে:

```json
{
  "year": 2026,
  "months": [
    { "month": "2026-01", "quantity": "0" },
    { "month": "2026-11", "quantity": "700" },
    { "month": "2026-12", "quantity": "0" }
  ]
}
```

(সংক্ষিপ্ত; আসলে জানুয়ারি থেকে ডিসেম্বর সব মাস।)

### ত্রুটি

| Status | `code` (`field`)                                                                               | কখন                                                                  |
| ------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED` (`errors[]`, যেমন `items.0.quantity`)                                      | body-র কাঠামো ভুল                                                     |
| 400    | `PRODUCT_DUPLICATE` (`items.<n>.productId`)                                                    | এক কেনায় একই পণ্য দুবার                                                |
| 400    | `PRODUCT_NOT_FOUND_OR_INACTIVE` (`items.<n>.productId`)                                        | পণ্য নেই, নিষ্ক্রিয় বা অন্য ব্যবসার                                       |
| 400    | `QUANTITY_INVALID` (`items.<n>.quantity` / `quantity`)                                         | শূন্য বা এককের দশমিক নিয়ম ভাঙে                                         |
| 400    | `SUPPLIER_NOT_FOUND_OR_INACTIVE` (`supplierId`)                                                | সরবরাহকারী নেই বা নিষ্ক্রিয়                                            |
| 400    | `PURCHASE_DATE_INVALID` / `PURCHASE_DATE_IN_FUTURE` / `PURCHASE_DATE_TOO_OLD` (`purchaseDate`) | আসল তারিখ নয় / ভবিষ্যৎ / অনুমতির বাইরে পুরনো                            |
| 400    | `REASON_REQUIRED` (`reason`)                                                                   | বস্তা, দাম বা তারিখ সংশোধনে কারণ নেই                                  |
| 400    | `PAID_AMOUNT_TOO_LARGE` (`paidAmount`)                                                         | `paidAmount` কেনার মোটের বেশি                                        |
| 400    | `PAID_AMOUNT_INVALID` (`paidAmount`)                                                           | `paidAmount` পূর্ণ টাকার স্ট্রিং নয়                                      |
| 400    | `PAYMENT_METHOD_UNKNOWN` (`paymentMethod` / `method`)                                          | পদ্ধতি ব্যবসার তালিকায় নেই                                             |
| 400    | `AMOUNT_TOO_SMALL` / `AMOUNT_INVALID` (`amount`)                                               | supplier payment-এর টাকা শূন্য বা তার নিচে                             |
| 403    | `ACCESS_DENIED`                                                                                | অনুমতি নেই                                                            |
| 403    | `ADJUSTMENT_APPROVAL_REQUIRED` (`quantity`)                                                    | দৈনিক সমন্বয়-সীমা পার                                                 |
| 404    | `PURCHASE_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `SUPPLIER_NOT_FOUND`                                | নেই বা অন্য ব্যবসার                                                    |
| 404    | `SUPPLIER_PAYMENT_NOT_FOUND`                                                                   | নেই বা অন্য ব্যবসার                                                    |
| 409    | `STOCK_INSUFFICIENT`                                                                           | স্টক শূন্যের নিচে নামত (`details`-এ উপলব্ধ)                              |
| 409    | `SUPPLIER_DUE_TOO_LARGE`                                                                       | কেনা বা সংশোধনে সরবরাহকারীর বাকি তার `creditLimit` ছাড়াত (`details`) |
| 409    | `PURCHASE_ALREADY_VOID`                                                                        | বাতিল কেনায় বাতিল বা সংশোধন                                          |
| 409    | `SUPPLIER_PAYMENT_ALREADY_VOID`                                                                | বাতিল পেমেন্টে বাতিল বা সংশোধন                                        |

### কমিশন: পাওয়া টাকা ও কারণ (Akij)

সব endpoint owner-only (`commission.view`/`commission.manage`): শুধু platform owner, ব্যবসা-স্তরের `owner` রোলও না। এখন শুধু Akij Cement-এর জন্য; BSRM-এর কমিশন আলাদা module-এ ভবিষ্যতে।

কমিশনের কোনো scheme, target বা হিসাব নেই। মালিক শুধু লেখেন **কত টাকা পেলেন**, **কবে**, আর **কী কারণে** (মুক্ত লেখা)। প্রতিটা entry একই transaction-এ খাতায় (`ledger`) একটা `in` / `commission_receipt` সারি (method ছাড়া) বসায়; নিট মুনাফা (`finance-summary`) এই পাওয়া টাকাই যোগ করে। Delete নেই।

**`GET commission-entries?page=`** — `commission.view`। শেষে এন্ট্রি করাটা আগে, পাতায় ১০টা:

```json
{
  "items": [
    {
      "id": "...",
      "amount": "25000.00",
      "receivedDate": "2026-11-25",
      "note": "নভেম্বরের টার্গেট বোনাস",
      "createdAt": "2026-11-25T10:00:00Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 5
}
```

`note` পুরনো রেকর্ডে `null` হতে পারে; নতুনে সবসময় থাকে।

**`POST commission-entries`** — `commission.manage`:

```json
{ "amount": "25000.00", "receivedDate": "2026-11-25", "note": "নভেম্বরের টার্গেট বোনাস" }
```

`amount` > ০ (স্ট্রিং), `receivedDate` ভবিষ্যতে নয়, `note` বাধ্যতামূলক (ফাঁকা নয়, সর্বোচ্চ ৫০০ অক্ষর)। সাড়া 201: তৈরি entry (তালিকার একটা item-এর মতো)।

**`GET commission-entries/:id`** — `commission.view`। একটা entry।

প্রতিটা entry-তে `code` (**নতুন, ২০২৬-১২-২৪**; `COM-0001`, ব্যবসার `codePrefixes.commissionReceipt`), রসিদ ছাপার জন্য। আগের entry-গুলোও তারিখের ক্রমে নম্বর পেয়েছে।

**`PATCH commission-entries/:id`** — `commission.manage`। আংশিক: `amount`, `receivedDate`, `note` যেকোনো। খাতার সারিও একই সঙ্গে ঠিক হয়, তাই নিট মুনাফা মেলে। সাড়া: হালনাগাদ entry।

**`GET commission-summary?year=`** বা **`?fiscalYear=`** — `commission.view`:

```json
{ "year": 2026, "totalReceived": "210000.00", "entryCount": 8 }
```

```json
{ "fiscalYear": 2026, "totalReceived": "140000.00", "entryCount": 5 }
```

- `year` = ক্যালেন্ডার বছর (জানুয়ারি–ডিসেম্বর), `fiscalYear` = অর্থবছর (জুলাই–জুন; `2026` মানে ১ জুলাই ২০২৬ – ৩০ জুন ২০২৭)। যেকোনো একটা বাধ্যতামূলক; উত্তরে শুধু যেটা চাওয়া হয়েছে সেই ঘর (`year` অথবা `fiscalYear`) থাকে।
- কোনোটাই না দিলে আগের মতোই 400 `VALIDATION_FAILED` (`errors[]`-এ `year` / `YEAR_INVALID`)। দুটোই দিলে 400 `FISCAL_YEAR_NOT_ALLOWED` (`fiscalYear`)।
- `receivedDate` ওই সীমার ভেতরে পড়া entry-গুলো ধরে। সীমার ভেতরের opening-balances মাসগুলোর `commissionAmount` `totalReceived`-এ যুক্ত হয় (`entryCount`-এ নয়, কারণ ওই মাসের কোনো আলাদা entry নেই)।

### ত্রুটি (কমিশন)

| Status | `code` (`field`)                             | কখন                                                          |
| ------ | -------------------------------------------- | ------------------------------------------------------------ |
| 400    | `VALIDATION_FAILED` (`errors[]`)             | body-র কাঠামো ভুল, `note` ফাঁকা বা ৫০০ অক্ষরের বেশি             |
| 400    | `AMOUNT_TOO_SMALL` (`amount`)                | `amount` শূন্য বা তার নিচে                                     |
| 400    | `COMMISSION_DATE_INVALID` (`receivedDate`)   | আসল তারিখ নয়                                                 |
| 400    | `COMMISSION_DATE_IN_FUTURE` (`receivedDate`) | ভবিষ্যতের তারিখ                                               |
| 400    | `FISCAL_YEAR_NOT_ALLOWED` (`fiscalYear`)     | `commission-summary`-তে `year` আর `fiscalYear` একসাথে পাঠানো |
| 403    | `ACCESS_DENIED`                              | owner-only অনুমতি নেই                                         |
| 404    | `COMMISSION_ENTRY_NOT_FOUND`                 | নেই বা অন্য ব্যবসার                                            |

> বাতিল (২০২৬-১১-২৭): `commission-scheme`, `commission-entries/suggestion`, entry-র নিচের `receipts` endpoint, এবং `calculatedAmount`/`pendingAmount`/`quantity`/`fromDate`/`toDate`। ত্রুটি-code `COMMISSION_SCHEME_NOT_SET`, `RATE_BASE_TOO_SMALL`, `TARGET_QTY_TOO_SMALL`, `COMMISSION_DATE_RANGE_INVALID`, `COMMISSION_RECEIPT_NOT_FOUND` আর আসে না।

---

## ১১. অর্ডার, ডেলিভারি ও আদায়

গ্রাহকের অর্ডার, তার আংশিক বা পুরো ডেলিভারি, আর টাকা আদায়। সব পথ `/api/v1/b/:businessSlug/...`-এর নিচে।

### প্রবাহ

1. **অর্ডার:** দাম বসে অর্ডারেই। অর্ডারে **স্টক বা টাকা বদলায় না**। শুধু গ্রাহকের "ডেলিভারি বাকি" বস্তা (`pendingDeliveryQuantity`) বাড়ে।
2. **ডেলিভারি:** একটা অর্ডারের আংশিক বা পুরো। একই transaction-এ:
   - স্টক কমে।
   - অর্ডারের ডেলিভারি-হওয়া বস্তা বাড়ে।
   - গ্রাহকের পাওনা বাড়ে (বস্তা × অর্ডারের দাম)।
   - গ্রাহকের খাতায় লাইন যোগ হয়।
3. **আদায়:** গ্রাহকের ব্যালেন্সে সরাসরি যায়।
   - অর্ডারের রেফারেন্স (`orderId`) ঐচ্ছিক, শুধু "কোন অর্ডারের জন্য অগ্রিম" জানাতে। **অর্ডারে বরাদ্দ হয় না।**
   - পাওনার বেশি আদায় চলে: ব্যালেন্স ঋণাত্মক হয়, অর্থাৎ অগ্রিম।

**গ্রাহকের সারাংশ** (অংশ ৯-এর গ্রাহকের উত্তরে নতুন ঘর):

| ঘর                        | মানে                                 | দেখতে লাগে             |
| ------------------------- | ------------------------------------ | ---------------------- |
| `pendingDeliveryQuantity` | সক্রিয় অর্ডারে এখনো ডেলিভারি বাকি বস্তা | সবাই (`customer.view`) |
| `deliveredAmount`         | সক্রিয় ডেলিভারির মোট মূল্য              | `customer.due.view`    |
| `collectedAmount`         | সক্রিয় আদায়ের মোট                     | `customer.due.view`    |

সবসময় `currentBalance = openingBalance + deliveredAmount − collectedAmount`। ঋণাত্মক মানে অগ্রিম।

**বাতিল ও সংশোধন:** অর্ডার, ডেলিভারি আর আদায় তিনটাই বাতিল বা সংশোধন হয় মালিক-স্তরে, সরাসরি (`PATCH` / `.../void`) অথবা ম্যানেজারের অনুরোধে (অংশ ১২)। উল্টো এন্ট্রি (স্টক ও খাতা) বসে বাতিল বা সংশোধনের **দিনের তারিখে**; মূল এন্ট্রি অপরিবর্তিত থাকে। সরাসরি `PATCH` আর বাতিলে `reason` (৩–৫০০ অক্ষর) বাধ্যতামূলক।

**তারিখ** (`orderDate`, `deliveryDate`, `collectionDate`):

- না দিলে আজ (ব্যবসার সময়-অঞ্চলে)।
- ভবিষ্যৎ নয়।
- সংশোধনের অনুমতি (`sale.edit` / `delivery.edit` / `collection.edit`) না থাকলে শুধু শেষ ৭ দিন।
- ডেলিভারি অর্ডারের তারিখের আগে হতে পারে না।

সব তৈরিতে ঐচ্ছিক `Idempotency-Key` header (অংশ ১২-এর মতো): একই key আবার এলে আগেরটাই 200-এ ফেরত আসে।

### বিক্রয়কর্মী (SR) ও এলাকা লেনদেনে (নতুন ২০২৬-১২-২৯, territory phase 3)

অর্ডার, ডেলিভারি ও আদায়ের প্রতিটায় তিনটা ঘর বসে **তৈরির সময়**, পরে বদলায় না (গ্রাহক বা area পরে সরলেও পুরনো রেকর্ড আগের জায়গায় থাকে):

| ঘর          | মান                                                             |
| ----------- | --------------------------------------------------------------- |
| `sr`        | `{ id, name }` বা `null`: যে বিক্রয়কর্মীর কাজ হিসেবে গোনা হয়      |
| `area`      | `{ id, nameEn, nameBn }` বা `null`: তখনকার গ্রাহকের area         |
| `territory` | `{ id, nameEn, nameBn }` বা `null`: সেই area-র তখনকার territory |

**কার নামে:**

- **অর্ডার:** বিক্রয়কর্মী নিজে নিলে তিনি। অন্য কেউ (ম্যানেজার) নিলে `srId` দিয়ে একজন সক্রিয় বিক্রয়কর্মী বাছতে পারেন; না দিলে গ্রাহকের area-র এখনকার বিক্রয়কর্মী (area-র নিজের, না থাকলে territory-র), কেউ না থাকলে `null`।
- **ডেলিভারি:** সবসময় অর্ডারের বিক্রয়কর্মী, area ও territory (ডেলিভারির টাকা অর্ডারের SR-এর)। ডেলিভারিতে নেওয়া গাড়ি ভাড়ার আদায় যিনি ডেলিভারি দেন তিনি বিক্রয়কর্মী হলে তাঁর, নইলে অর্ডারের SR-এর।
- **আদায়:** আদায়কারী বিক্রয়কর্মী হলে তিনি। অন্য কেউ হলে `srId`, না দিলে `orderId`-র অর্ডারের SR, তাও না হলে গ্রাহকের area-র এখনকার বিক্রয়কর্মী।
- বিক্রয়কর্মী নিজে অন্য কারো `srId` দিলে 400 `SR_ID_NOT_ALLOWED` (`srId`); `srId` সক্রিয় বিক্রয়কর্মী না হলে 400 `SR_NOT_FOUND_OR_INACTIVE` (`srId`)।

**তালিকার ফিল্টার:** `GET orders`, `deliveries`, `collections`-এ `srId`, `areaId`, `territoryId` (রেকর্ডে বসা মান দিয়ে)।

**কে দেখে:** `territory.all` (ম্যানেজার, হিসাবরক্ষক) সব। না থাকলে `delivery.view` / `collection.view` / `sale.view.all` থাকলেও শুধু নিজের নামের (`sr` = নিজে) আর নিজের এলাকার (রেকর্ডের `area` এখন নিজের area) রেকর্ড; বাকিটা 404 (না-থাকার মতো)। `sale.view.own` (বিক্রয়কর্মী): নিজের নেওয়া অর্ডার আর নিজের নামের অর্ডার। বিক্রি পাতার অর্ডার-কার্ড তালিকার মতোই গোনে (যা দেখা যায়); বাকি কার্ড ও রিপোর্ট আগের মতোই পুরো ব্যবসার (সেগুলোর অনুমতি ডিফল্টে `territory.all`-ওয়ালা রোলের)।

**পুরনো রেকর্ড (migration):** area ও territory = গ্রাহকের migration-এর সময়কার area ও তার territory; বিক্রয়কর্মী = যিনি তৈরি করেছিলেন, যদি তিনি তখন ওই ব্যবসার বিক্রয়কর্মী হন, নইলে `null`; ডেলিভারি তার অর্ডারের মান পায়।

### `POST orders`: অর্ডার তৈরি

অনুমতি: `sale.create` (ম্যানেজার, বিক্রয়কর্মী)।

```json
{
  "customerId": "01a1f347-c33b-7546-b92d-f977780d6726",
  "deliveryWindow": "two_days",
  "deliverBy": "2026-11-21",
  "note": "Deliver to the back gate",
  "items": [
    { "productId": "01a1f347-c333-775c-b5f9-0803c3d1f1d8", "quantity": "100", "unitPrice": "565" }
  ]
}
```

| ঘর               | নিয়ম                                                   |
| ---------------- | ------------------------------------------------------ |
| `customerId`     | সক্রিয় গ্রাহক                                            |
| `deliveryWindow` | `today`, `two_days` বা `one_week`                      |
| `deliverBy`      | ঐচ্ছিক নির্দিষ্ট তারিখ, অর্ডারের তারিখের দিন বা পরে        |
| `items`          | ১–৫০ লাইন; একটা পণ্য একবারই; বস্তা এককের নিয়মে; দাম টাকা |

উত্তর 201 (`GET orders/:id`-এর রূপ):

```json
{
  "id": "01a1f347-cb0f-70c4-8cca-67ced2e7839b",
  "code": "ORD-0001",
  "customer": {
    "id": "01a1f347-c33b-7546-b92d-f977780d6726",
    "code": "C-00002",
    "nameEn": "Sample Store Two",
    "nameBn": "নমুনা স্টোর দুই"
  },
  "orderDate": "2026-11-19",
  "deliveryWindow": "two_days",
  "deliverBy": "2026-11-21",
  "totalQuantity": "100",
  "deliveredQuantity": "0",
  "remainingQuantity": "100",
  "totalAmount": "56500.00",
  "status": "active",
  "deliveryStatus": "pending",
  "createdBy": { "id": "01a1f347-c9a5-7078-a656-d3136dadcaad", "name": "Karim Mia" },
  "createdAt": "2026-11-19T10:08:50.959Z",
  "note": "Deliver to the back gate",
  "version": 1,
  "items": [
    {
      "id": "01a1f347-cb12-73d3-a3c4-2404751d778d",
      "product": {
        "id": "01a1f347-c333-775c-b5f9-0803c3d1f1d8",
        "code": "P-0001",
        "nameEn": "Sample OPC 50kg",
        "nameBn": "নমুনা ওপিসি ৫০ কেজি",
        "unitKey": "bag"
      },
      "quantity": "100",
      "deliveredQuantity": "0",
      "remainingQuantity": "100",
      "unitPrice": "565.00",
      "lineTotal": "56500.00"
    }
  ],
  "deliveries": [],
  "voidedAt": null,
  "voidReason": null,
  "voidedBy": null,
  "updatedAt": "2026-11-19T10:08:50.959Z"
}
```

- `status` হয় `active` বা `void`।
- `deliveryStatus` হয় `pending` (কিছুই যায়নি), `partial` বা `delivered`।
- `deliveries` হলো এই অর্ডারের ডেলিভারির সারাংশ (`id`, `code`, `deliveryDate`, `totalQuantity`, `totalAmount`, `status`)। বিক্রয়কর্মী নিজের অর্ডারের ডেলিভারি এখান থেকেই দেখেন।

### `GET orders?status=&customerId=&srId=&areaId=&territoryId=&from=&to=&page=` ও `GET orders/:id`

- `sale.view.all` (ম্যানেজার) সব অর্ডার দেখেন (`territory.all` ছাড়া শুধু নিজের নামের ও নিজের এলাকার); `sale.view.own` (বিক্রয়কর্মী) নিজের তৈরি আর নিজের নামের (`sr`) অর্ডার। অন্যের অর্ডার বা অন্য ব্যবসার id হলে 404 `ORDER_NOT_FOUND`।
- `status` হয় `open` (pending বা partial), `pending`, `partial`, `delivered` বা `void`।
- ১০টা করে, শেষে এন্ট্রি করা অর্ডার আগে।
- তালিকায় `items`, `deliveries`, `note` থাকে না।

### `GET orders/summary`: বিক্রি পাতার কার্ড

বিক্রি পাতার সব কার্ড এক উত্তরে (২০২৬-১২-২৪); কোনো query parameter নেই। আজ, চলতি মাস (১ তারিখ থেকে), চলতি অর্থবছর (১ জুলাই থেকে) আর সব মিলিয়ে, সব আজ পর্যন্ত, ব্যবসার সময়-অঞ্চলে।

```json
{
  "orders": { "total": 17, "thisMonth": 9, "thisFiscalYear": 12 },
  "deliveries": { "total": 12, "thisMonth": 5, "thisFiscalYear": 8 },
  "sales": {
    "today": { "totalAmount": "27133.00", "totalQuantity": "43" },
    "thisMonth": { "totalAmount": "81942.00", "totalQuantity": "126" },
    "thisFiscalYear": { "totalAmount": "279692.00", "totalQuantity": "446" },
    "total": { "totalAmount": "1725223.00", "totalQuantity": "2927" }
  }
}
```

- `orders` ও `deliveries` হুবহু `GET orders` / `GET deliveries`-এর `total` (বাতিলগুলোসহ)। `sale.view.own` হলে `orders` শুধু নিজের।
- `sales` হুবহু `GET reports/sales`-এর `totalAmount` / `totalQuantity`: সক্রিয় ডেলিভারি + opening balance-এর মাস।
- `deliveries` শুধু `delivery.view`, `sales` শুধু `report.view` থাকলে; না থাকলে ঘরটাই উত্তরে নেই। অর্ডার দেখার অনুমতি না থাকলে 403।

### `POST deliveries`: ডেলিভারি

অনুমতি: `delivery.create` (ম্যানেজার)।

```json
{
  "orderId": "01a1f347-cb0f-70c4-8cca-67ced2e7839b",
  "transportReference": "Truck DHA-11-2233",
  "items": [{ "orderItemId": "01a1f347-cb12-73d3-a3c4-2404751d778d", "quantity": "40" }]
}
```

- `orderItemId` = অর্ডারের লাইনের `id`। একটা ডেলিভারি একটাই অর্ডারের।
- `transportReference` ঐচ্ছিক (৬৪ অক্ষর): পরিবহনের ট্রিপ বা ট্রাকের নম্বর (শুধু লেখা, টাকা নয়)।
- `freightAmount` ঐচ্ছিক (টাকার স্ট্রিং, শূন্যের বেশি) ও `freightMethod` (ঐচ্ছিক, `GET collection-methods`-এর একটা; না দিলে `cash`): ডেলিভারির সময় গ্রাহকের কাছ থেকে নেওয়া গাড়ি ভাড়া (২০২৬-১২-১৩, মালিকের সিদ্ধান্ত)। ডেলিভারির **একই transaction-এ** একটা আদায় (`collections`) তৈরি হয়: `amount` = `freightAmount`, `freightAmount` = পুরো টাকা, `order` = এই অর্ডার, `delivery` = এই ডেলিভারি, তারিখ = ডেলিভারির তারিখ। এটা বিক্রির পাওনার **ভেতরেই** পড়ে (বাড়তি চার্জ নয়): ৫৬,০০০-এর ডেলিভারিতে ৬,০০০ নিলে গ্রাহকের ব্যালেন্স ৫০,০০০। দিতে হলে `collection.create` লাগে, নইলে 403 `FREIGHT_AMOUNT_FORBIDDEN`। ক্রেডিট-সীমার পরীক্ষা শুধু ডেলিভারির মোট ধরে (ভাড়া বাদ দিয়ে নয়)। ডেলিভারি বাতিলে এই আদায় আপনা থেকে বাতিল হয় না: আলাদা `POST collections/:id/void`।
- ডেলিভারির উত্তরে (তালিকা ও একক) `freightCollected` (টাকার স্ট্রিং, `"0.00"` যদি কিছু না নেওয়া হয়): এই ডেলিভারির সক্রিয় আদায়গুলোর ভাড়ার যোগ। শুধু `collection.view` থাকলে আসে, নইলে ঘরটাই থাকে না।

উত্তর 201:

```json
{
  "id": "01a1f347-cb7f-764a-9ddb-43f5102e159f",
  "code": "DEL-0001",
  "order": { "id": "01a1f347-cb0f-70c4-8cca-67ced2e7839b", "code": "ORD-0001" },
  "customer": {
    "id": "01a1f347-c33b-7546-b92d-f977780d6726",
    "code": "C-00002",
    "nameEn": "Sample Store Two",
    "nameBn": "নমুনা স্টোর দুই"
  },
  "deliveryDate": "2026-11-19",
  "transportReference": "Truck DHA-11-2233",
  "totalQuantity": "40",
  "totalAmount": "22600.00",
  "creditLimitExceeded": true,
  "status": "active",
  "createdBy": { "id": "01a1f347-c91e-77e4-8e99-9c0de5cc42b0", "name": "Rahim Uddin" },
  "createdAt": "2026-11-19T10:08:51.071Z",
  "note": null,
  "version": 1,
  "items": [
    {
      "id": "01a1f347-cb82-77fa-bfff-15695043c505",
      "orderItemId": "01a1f347-cb12-73d3-a3c4-2404751d778d",
      "product": {
        "id": "01a1f347-c333-775c-b5f9-0803c3d1f1d8",
        "code": "P-0001",
        "nameEn": "Sample OPC 50kg",
        "nameBn": "নমুনা ওপিসি ৫০ কেজি",
        "unitKey": "bag"
      },
      "quantity": "40",
      "returnedQuantity": "0",
      "unitPrice": "565.00",
      "lineTotal": "22600.00"
    }
  ],
  "voidedAt": null,
  "voidReason": null,
  "voidedBy": null,
  "updatedAt": "2026-11-19T10:08:51.071Z"
}
```

**ক্রেডিট সীমা:** ডেলিভারির পরের ব্যালেন্স গ্রাহকের `creditLimit` ছাড়ালে কী হয়, তা ব্যবসার Settings-এর `creditLimitMode` ঠিক করে।

- `warn` (ডিফল্ট): ডেলিভারি হয়, উত্তরে `creditLimitExceeded: true` থাকে। frontend সতর্কবার্তা দেখাবে। উপরের নমুনায় শুরুর বাকি ১২,৫০০ + ২২,৬০০ = ৩৫,১০০ > সীমা ৩০,০০০।
- `block`: 409 `CREDIT_LIMIT_EXCEEDED` (`field: "items"`, `details: { creditLimit, balanceAfter }`)। `delivery.credit.override` (মালিক-স্তর) থাকলে তবুও ডেলিভারি হয়, পতাকাসহ।
- `creditLimitExceeded` শুধু `customer.due.view` থাকলে উত্তরে আসে।

**আটকায়:**

- অর্ডার-লাইনের বাকির বেশি হলে 400 `DELIVERY_QUANTITY_TOO_LARGE` (`details.remaining`):

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "More than is left to deliver on this order line",
  "code": "DELIVERY_QUANTITY_TOO_LARGE",
  "field": "items.0.quantity",
  "errors": [
    {
      "field": "items.0.quantity",
      "code": "DELIVERY_QUANTITY_TOO_LARGE",
      "message": "More than is left to deliver on this order line"
    }
  ],
  "details": { "remaining": "60" }
}
```

- স্টক কম হলে 409 `STOCK_INSUFFICIENT` (`field: "items.<n>.quantity"`)।
- বাতিল অর্ডারে 409 `ORDER_ALREADY_VOID`।
- দুজন একসাথে একই বাকির জন্য ডেলিভারি দিলে অর্ডার লক হয়; বাকির বেশি কখনো যায় না।

### `GET deliveries?orderId=&customerId=&srId=&areaId=&territoryId=&status=&from=&to=&page=` ও `GET deliveries/:id`

অনুমতি: `delivery.view` (ম্যানেজার)। ১০টা করে, শেষে এন্ট্রি করা ডেলিভারি আগে। তালিকায় `items` থাকে না। অন্য ব্যবসার id হলে 404 `DELIVERY_NOT_FOUND`।

### `POST collections`: আদায়

অনুমতি: `collection.create` (ম্যানেজার, হিসাবরক্ষক)।

```json
{
  "customerId": "01a1f347-c33b-7546-b92d-f977780d6726",
  "orderId": "01a1f347-cb0f-70c4-8cca-67ced2e7839b",
  "method": "bkash",
  "amount": "20000",
  "reference": "TRX8XK2QW"
}
```

| ঘর          | নিয়ম                                           |
| ----------- | ---------------------------------------------- |
| `method`    | ব্যবসার তালিকার একটা (`GET collection-methods`) |
| `amount`    | শূন্যের বেশি                                     |
| `reference` | ঐচ্ছিক (৬৪): লেনদেনের id, চেকের নম্বর            |
| `orderId`   | ঐচ্ছিক; একই গ্রাহকের অর্ডার হতে হবে               |
| `note`      | ঐচ্ছিক (৫০০)                                    |

উত্তর 201:

```json
{
  "id": "01a1f347-cbdc-74dd-a302-9386b165fc3c",
  "code": "COL-0001",
  "customer": {
    "id": "01a1f347-c33b-7546-b92d-f977780d6726",
    "code": "C-00002",
    "nameEn": "Sample Store Two",
    "nameBn": "নমুনা স্টোর দুই"
  },
  "order": { "id": "01a1f347-cb0f-70c4-8cca-67ced2e7839b", "code": "ORD-0001" },
  "collectionDate": "2026-11-19",
  "method": "bkash",
  "amount": "20000.00",
  "freightAmount": "0.00",
  "delivery": null,
  "reference": "TRX8XK2QW",
  "note": null,
  "status": "active",
  "version": 1,
  "createdBy": { "id": "01a1f347-ca28-757a-bb72-87856e1d9e0b", "name": "Salma Akter" },
  "createdAt": "2026-11-19T10:08:51.164Z",
  "voidedAt": null,
  "voidReason": null,
  "voidedBy": null,
  "updatedAt": "2026-11-19T10:08:51.164Z"
}
```

`GET collection-methods` (`collection.create`): `{ "items": ["cash", "bkash", "nagad", "bank", "cheque"] }`। তালিকা ব্যবসার Settings (`collectionMethods`) থেকে আসে।

`GET collections?customerId=&orderId=&srId=&areaId=&territoryId=&method=&status=&from=&to=&page=` ও `GET collections/:id`: অনুমতি `collection.view` (ম্যানেজার, হিসাবরক্ষক); ১০টা করে, নতুন আগে। `sr`, `area`, `territory` ও কে দেখে: ওপরের "বিক্রয়কর্মী (SR) ও এলাকা লেনদেনে"।

**গাড়ি ভাড়ার ঘর (২০২৬-১২-১৩):** প্রতিটা আদায়ে `freightAmount` (টাকার স্ট্রিং) ও `delivery` (`{ id, code }` বা `null`)। সাধারণ আদায়ে `"0.00"` ও `null`। ডেলিভারির সময় নেওয়া আদায়ে `freightAmount` = `amount` (DB CHECK), `delivery` ওই ডেলিভারি। `POST collections`-এ ভাড়া বসানো যায় না। `PATCH collections/:id`-এ `amount` বদলালে ভাড়ার আদায়ের `freightAmount`ও নতুন `amount`-এর সমান হয়। `GET reports/collections`-এ `totalFreightAmount`: সময়ের সক্রিয় আদায়ের ভাড়ার যোগ (`totalAmount`-এর অংশ; বাতিল বাদ)।

**তালিকায় এখনকার বাকি (২০২৬-১২-২৪):** `GET collections`-এর প্রতিটা সারির `customer`-এ `currentBalance` (টাকার স্ট্রিং, ঋণাত্মক হলে অগ্রিম): গ্রাহকের এখনকার ব্যালেন্স, হুবহু `GET customers/:id`-এর। শুধু `customer.view` **ও** `customer.due.view` দুটোই থাকলে; না থাকলে ঘরটাই নেই। একক আদায়ের উত্তরে (`GET collections/:id`, তৈরি, সংশোধন, বাতিল) এই ঘর নেই।

**অগ্রিম ফেরত:** অর্ডার বাতিল হলে আদায় আপনা থেকে বদলায় না; অগ্রিম গ্রাহকের জমা (ঋণাত্মক ব্যালেন্স) হিসেবে থাকে। টাকা ফেরত দিলে সেই আদায় বাতিল করুন (`POST collections/:id/void`)। এতে খাতায় উল্টো লাইন বসে, বাতিলের দিনের তারিখে।

### `GET collections/summary`: আদায় পাতার কার্ড

আদায় পাতার সব কার্ড এক উত্তরে (২০২৬-১২-২৪); কোনো query parameter নেই। আজ, চলতি মাস (১ তারিখ থেকে), চলতি অর্থবছর (১ জুলাই থেকে) আর সব মিলিয়ে, সব আজ পর্যন্ত, ব্যবসার সময়-অঞ্চলে। অনুমতি: `report.view`।

```json
{
  "today": { "totalAmount": "15600.00", "totalFreightAmount": "600.00" },
  "thisMonth": { "totalAmount": "48356.00", "totalFreightAmount": "2100.00" },
  "thisFiscalYear": { "totalAmount": "122010.00", "totalFreightAmount": "2100.00" },
  "total": { "totalAmount": "1417441.00", "totalFreightAmount": "2100.00" }
}
```

প্রতিটা window-র সংখ্যা হুবহু একই তারিখের `GET reports/collections`-এর (সক্রিয় আদায় + opening balance-এর মাস; `totalFreightAmount` তার ভেতরের গাড়ি ভাড়া)।

### `GET customers/:id/ledger?from=&to=&page=`: গ্রাহকের খাতা

অনুমতি: `customer.due.view`। ব্যালেন্সের প্রতিটা বদল, নতুন আগে, ১০টা করে, সাথে গ্রাহকের সারাংশ।

```json
{
  "customer": {
    "id": "01a1f347-c33b-7546-b92d-f977780d6726",
    "code": "C-00002",
    "nameEn": "Sample Store Two",
    "openingBalance": "12500.00",
    "deliveredAmount": "22600.00",
    "collectedAmount": "20000.00",
    "currentBalance": "15100.00",
    "creditLimit": "30000.00"
  },
  "items": [
    {
      "id": "01a1f347-cbe3-77c0-b936-fd507c844417",
      "kind": "collection",
      "amount": "-20000.00",
      "entryDate": "2026-11-19",
      "source": {
        "type": "collection",
        "id": "01a1f347-cbdc-74dd-a302-9386b165fc3c",
        "code": "COL-0001"
      },
      "reason": null,
      "createdBy": { "id": "01a1f347-ca28-757a-bb72-87856e1d9e0b", "name": "Salma Akter" },
      "createdAt": "2026-11-19T10:08:51.171Z"
    },
    {
      "id": "01a1f347-cb90-76db-bd7a-e73074879778",
      "kind": "delivery",
      "amount": "22600.00",
      "entryDate": "2026-11-19",
      "source": {
        "type": "delivery",
        "id": "01a1f347-cb7f-764a-9ddb-43f5102e159f",
        "code": "DEL-0001"
      },
      "reason": null,
      "createdBy": { "id": "01a1f347-c91e-77e4-8e99-9c0de5cc42b0", "name": "Rahim Uddin" },
      "createdAt": "2026-11-19T10:08:51.088Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 2
}
```

- `amount` চিহ্নসহ: ধনাত্মক মানে পাওনা বাড়ে।
- `kind` হয় `delivery`, `delivery_edit`, `delivery_void`, `collection`, `collection_edit` বা `collection_void`।
- শুরুর বাকি খাতায় থাকে না (`customer.openingBalance`-এ আছে)।
- খাতা শুধু-যোগ-হয়: বদলানো বা মোছা ডাটাবেসই আটকায়।

### বাতিল ও সংশোধন

| দলিল     | সরাসরি (মালিক-স্তর)                                                                           | অনুরোধে `entityType` ও ঘর                                                                                                 | নিয়ম                                                                                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| অর্ডার    | `PATCH orders/:id` (`sale.edit`), `POST orders/:id/void` (`sale.void`)                       | `sales_order`: `orderDate`, `deliveryWindow`, `deliverBy`, `note`, `items.<itemId>.quantity`, `items.<itemId>.unitPrice` | সক্রিয় ডেলিভারি থাকলে বাতিল 409 `DELIVERY_EXISTS`; বস্তা ডেলিভারি-হওয়ার নিচে নয় (`ORDER_QUANTITY_TOO_SMALL`); দাম বদলালে আগে ডেলিভারি-হওয়া অংশের মূল্য, ব্যালেন্স ও খাতাও বদলায় |
| ডেলিভারি | `PATCH deliveries/:id` (`delivery.edit`), `POST deliveries/:id/void` (`delivery.void`)       | `delivery`: `deliveryDate`, `transportReference`, `note`, `items.<itemId>.quantity`                                      | বস্তা বাড়ানো বা কমানো (অর্ডারের বাকি পর্যন্ত); স্টক, অর্ডার, ব্যালেন্স, খাতা পার্থক্যে বদলায়                                                                                        |
| আদায়     | `PATCH collections/:id` (`collection.edit`), `POST collections/:id/void` (`collection.void`) | `collection`: `collectionDate`, `method`, `amount`, `reference`, `note`                                                  | টাকা বদলালে ব্যালেন্স ও খাতা পার্থক্যে                                                                                                                                        |

`PATCH`-এর body-তে লাইন থাকে `items: [{ "id": "<itemId>", "quantity": "...", "unitPrice": "..." }]` রূপে, সাথে `reason`।

অর্ডারের দাম সংশোধনের অনুরোধের পূর্বরূপ (আগে ডেলিভারি হওয়া ১০০ বস্তার দাম ৫৬৫ থেকে ৫৬০):

```json
[
  {
    "key": "order.totalAmount",
    "label": "Order total",
    "before": "56500.00",
    "after": "56000.00",
    "delta": "-500.00"
  },
  {
    "key": "customer.currentBalance",
    "label": "Customer balance (delivered part re-priced)",
    "before": "49000.00",
    "after": "48500.00",
    "delta": "-500.00"
  }
]
```

পূর্বরূপের লাইনের `key`:

- `order.totalAmount`
- `order.remainingQuantity`
- `customer.pendingDeliveryQuantity`
- `customer.currentBalance` (`customer.due.view`)
- `stock.<productId>`

### ত্রুটি

| Status | `code` (`field`)                                                                                                             | কখন                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 400    | `CUSTOMER_NOT_FOUND_OR_INACTIVE` (`customerId`)                                                                              | অর্ডারে গ্রাহক নেই বা নিষ্ক্রিয়                                                |
| 400    | `DELIVER_BY_INVALID` (`deliverBy`), `DELIVERY_WINDOW_INVALID` (`deliveryWindow`)                                             | প্রতিশ্রুত তারিখ অর্ডারের আগে / অজানা সময়সীমা                                  |
| 400    | `ORDER_DATE_*`, `DELIVERY_DATE_*`, `COLLECTION_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`)                              | তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের (ডেলিভারি অর্ডারের আগে হলে `_INVALID`) |
| 400    | `ORDER_ITEM_NOT_FOUND` / `ORDER_ITEM_DUPLICATE` (`items.<n>.orderItemId`)                                                    | লাইন এই অর্ডারের নয় / একই লাইন দুবার                                         |
| 400    | `DELIVERY_QUANTITY_TOO_LARGE` (`items.<n>.quantity`)                                                                         | অর্ডার-লাইনের বাকির বেশি (`details.remaining`)                              |
| 400    | `ORDER_QUANTITY_TOO_SMALL` (`items.<id>.quantity`)                                                                           | অর্ডারের বস্তা ডেলিভারি-হওয়ার নিচে নামানো                                    |
| 400    | `COLLECTION_METHOD_UNKNOWN` (`method`), `AMOUNT_TOO_SMALL` / `AMOUNT_INVALID` (`amount`)                                     | পদ্ধতি তালিকায় নেই / টাকা শূন্য                                               |
| 404    | `ORDER_NOT_FOUND` (`orderId` যখন body-তে), `DELIVERY_NOT_FOUND`, `COLLECTION_NOT_FOUND`, `CUSTOMER_NOT_FOUND` (`customerId`) | নেই, অন্য ব্যবসার, বা (বিক্রয়কর্মীর) অন্যের অর্ডার                               |
| 409    | `CREDIT_LIMIT_EXCEEDED` (`items`)                                                                                            | block মোডে ক্রেডিট সীমা পার (`details`)                                     |
| 409    | `STOCK_INSUFFICIENT`                                                                                                         | স্টক কম                                                                     |
| 409    | `ORDER_ALREADY_VOID`, `DELIVERY_ALREADY_VOID`, `COLLECTION_ALREADY_VOID`                                                     | বাতিল দলিলে কাজ                                                            |
| 409    | `DELIVERY_EXISTS`                                                                                                            | সক্রিয় ডেলিভারি থাকা অর্ডার বাতিল                                            |

---

## ১২. সংশোধনের অনুরোধ ও অনুমোদন

স্টাফ সংবেদনশীল কিছু (দাম, বাকি, ক্রেডিট সীমা, নিষ্ক্রিয়; Step 5-এ বিক্রি ও কেনার সংশোধন ও বাতিল) সরাসরি বদলাতে পারেন না। তাঁরা কারণসহ **অনুরোধ** পাঠান; `change.approve` আছে এমন কেউ (সাধারণত মালিক) প্রভাব দেখে অনুমোদন বা প্রত্যাখ্যান করেন। অনুমোদন হলে বদল এক transaction-এ প্রয়োগ হয়। মালিক-স্তর আগের মতোই সরাসরি `PATCH` (কারণসহ) করতে পারেন।

সব পথ `/api/v1/b/:businessSlug/change-requests`-এর নিচে।

### মূল ধারণা

- **`entityType`**: কোন ধরনের রেকর্ড। এখন: `product`, `customer`, `product_category`। Step 5-এ `sale`, `purchase` আসবে, API একই থাকবে।
- **`kind`**: `edit` (মান বদল, `proposedChange` লাগে) বা `void` (বাতিল, `proposedChange` নয়)। মাস্টার ডেটা বাতিল হয় না, নিষ্ক্রিয় হয় (`isActive: false` দিয়ে `edit`); তাতে `void` দিলে 400।
- **`status`**: `pending` → `approved` / `rejected` / `cancelled` / `stale`। শুধু `pending` বদলানো যায়।
- **`stale`**: অনুরোধের পরে রেকর্ডটা অন্যভাবে বদলেছে (যেমন মালিক সরাসরি বদলেছেন)। অনুমোদনের চেষ্টায় অনুরোধ `stale` হয়ে যায় আর 409 আসে; দরকার হলে নতুন অনুরোধ করুন।
- একটা রেকর্ডে একসাথে একটাই `pending` অনুরোধ (দ্বিতীয়টায় 409)।
- **নিজের অনুরোধ নিজে অনুমোদন বা প্রত্যাখ্যান করা যায় না**, মালিক হলেও (403)।
- অনুমোদনকারী শুধু `change.approve` দিয়ে হয় না: যে বদল তিনি নিজে সরাসরি করতে পারেন না (যেমন `customer.balance.edit` নেই), তা অনুমোদনও করতে পারেন না (403)।
- অনুমোদনকারী প্রস্তাবিত মান বদলাতে পারেন না। অন্য মান চাইলে প্রত্যাখ্যান (নোটসহ) করে নিজে সরাসরি বদলান।

### কোন ফিল্ড অনুরোধে বদলানো যায়

| `entityType`       | ফিল্ড                                                                                                             | দেখতে লাগে                        | অনুমোদনে (সরাসরি) লাগে                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------- |
| `product`          | `isActive`                                                                                                       | -                                 | `product.deactivate`                                    |
| `customer`         | `openingBalance`, `creditLimit`                                                                                  | `customer.due.view`               | `customer.balance.edit`                                 |
| `customer`         | `isActive`                                                                                                       | -                                 | `customer.deactivate`                                   |
| `product_category` | `isActive`                                                                                                       | -                                 | `product.deactivate`                                    |
| `purchase`         | `purchaseDate`, `items.<itemId>.quantity`                                                                        | -                                 | `purchase.edit`                                         |
| `purchase`         | `items.<itemId>.unitPrice`                                                                                       | `product.cost.view`               | `purchase.edit`                                         |
| `purchase`         | `note`, `supplierReference`                                                                                      | -                                 | `purchase.create`                                       |
| `purchase`         | `paidAmount`                                                                                                     | `product.cost.view`               | `purchase.edit`                                         |
| `purchase`         | `paymentMethod`                                                                                                  | -                                 | `purchase.edit`                                         |
| `purchase`         | বাতিল (`kind: "void"`)                                                                                           | -                                 | `purchase.void`                                         |
| `supplier_payment` | `paymentDate`, `reference`, `note`; বাতিল                                                                        | -                                 | `supplier.payment.edit`; বাতিলে `supplier.payment.void` |
| `supplier_payment` | `method`, `amount`                                                                                               | `amount`: `supplier.payment.view` | `supplier.payment.edit`                                 |
| `product_stock`    | `adjustBy` (চিহ্নসহ পরিমাণ)                                                                                       | -                                 | `stock.adjust.large`                                    |
| `sales_order`      | `orderDate`, `deliveryWindow`, `deliverBy`, `note`, `items.<itemId>.quantity`, `items.<itemId>.unitPrice`; বাতিল | -                                 | `sale.edit`; বাতিলে `sale.void`                         |
| `delivery`         | `deliveryDate`, `transportReference`, `note`, `items.<itemId>.quantity`; বাতিল                                   | -                                 | `delivery.edit`; বাতিলে `delivery.void`                 |
| `collection`       | `collectionDate`, `method`, `amount`, `reference`, `note`; বাতিল                                                 | `amount`: `collection.view`       | `collection.edit`; বাতিলে `collection.void`             |

- টাকা স্ট্রিং বা সংখ্যা হিসেবে পাঠানো যায় (`"565"`), উত্তরে সবসময় দুই দশমিকের স্ট্রিং (`"565.00"`)। `creditLimit: null` মানে সীমা নেই।
- নাম, ঠিকানা, ফোনের মতো সাধারণ বদল অনুরোধ ছাড়াই সরাসরি `PATCH`-এ (অংশ ৯)।
- অনুরোধকারী যে ফিল্ড দেখতে পারেন না, তার অনুরোধও করতে পারেন না (403)। তালিকার বাইরের ফিল্ড বা আগের মানের সমান মানে 400।
- অনুরোধ করতে রেকর্ড দেখার অনুমতিও লাগে (`product.view` / `customer.view`)।

### `POST preview`: জমার আগে প্রভাব দেখা

অনুমতি: `change.request` বা `change.approve`। কিছু লেখে না।

```json
{
  "entityType": "customer",
  "entityId": "01a1ed61-301f-7464-9a0f-2b4bfcba90aa",
  "kind": "edit",
  "proposedChange": { "openingBalance": "13000" }
}
```

উত্তর 200:

```json
{
  "entityLabel": "C-00002 Sample Store Two",
  "impact": [
    {
      "key": "customer.openingBalance",
      "label": "Opening balance",
      "before": "12500.00",
      "after": "13000.00"
    },
    {
      "key": "customer.currentBalance",
      "label": "Current balance",
      "before": "12500.00",
      "after": "13000.00",
      "delta": "+500.00"
    }
  ]
}
```

**প্রভাবের লাইন (`impact[]`)**: `key` (স্থির, অনুবাদের জন্য ব্যবহার করুন), `label` (ইংরেজি), আর ঐচ্ছিক `before`, `after`, `delta` (চিহ্নসহ, যেমন `"+500.00"`, `"-50"`), `unit` (যেমন `bag`), `note` (যেমন নিষ্ক্রিয়ে "While inactive it cannot be chosen for new entries; existing records stay.")। দর্শকের যে লাইন দেখার অনুমতি নেই, তা পাঠানোই হয় না।

### `POST /`: অনুরোধ পাঠানো

অনুমতি: `change.request`। ঐচ্ছিক header `Idempotency-Key` (৮–৬৪ অক্ষর, `A-Z a-z 0-9 _ -`): ফর্ম খোলার সময় একটা নতুন key বানান (যেমন `crypto.randomUUID()`), একই ফর্মের প্রতিটা চেষ্টায় সেটাই পাঠান। একই ইউজার একই key আবার পাঠালে নতুন অনুরোধ হয় না, আগেরটাই 200-এ ফেরত আসে (double-click বা নেটওয়ার্ক retry নিরাপদ)।

```json
{
  "entityType": "customer",
  "entityId": "01a1ee9e-f6cb-7897-8c69-51ef7576e6fa",
  "kind": "edit",
  "reason": "The shop asked for more credit",
  "proposedChange": { "creditLimit": "60000", "isActive": false }
}
```

`reason` বাধ্যতামূলক, ৩–৫০০ অক্ষর। `void`-এ `proposedChange` দেবেন না।

উত্তর 201 (বিস্তারিত রূপ, নিচে `GET /:id`-এর মতো):

```json
{
  "id": "01a1ee9f-0cae-76c1-aa41-a7ed1a50efab",
  "entityType": "customer",
  "entityId": "01a1ee9e-f6cb-7897-8c69-51ef7576e6fa",
  "entityLabel": "C-00002 Sample Store Two",
  "kind": "edit",
  "summary": "Active: true → false; Credit limit: 50000.00 → 60000.00",
  "status": "pending",
  "requestedBy": { "id": "01a1ee9f-0b67-723a-909d-d9eb0f5afd1c", "name": "Rahim Uddin" },
  "requestedAt": "2026-11-18T12:26:03.310Z",
  "decidedBy": null,
  "decidedAt": null,
  "reason": "The shop asked for more credit",
  "snapshot": { "isActive": true, "creditLimit": "50000.00" },
  "proposedChange": { "isActive": false, "creditLimit": "60000.00" },
  "impact": [
    {
      "key": "customer.isActive",
      "label": "Active",
      "before": true,
      "after": false,
      "note": "While inactive it cannot be chosen for new entries; existing records stay."
    },
    {
      "key": "customer.creditLimit",
      "label": "Credit limit",
      "before": "50000.00",
      "after": "60000.00"
    }
  ],
  "isStale": false,
  "decisionNote": null,
  "appliedAt": null
}
```

**একই রেকর্ডে আগেই অপেক্ষমাণ অনুরোধ থাকলে** 409 `CHANGE_REQUEST_PENDING_EXISTS`। অনুরোধকারী সেই অনুরোধ খুলতে পারলে (নিজের অনুরোধ, অথবা `change.view.all` আছে) উত্তরে তার `changeRequestId` থাকে, যাতে app সরাসরি সেটা খুলতে পারে:

```json
{
  "statusCode": 409,
  "error": "Conflict",
  "message": "This record already has a pending change request",
  "code": "CHANGE_REQUEST_PENDING_EXISTS",
  "changeRequestId": "01a1ee9f-0cae-76c1-aa41-a7ed1a50efab"
}
```

অন্য কারো অনুরোধ আর `change.view.all` নেই হলে একই উত্তর, শুধু `changeRequestId` ছাড়া।

### `GET mine?status=&page=` ও `GET ?status=&entityType=&entityId=&requestedBy=&from=&to=&page=`

`mine` (অনুমতি `change.view.own`): নিজের অনুরোধ। `/` (অনুমতি `change.view.all`): সবার, মালিকের ইনবক্স। দুটোই প্রতি পাতায় ১০টা, নতুন আগে। `from`/`to` হলো `requestedAt`-এর ISO তারিখ। তালিকায় শুধু সারাংশ; `snapshot`, `impact` ইত্যাদি `GET /:id`-এ।

```json
{
  "items": [
    {
      "id": "01a1ee9f-0cae-76c1-aa41-a7ed1a50efab",
      "entityType": "customer",
      "entityId": "01a1ee9e-f6cb-7897-8c69-51ef7576e6fa",
      "entityLabel": "C-00002 Sample Store Two",
      "kind": "edit",
      "summary": "Active: true → false; Credit limit: 50000.00 → 60000.00",
      "status": "pending",
      "requestedBy": { "id": "01a1ee9f-0b67-723a-909d-d9eb0f5afd1c", "name": "Rahim Uddin" },
      "requestedAt": "2026-11-18T12:26:03.310Z",
      "decidedBy": null,
      "decidedAt": null
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

`summary` দর্শক অনুযায়ী তৈরি হয়: যে ফিল্ড দেখার অনুমতি নেই, তার মান থাকে না, শুধু `"Credit limit changed"`। বাতিলের অনুরোধে সারাংশ হলো handler-এর বাতিলের লেবেল (Step 5-এ যেমন বিক্রি বাতিল)।

### `GET pending-count`

অনুমতি: `change.view.all`। ব্যাজের জন্য: `{ "count": 1 }`।

### `GET :id`

নিজের অনুরোধ হলে `change.view.own`, অন্যের হলে `change.view.all` লাগে; না থাকলে (বা অন্য ব্যবসার id হলে) 404। উত্তর উপরের 201-এর রূপ।

- `snapshot`: অনুরোধের সময়ের মান (শুধু প্রস্তাবিত ফিল্ডগুলোর)। `proposedChange`: প্রস্তাবিত মান (`void`-এ `null`)। দর্শকের দেখার অনুমতি না থাকা ফিল্ড দুটোতেই বাদ।
- `impact`: শুধু `pending`-এ, **এখনকার** মান থেকে হিসাব করা; অন্য status-এ `null`।
- `isStale`: `pending` হলেও রেকর্ড এর মধ্যে বদলে গেলে `true` (অনুমোদনে 409 আসবে), আর `status: "stale"` হলেও `true`। মালিকের পর্দায় সতর্কবার্তা দেখান।

### `POST :id/approve`

অনুমতি: `change.approve` + প্রতিটা ফিল্ডের সরাসরি-অনুমতি (বাতিলে সংশ্লিষ্ট `*.void`); নিজের নয়। body ঐচ্ছিক: `{ "note": "Checked their payments" }`। উত্তর 200, বিস্তারিত রূপ, যেমন `"status": "approved"`, `"decidedBy": { "id": "...", "name": "Jesan Owner" }`, `"decisionNote": "Checked their payments"`, `"appliedAt": "2026-11-18T12:26:03.408Z"`, `"impact": null`।

দুজন একসাথে অনুমোদন দিলে একজনই সফল, অন্যজন 409। প্রয়োগে কোনো ত্রুটি হলে কিছুই বদলায় না, অনুরোধ `pending` থাকে।

### `POST :id/reject`

অনুমতি: `change.approve`; নিজের নয়। `{ "note": "The new rate starts next month" }`, নোট বাধ্যতামূলক (৩–৫০০)। রেকর্ড অপরিবর্তিত। উত্তর 200, `"status": "rejected"`।

### `POST :id/cancel`

অনুমতি: `change.view.own`; শুধু নিজের `pending` অনুরোধ (অন্যের হলে 404)। উত্তর 200, `"status": "cancelled"`।

### ত্রুটি

| Status | `code` (`field`)                                                                                                                                                                                                                                                                                                                         | কখন                                                                 |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED` (`errors[]`-এ প্রতিটা ঘর)                                                                                                                                                                                                                                                                                             | body-র কাঠামো ভুল                                                    |
| 400    | `ENTITY_TYPE_UNKNOWN` (`entityType`), `VOID_NOT_SUPPORTED` (`kind`), `PROPOSED_CHANGE_EMPTY` / `PROPOSED_CHANGE_NOT_ALLOWED` (`proposedChange`), `FIELD_NOT_CHANGEABLE` (`proposedChange.<ঘর>`), `<ঘর>_INVALID` (`proposedChange.<ঘর>`, যেমন `CREDIT_LIMIT_INVALID`), `NOTHING_TO_CHANGE`, `IDEMPOTENCY_KEY_INVALID` (`Idempotency-Key`) | ভুল অনুরোধ                                                            |
| 403    | `ACCESS_DENIED`                                                                                                                                                                                                                                                                                                                          | অনুমতি নেই, বা লুকানো ফিল্ডের অনুরোধ, বা অনুমোদনকারীর সরাসরি-অনুমতি নেই   |
| 403    | `SELF_DECISION_FORBIDDEN`                                                                                                                                                                                                                                                                                                                | নিজের অনুরোধ অনুমোদন/প্রত্যাখ্যান                                        |
| 404    | `CHANGE_REQUEST_NOT_FOUND`, `RECORD_NOT_FOUND` (`entityId`)                                                                                                                                                                                                                                                                              | নেই, অন্য ব্যবসার, বা দেখার অনুমতি নেই                                 |
| 409    | `CHANGE_REQUEST_PENDING_EXISTS`                                                                                                                                                                                                                                                                                                          | একই রেকর্ডে আরেকটা pending; দেখার অনুমতি থাকলে সাথে `changeRequestId` |
| 409    | `CHANGE_REQUEST_ALREADY_DECIDED`                                                                                                                                                                                                                                                                                                         | আগেই সিদ্ধান্ত হয়েছে (`message`-এ অবস্থা)                              |
| 409    | `ENTITY_TYPE_UNSUPPORTED`, `CHANGE_FIELD_UNSUPPORTED`                                                                                                                                                                                                                                                                                    | রেকর্ডের ধরন বা ঘর আর সমর্থিত নয়                                      |
| 409    | `STALE_REQUEST`                                                                                                                                                                                                                                                                                                                          | stale                                                               |

---

## ১৩. খরচ, ক্যাশ বই ও মূল রিপোর্ট

দৈনিক খরচ, নগদ ও ব্যাংক/মোবাইল-ব্যাংকিং-এর ক্যাশ বই, আর ব্যবসা চালানোর শুধু-পড়া রিপোর্ট। সব পথ `/api/v1/b/:businessSlug/...`-এর নিচে। মালিকের কমিশন ও লাভ এখনো নেই (ভবিষ্যতের ধাপ); কেনা-দাম-নির্ভর কোনো কলাম এই অংশে কোথাও নেই।

### খরচের ধরন

ব্যবসা-ভিত্তিক তালিকা (বেতন, ভাড়া, বিদ্যুৎ, যানবাহন ও জ্বালানি, আপ্যায়ন, অন্যান্য — ব্যবসার Settings-এ বদলানো যায়)। মোছা নেই, শুধু নিষ্ক্রিয় (কারণ বাধ্যতামূলক); ইতিমধ্যে বসানো খরচ তার ধরন দেখাতেই থাকে।

**`GET expense-categories?active=`** (`expense.view`): তালিকা পাতাভাগ ছাড়া (ধরন অল্প, মাস্টার ডেটার ক্যাটাগরির মতো)। প্রতিটা সারিতে `isSystem` আছে: `true` মানে ধরনটা অন্য module-এর নিজের (এখন শুধু বেতন, §১৪-ছ) — খরচের ফর্মে সেটা দেখানো যাবে না, কিন্তু ফিল্টার ও রিপোর্টে অন্য ধরনের মতোই থাকে।

**`POST expense-categories`** (`expense.category.manage`):

```json
{ "nameEn": "Office supplies", "nameBn": "অফিস সরঞ্জাম", "sortOrder": 7 }
```

**`PATCH expense-categories/:id`** (`expense.category.manage`): নাম বা `sortOrder` বদলাতে `reason` লাগে না; `isActive` বদলাতে `reason` (৩–৫০০ অক্ষর) বাধ্যতামূলক। `isSystem: true` ধরনের নাম বদলানো যায়, নিষ্ক্রিয় করা যায় না (400 `EXPENSE_CATEGORY_RESERVED`) — তাহলে ওই module-এর বসানোর জায়গা থাকত না। সংরক্ষিত ধরনে সাধারণ খরচ বসানো বা সরানোও একই code-এ আটকায়।

### খরচ

**`POST expenses`** (`expense.create`; ম্যানেজার, হিসাবরক্ষক): ঐচ্ছিক `Idempotency-Key` header।

```json
{
  "expenseDate": "2026-11-19",
  "categoryId": "01a1f347-c33b-7546-b92d-f977780d6726",
  "method": "cash",
  "amount": "5000.00",
  "note": "November office rent",
  "proofNote": "Receipt 112"
}
```

- `expenseDate` না দিলে আজ (ব্যবসার সময়-অঞ্চলে); ভবিষ্যৎ নয়; `expense.edit` না থাকলে শুধু শেষ ৭ দিন (ব্যবসার Settings: `backdateLimitDays`)।
- `method` ব্যবসার `expenseMethods`-এর একটা হতে হবে (না থাকলে `collectionMethods`-এর মান ব্যবহার হয়)।
- `categoryId` একই ব্যবসার ও active হতে হবে।
- `note` (বিবরণ) ও `proofNote` (প্রমাণ-নোট, যেমন রসিদ নম্বর) দুটোই ঐচ্ছিক, আলাদা ঘর।
- উত্তরে কোড (`EXP-0001`), `status: "active"`, `version: 1`।

**`GET expenses?from=&to=&categoryId=&method=&status=&page=`** এবং **`GET expenses/:id`** (`expense.view`): পাতাভাগ ১০ সারি।

**`GET expense-methods`** (`expense.create`): `{ "items": ["cash", "bkash", "nagad", "bank", "cheque"] }` — ব্যবসার Settings থেকে।

### সংশোধন ও বাতিল

কর্মী নিজে `PATCH`/`.../void` করতে পারেন না (403); `expense.edit` / `expense.void` (ডিফল্টে মালিক-স্তর) দিয়ে সরাসরি, নইলে অংশ ১২-র `POST change-requests` দিয়ে (`entityType: "expense"`, ঘর: `expenseDate`, `categoryId`, `method`, `amount`, `note`, `proofNote`)। বাতিলে কোনো উল্টো এন্ট্রি বসে না — ক্যাশ বই derived বলে `status: "void"` হওয়াই যথেষ্ট; প্রতিটা বদলে `version` বাড়ে। খরচের ধরন নিষ্ক্রিয়/সক্রিয় করার অনুরোধ একই পথে (`entityType: "expense_category"`, ঘর: `isActive`)।

### ক্যাশ বই

**`GET cash-book?from=&to=&page=`** (`cashbook.view`; ম্যানেজার, হিসাবরক্ষক): কোনো নিজের টেবিল নয় — **সাধারণ খাতা (`business_ledger_entries`) থেকে সরাসরি গোনা** (**সংশোধন ২০২৬-১২-০৯:** আগে শুধু আদায়, খরচ ও নগদ কেনার টেবিল পড়ত, তাই কমিশন রসিদ, হাতে বসানো এন্ট্রি ও সরবরাহকারী পেমেন্ট গোনাই হতো না, যদিও `accounts/summary` ও `dashboard/cashbook` সেগুলো গুনত আর টাইপ করা মাসের কমিশন এখানেও যোগ হতো — একই পর্দায় দুই নিয়ম)। না দিলে `from`/`to` চলতি মাস; রেঞ্জের প্রস্থে কোনো সীমা নেই, ব্যবসার lifetime পর্যন্ত চাওয়া যায় (দিনের তালিকা তবু পাতাভাগ ১০ সারি)।

```json
{
  "from": "2026-11-01",
  "to": "2026-11-19",
  "openingBalance": "12000.00",
  "closingBalance": "18500.00",
  "totals": {
    "collections": "9500.00",
    "commission": "0.00",
    "expenses": "2000.00",
    "purchases": "1000.00",
    "supplierPayments": "0.00",
    "manualIn": "0.00",
    "manualOut": "0.00",
    "capitalIn": "0.00",
    "capitalOut": "0.00",
    "transferIn": "0.00",
    "transferOut": "0.00",
    "methodTransferred": "0.00",
    "in": "9500.00",
    "out": "3000.00",
    "net": "6500.00",
    "cashIn": "6000.00",
    "cashOut": "2500.00",
    "cashNet": "3500.00"
  },
  "byMethod": [
    { "method": "bank", "isCash": false, "in": "3500.00", "out": "500.00", "net": "3000.00" },
    { "method": "cash", "isCash": true, "in": "6000.00", "out": "2500.00", "net": "3500.00" }
  ],
  "days": [
    {
      "date": "2026-11-19",
      "opening": "17800.00",
      "collections": "700.00",
      "commission": "0.00",
      "expenses": "0.00",
      "purchases": "0.00",
      "otherIn": "0.00",
      "otherOut": "0.00",
      "in": "700.00",
      "out": "0.00",
      "closing": "18500.00"
    }
  ],
  "openingFlows": null,
  "page": 1,
  "pageSize": 10,
  "total": 12
}
```

- `days` শুধু কিছু ঘটেছে এমন দিনগুলো, পুরনো থেকে নতুন; পাতাভাগ দিনের উপর (১০টা)।
- **প্রতিটা দিনের সারিতে** `in` = `collections` + `commission` + `otherIn`, আর `out` = `expenses` + `purchases` + `otherOut`; `closing` = `opening` + `in` − `out`। `otherIn`/`otherOut` = হাতে বসানো এন্ট্রি (`manual`) ও সরবরাহকারী পেমেন্ট (`supplier_payment`), অর্থাৎ উপরে নাম ধরে না থাকা প্রতিটা ধরন (নতুন ২০২৬-১২-০৯)।
- `totals.commission` / `supplierPayments` / `manualIn` / `manualOut` ঘরগুলোও নতুন ২০২৬-১২-০৯।
- `totals.capitalIn` / `capitalOut` / `transferIn` / `transferOut` নতুন ২০২৬-১২-১৬ (পুঁজি ও ব্যবসাগুলোর মধ্যে টাকা সরানো, §১৪-গ)। দিনের সারিতে এগুলো `otherIn`/`otherOut`-এ পড়ে, তাই যোগফল আগের মতোই মেলে।
- **`totals.methodTransferred`** (নতুন ২০২৬-১২-২১): ব্যবসার নিজের এক পদ্ধতি থেকে অন্য পদ্ধতিতে সরানো টাকা (`POST method-transfers`, ব্যাংক↔নগদ ইত্যাদি)। এতে কিছু ঢোকেওনি, বেরোয়ওনি, তাই এটা **`in`, `out`, `net`, `closingBalance` আর কোনো `days[]` সারিতে নেই**। কিন্তু প্রতিটা পদ্ধতির `byMethod` সারিতে (প্রেরকের `out`, প্রাপকের `in`) আর `cashIn`/`cashOut`-এ আছে, কারণ কোন পদ্ধতিতে কত আছে সেটাই বদলেছে। তাই `byMethod`-এর `in` যোগফল `totals.in`-এর চেয়ে এই পরিমাণ বেশি হতে পারে।
- **`byAccount`** (নতুন ২০২৬-১২-২২): রেঞ্জে যে অ্যাকাউন্টে টাকা নড়েছে তার সারি `{ account, in, out, net }` (অ্যাকাউন্ট থেকে অ্যাকাউন্টে সরানো সহ; `account` §১৪-ঙ-র রূপে)। না থাকলে খালি তালিকা।
- `byMethod`-এ ব্যবসার প্রতিটা পদ্ধতি থাকে, কাজ না হলেও; `isCash` ব্যবসার Settings-এর `cashMethodKeys`-এ (ডিফল্ট `cash`) আছে কিনা। পদ্ধতি ছাড়া টাকা (কমিশন রসিদের `method` থাকে না) **`"unassigned"`** সারিতে আসে, `isCash: false` — শুধু যখন এমন টাকা সত্যিই নড়েছে (নতুন ২০২৬-১২-০৯; এটা ব্যবসার কোনো পদ্ধতি নয়, তাই কাজ না হলে সারিটাও নেই)। `dashboard/cashbook`-এর `unassigned` বালতির মতোই।
- বাতিল হওয়া আদায়/খরচ/কেনা কখনো গোনা হয় না (তাদের খাতার সারির `status` তখন `void`)।
- **`cashIn`/`cashOut`/`cashNet`**: শুধু যেসব সারির `method` ব্যবসার `cashMethodKeys`-এ আছে। পদ্ধতি ছাড়া টাকা (কমিশন) আর টাইপ করা মাস — কোনোটাই নগদ বা ব্যাংক নয়, তাই এতে নেই।
- **opening-balances-এর মাসগুলো**: `from`-এর আগের মাসগুলোর `collectionAmount`+`commissionAmount`−`purchaseAmount`−`expenseAmount` lump হয়ে `openingBalance`-এ বসে; `[from, to]`-এর ভেতরের মাসগুলোর একই যোগফল `totals.in`/`totals.out`/`net` আর `closingBalance`-এ যুক্ত হয়, কিন্তু `days[]`/`byMethod`-এর কোনো সারিতে নয় (মাসভিত্তিক তথ্য, কোনো নির্দিষ্ট দিন বা পদ্ধতি নেই)। সেগুলো আলাদা সারি **`openingFlows: { in, out, net }`**-এ আসে (নতুন ২০২৬-১২-০৯; না থাকলে `null`), তাই সব পাতার `days` + `openingFlows` = `totals.in`/`totals.out`।
- `closingBalance` = `openingBalance + totals.in − totals.out`, যেকোনো পাতায় একই (**সংশোধন ২০২৬-১২-০৯:** আগে এটা পাতার শেষ দিনের চলমান ব্যালেন্স থেকে আসত, তাই শেষ পাতা ছাড়া অন্য পাতায় কম/বেশি দেখাত)। `cashIn`/`cashOut` অপরিবর্তিত (নগদ/ব্যাংক কোনটা, তা জানা নেই)।

### `GET cash-book/:date` — দিনভিত্তিক বিস্তারিত (নতুন ২০২৬-১২-২৭)

একটি নির্দিষ্ট দিনের সব খাতার এন্ট্রি, দিক অনুযায়ী ভাগ করে, opening/closing ব্যালেন্স ও মোটসহ।

```jsonc
{
  "date": "2026-12-27",
  "openingBalance": "125000.00",
  "closingBalance": "158500.00",
  "totals": {
    "in": "50000.00",
    "out": "16500.00",
    "net": "33500.00",
    "methodTransferred": "5000.00", // ব্যবসার ভেতরে সরানো, in/out-এ নেই
  },
  "entriesIn": [/* CashBookDayEntry[] */],
  "entriesOut": [/* CashBookDayEntry[] */],
  "internalTransfers": [/* CashBookDayEntry[] — method_transfer_in/out */],
}
```

**এন্ট্রির রূপ (CashBookDayEntry):** `id`, `code`, `type`, `direction`, `amount`, `method`, `account`, `referenceType`, `referenceId`, `entryDate`, `note`, `status`, `createdBy`, `createdAt` — accounts/ledger-এর মতোই, তার সাথে `details` (object | null) — সংশ্লিষ্ট রেকর্ড থেকে বিস্তারিত:

- **collection**: `partyName`, `sourceCode`, `reference` (স্লিপ), `isFreight`, `orderCode`
- **expense**: `sourceCode`, `categoryNameEn`, `categoryNameBn`, `proofNote`; মাসিক বেতন হলে (নতুন) `partyNameEn` = কর্মচারীর নাম আর `isSalary: true`ও থাকে, যাতে ক্যাশ বই "বেতন" খরচকে সাধারণ খরচ থেকে আলাদা করে আর টাকাটা কাকে দেওয়া হলো তা দেখাতে পারে — category-র নাম ("Salary") না।
- **purchase**: `partyName`, `sourceCode`, `supplierReference`
- **supplier_payment**: `partyName`, `sourceCode`, `reference`, `purchaseCode`
- **method_transfer**: `sourceCode`, `reference`, `fromMethod`, `toMethod`, `fromAccount`, `toAccount`
- **capital_entry**: `partyName` (বিনিয়োগকারী), `sourceCode`, `reference`
- **loan**: `partyName` (ঋণদাতা), `sourceCode`
- **loan_repayment** (নতুন — আগে এই রেফারেন্স টাইপের কোনো lookup-ই ছিল না, তাই ঋণ শোধের এন্ট্রিতে ঋণদাতার নামও দেখাত না, স্লিপ নম্বরও না): `partyName` (ঋণদাতা), `sourceCode`
- **fund_transfer**: `partyName` (অন্য ব্যবসা), `sourceCode`
- **commission_receipt/manual**: `null` — কোনো লিংকড রেকর্ড নেই, শুধু নিজের `note`/`code`

- `entriesIn`/`entriesOut`: ব্যবসায় টাকা ঢোকা ও বের হওয়ার সব সক্রিয় এন্ট্রি (`status: 'active'`), সময়ের ক্রমে (`createdAt asc`)।
- `internalTransfers`: ব্যবসার নিজের পদ্ধতিগুলোর মধ্যে সরানো (`method_transfer_in`/`method_transfer_out`) — `in`/`out`-এ গোনা হয় না।
- পাতাভাগ নেই: একদিনের সব এন্ট্রি একসাথে।
- `:date` বৈধ না হলে 400 `DATE_INVALID`।

### রিপোর্ট

সব শুধু-পড়া, `report.view`। তারিখ-সীমা না দিলে চলতি মাস; রেঞ্জের প্রস্থে কোনো সীমা নেই, lifetime (all-time) total চাইলে একটা পুরনো `from` দিয়ে পুরো ইতিহাস আনা যায়। কোনো রিপোর্টে কেনা-দাম, লাভ বা কমিশন নেই — কেনার মোট টাকার যোগফল লাগলে `GET purchases/summary?from=&to=` (অংশ ৫, `purchase.view` + `product.cost.view`), `reports/*`-এ নয়।

`[from, to]`-এর ভেতরে পড়া opening-balances মাসগুলোর সংখ্যা `reports/sales` (`totalQuantity`/`totalAmount`, কোনো `items` সারিতে নয়, কারণ তারিখ/গ্রাহক/পণ্য/বিভাগ নেই), `reports/expenses` (`groupBy=category` হলে শুধু `totalAmount`-এ; `groupBy=month` হলে ওই মাসের নিজের `items` সারিতেও, কারণ সারির `key` একই `YYYYMM`), আর `reports/collections`-এর `totalAmount`-এ (`collectionAmount`, কোনো `items` সারিতে নয়, কারণ দিন বা পদ্ধতি নেই) যুক্ত হয়। `reports/dues`-এ টাইপ করা `dueAmount` যোগ হয় না (মাস-শেষের স্ন্যাপশট; `totalDue` শুধু গ্রাহকদের এখনকার ব্যালেন্সের যোগফল)।

**শুরুর হিসাবের সারি (`opening`, নতুন ২০২৬-১২-০৯):** যেখানে টাইপ করা মাস মোটে যোগ হয় কিন্তু কোনো `items` সারিতে বসতে পারে না, সেখানে উত্তরে `opening` ঘর আসে: `{ "amount": "2000.00", "quantity": "20" }` (`quantity` শুধু `sales` ও `purchases`-এ), টাইপ করা মাস না থাকলে `null`। নিয়ম: **সব পাতার `items` + `opening` = মোট** (`totalAmount`, `totalQuantity`)। সংখ্যা (`totalCount`) শুধু সফটওয়্যারের রেকর্ড, তাই `opening`-এ count নেই। প্রতিটা পাতায় একই `opening` আসে; frontend শুধু প্রথম পাতায় একটা "Opening Balance" সারি দেখায়।

| Route                 | `opening` কোথায়                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `reports/sales`       | সব `groupBy`                                                                                |
| `reports/collections` | সব `groupBy`                                                                                |
| `reports/expenses`    | `transaction`, `category`; `month`-এ `null` (টাইপ করা মাস নিজের মাসের সারিতেই)              |
| `reports/purchases`   | `month` ছাড়া সব; `amount` শুধু `product.cost.view`-এ                                          |
| `reports/commission`  | `transaction`, `date`; `month`-এ `null`                                                     |
| `reports/combined`    | `openingRow` (`rows[]`-এর একই রূপ, `key: "opening"`) `day`/`transaction`-এ; `month`-এ `null` |
| `cash-book`           | `openingFlows: { in, out, net }`                                                            |
| `accounts/summary`    | `byType`-এর `opening_balance` লাইন                                                          |

**ব্যতিক্রম:** `reports/fiscal-year`, `reports/purchases`, `reports/commission` ও `reports/combined` (নিচে) এই অংশের "কোনো রিপোর্টে কেনা-দাম বা কমিশন নেই" নিয়মের বাইরে — কিন্তু প্রতিটা ঘর তার নিজের অনুমতিতে সার্ভারে লুকানো, আর `purchases`/`commission` route নিজেই সেই অনুমতি চায়।

| Route                                                   | `groupBy`                                                                | উত্তরের মূল ঘর                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET reports/sales?groupBy=&from=&to=&page=&sort=&all=` | `date` (ডিফল্ট) \| `customer` \| `product` \| `category` \| `transaction` | `items[].{key,label,quantity,amount}` (+ `transaction`-এ `code,date,customer,product,unitPrice`), `totalQuantity`, `totalAmount`, `totalCount` (ডেলিভারি), `comparison`                        |
| `GET reports/collections?groupBy=&from=&to=&page=&all=` | `date` (ডিফল্ট) \| `method` \| `transaction`                              | `items[].{key,count,amount}` (+ `transaction`-এ `code,date,customer,method`), `totalAmount`, `totalCount`, `comparison`                                                                        |
| `GET reports/dues?page=&all=`                           | —                                                                        | `items[].{code,currentBalance,dueAmount,advanceAmount,aging}`, `totalDue`, `totalAdvance`                                                                                                      |
| `GET reports/stock?page=&all=`                          | —                                                                        | `items[].{code,currentStock,unitKey}`                                                                                                                                                          |
| `GET reports/stock-movements?from=&to=&page=&all=`      | —                                                                        | `items[].{code,net,byKind[].{kind,quantity}}`                                                                                                                                                  |
| `GET reports/expenses?groupBy=&from=&to=&page=&all=`    | `category` (ডিফল্ট) \| `month` \| `transaction`                           | `items[].{key,label,count,amount}` (+ `transaction`-এ `code,date,method,note`), `totalAmount`, `totalCount`, `comparison`; পাতাভাগ (`page`,`pageSize`,`total`) শুধু `transaction`-এ              |
| `GET reports/purchases?groupBy=&from=&to=&page=&all=`   | `date` (ডিফল্ট) \| `month` \| `supplier` \| `product` \| `transaction`    | `items[].{key,label,count,quantity,amount?}` (+ `transaction`-এ `code,date,supplier,product,unitPrice?`; `supplier`-এ `supplier`), `totalCount`, `totalQuantity`, `totalAmount?`, `comparison` |
| `GET reports/commission?groupBy=&from=&to=&page=&all=`  | `date` (ডিফল্ট) \| `month` \| `transaction`                               | `items[].{key,count,amount}` (+ `transaction`-এ `date,note`), `totalAmount`, `totalCount`, `comparison`                                                                                        |
| `GET reports/combined?from=&to=`                        | —                                                                        | `detail`, `totals`, `previous`, `change`, `rows[]`, `transactions?` (নিচে)                                                                                                                     |
| `GET reports/daily-summary?date=`                       | —                                                                        | `orders`, `deliveries`, `collections`, `expenses` (সবই `{count,amount}`), `cash`                                                                                                               |

**আগের সময়ের সঙ্গে তুলনা (`comparison`, "vs last period")**: তারিখের প্রতিটা রিপোর্টে (`sales`, `collections`, `expenses`, `purchases`, `commission`; `combined` ও `fiscal-year`-এ নিচে আলাদা রূপে) মালিকের সিদ্ধান্তে (২০২৬-১২-০৮)। আগের সময় (`previousWindow`):

- এক দিন → আগের দিন;
- মাসের ১ তারিখ থেকে একই মাসের ভেতরে (চলতি মাস বা পুরো মাস) → আগের মাসের ১ তারিখ থেকে একই কয়টা দিন, সেই মাসের শেষ ছাড়িয়ে নয় (১–৯ ডিসেম্বর ↔ ১–৯ নভেম্বর; ১–৩১ মার্চ ↔ ১–২৮ ফেব্রুয়ারি);
- ১ জুলাই থেকে একই অর্থবছরের ভেতরে → এক বছর আগের একই তারিখগুলো (২৯ ফেব্রুয়ারি → ২৮);
- অন্য যেকোনো সময় → ঠিক ততদিন, `from`-এর আগের দিনে শেষ।

```json
"totalCount": 1,
"comparison": {
  "from": "2026-12-08", "to": "2026-12-08",
  "totalAmount": "6000.00", "totalQuantity": "10", "totalCount": 1,
  "change": { "totalAmount": "100.0", "totalQuantity": "100.0", "totalCount": "0.0" }
}
```

- `comparison`-এ আগের সময়ের একই মোট (opening-balances মাসসহ, এই রিপোর্টের নিয়মেই) আর `change`: শতাংশে বদল, এক দশমিক, half up (`"12.5"`, `"-3.0"`); আগের সংখ্যা শূন্য হলে `null` (তুলনা নেই)। হিসাব সার্ভারে, শুধু aggregate দিয়ে (সারি পড়া নয়)।
- ঘর: `sales` → `totalAmount`, `totalQuantity`, `totalCount`; `collections`, `expenses`, `commission` → `totalAmount`, `totalCount`; `purchases` → `totalCount`, `totalQuantity`, `totalAmount` (শেষেরটা `comparison` ও `change` দুই জায়গাতেই শুধু `product.cost.view`)।
- নতুন `totalCount` (রিপোর্টের নিজের সময়ে): `sales`-এ active ডেলিভারি, `collections`-এ আদায়, `expenses`-এ খরচ, `commission`-এ প্রাপ্তির সংখ্যা (opening-balances মাস গোনায় নেই)। গ্রুপের মোটের (`total`, পাতাভাগ) সঙ্গে গুলিয়ে ফেলো না।
- `dues`, `stock`, `stock-movements`-এ তুলনা নেই (স্ন্যাপশট বা টাকার মোট নেই)।

**প্রতিটা লেনদেন আলাদা লাইনে (`groupBy=transaction`)**: দৈনিক রিপোর্টের জন্য। প্রতিটা active রেকর্ড এক সারি, পুরনো থেকে নতুন (তারিখ, তারপর নম্বর)। `key` = রেকর্ডের id; বিক্রয়ে `label` = ডেলিভারির নম্বর, খরচে `label` = ধরনের নাম। `customer`/`supplier` = `{id,code,nameEn,nameBn}` (না পেলে `null`)। মোট (`total*`) অন্য `groupBy`-এর সঙ্গে একই, opening-balances মাসসহ।

**বিক্রয় ও কেনায় `transaction` = প্রতিটা পণ্য-লাইন (২০২৬-১২-০৯ থেকে)**: একটা ডেলিভারি বা কেনায় যতগুলো পণ্য, ততগুলো সারি (একই `code`, `date`, `customer`/`supplier`), ক্রম তারিখ → নম্বর → লাইন। `key` = লাইনের id; `quantity`, `amount` = সেই লাইনের (`lineTotal`); `unitPrice` = লাইনের এককের দাম (টাকা, স্ট্রিং); `product` = `{id,code,nameEn,nameBn,unitKey}` (না পেলে `null`)। `total` (পাতাভাগ) = লাইনের সংখ্যা; `totalCount` আগের মতোই ডেলিভারি/কেনার সংখ্যা। কেনায় `unitPrice`-ও `amount`-এর মতো শুধু `product.cost.view` থাকলে, নইলে সার্ভারে বাদ।

**প্রিন্ট (`all=true`)**: পাতাভাগ-করা প্রতিটা রিপোর্টে (`sales`, `collections`, `dues`, `stock`, `stock-movements`, `expenses?groupBy=transaction`, `purchases`, `commission`) `all=true` দিলে পুরো সময়ের সব সারি এক পাতায়: `page` উপেক্ষিত, উত্তরে `page: 1`, `pageSize: 2000` (সীমা), `total` = সারির সংখ্যা। ২০০০-এর বেশি সারি হলে কেটে দেওয়া নয়, 400 `REPORT_TOO_LARGE` (`field` নেই; `details: { limit: 2000, total }`) — ছোট সময় বেছে নিতে বলো। `all` শুধু `true` বা `false`; অন্য মানে 400 `VALIDATION_FAILED`।

**কেনার রিপোর্ট** (`purchases`): active কেনা। route চায় `report.view` **ও** `purchase.view` (নইলে 403); বস্তা সবাই পায়, `amount`/`totalAmount` (কেনা-দাম) শুধু `product.cost.view` থাকলে — নইলে ঘরটাই সার্ভারে বাদ। `supplier` ও `product` গ্রুপ বস্তার ক্রমে (বেশি আগে), টাকার ক্রমে কখনো নয়, যাতে ক্রম থেকেও দাম বোঝা না যায়। `date` নতুন আগে; `month`-এ `key` = `YYYYMM`, `label` = `YYYY-MM`, নতুন আগে। `product` আসে কেনার লাইন থেকে (`count` = লাইনের সংখ্যা)। `[from, to]`-এর ভেতরের opening-balances মাস (`purchaseAmount`/`purchaseQuantity`) মোটে যোগ হয়, আর `month`-এ নিজের মাসের সারিতে (`count` বাড়ে না); `totalCount` শুধু সফটওয়্যারের কেনা।

**কমিশন রিপোর্ট** (`commission`, owner-only): পাওয়া কমিশন (`commission-entries`), `report.view` **ও** `commission.view`। `date`-এ `key` = তারিখ, `month`-এ `key` = `YYYY-MM` (নতুন আগে), `transaction`-এ প্রতিটা প্রাপ্তি `{key: id, date, amount, note}`। opening-balances মাসের `commissionAmount` মোটে, আর `month`-এ নিজের মাসের সারিতে।

**সম্মিলিত রিপোর্ট** (`combined`): এক সময়ের বিক্রি, কেনা, আদায়, খরচ ও কমিশন একসাথে — দিন, মাস বা অর্থবছরের শিট। পাতাভাগ নেই; কতটা বিস্তারিত, তা সময়ের দৈর্ঘ্যে:

| দিন (`from`–`to`, দুদিকই ধরে) | `detail`      | কী আসে                                                                                |
| ---------------------------- | ------------- | ------------------------------------------------------------------------------------- |
| ১–৭                          | `transaction` | `transactions` (প্রতিটা রেকর্ড এক লাইনে), আর ট্রেন্ড-লাইনের জন্য `rows[]`: প্রতিটা দিন একটা |
| ৮–৯২                         | `day`         | `rows[]`: প্রতিটা দিন একটা (`key` = `YYYY-MM-DD`), খালি দিনসহ, পুরনো আগে                |
| ৯৩+                          | `month`       | `rows[]`: প্রতিটা মাস একটা (`key` = `YYYY-MM`), খালি মাসসহ; অর্থবছরে ১২টা               |

```json
{
  "from": "2026-12-08",
  "to": "2026-12-08",
  "detail": "transaction",
  "totals": {
    "salesAmount": "12000.00",
    "salesQuantity": "20",
    "deliveryCount": 1,
    "collectionAmount": "5000.00",
    "collectionCount": 1,
    "collectionByMethod": [{ "key": "cash", "count": 1, "amount": "5000.00" }],
    "expenseAmount": "800.00",
    "expenseCount": 1,
    "expenseByCategory": [
      { "key": "<categoryId>", "label": "Salary", "count": 1, "amount": "800.00" }
    ],
    "purchaseCount": 2,
    "purchaseQuantity": "300",
    "purchaseAmount": "151000.00",
    "commissionAmount": "1000.00",
    "commissionCount": 1,
    "dueAtEnd": "7000.00",
    "profit": {
      "cogs": "10000.00",
      "grossProfit": "2000.00",
      "netProfit": "2200.00",
      "costComplete": true
    },
    "cash": { "opening": "0.00", "in": "6000.00", "out": "151800.00", "closing": "-145800.00" }
  },
  "previous": {
    "from": "2026-12-07",
    "to": "2026-12-07",
    "salesAmount": "6000.00",
    "salesQuantity": "10",
    "deliveryCount": 1,
    "collectionAmount": "4000.00",
    "collectionCount": 1,
    "expenseAmount": "1000.00",
    "expenseCount": 1,
    "purchaseCount": 1,
    "purchaseQuantity": "100",
    "purchaseAmount": "50000.00",
    "commissionAmount": "500.00",
    "commissionCount": 1
  },
  "change": {
    "salesAmount": "100.0",
    "salesQuantity": "100.0",
    "deliveryCount": "0.0",
    "collectionAmount": "25.0",
    "collectionCount": "0.0",
    "expenseAmount": "-20.0",
    "expenseCount": "0.0",
    "purchaseCount": "100.0",
    "purchaseQuantity": "200.0",
    "purchaseAmount": "202.0",
    "commissionAmount": "100.0",
    "commissionCount": "0.0"
  },
  "rows": [{ "key": "2026-12-08", "salesAmount": "12000.00", "...": "..." }],
  "transactions": {
    "deliveries": [
      {
        "id": "...",
        "code": "DEL-0001",
        "date": "2026-12-08",
        "customer": { "id": "...", "code": "C-00001", "nameEn": "Print Shop", "nameBn": null },
        "quantity": "20",
        "amount": "12000.00"
      }
    ],
    "collections": [
      {
        "id": "...",
        "code": "COL-0001",
        "date": "2026-12-08",
        "customer": { "...": "..." },
        "method": "cash",
        "amount": "5000.00"
      }
    ],
    "expenses": [
      {
        "id": "...",
        "code": "EXP-0001",
        "date": "2026-12-08",
        "category": "Salary",
        "method": "cash",
        "amount": "800.00",
        "note": null
      }
    ],
    "purchases": [
      {
        "id": "...",
        "code": "PUR-0001",
        "date": "2026-12-08",
        "supplier": { "...": "..." },
        "quantity": "200",
        "amount": "100000.00"
      }
    ],
    "commissions": [
      { "id": "...", "date": "2026-12-08", "amount": "1000.00", "note": "Target bonus" }
    ]
  }
}
```

`rows[]`-এর ঘর: `key`, `salesAmount`, `salesQuantity`, `collectionAmount`, `expenseAmount`, `purchaseQuantity?`, `purchaseAmount?`, `commissionAmount?`।

অনুমতি (না থাকলে ঘর বা তালিকাটাই সার্ভারে বাদ, আর সেই অংশ পড়াই হয় না):

| ঘর                                                                                                                                                                                                                                   | অনুমতি               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| `purchaseCount`, `purchaseQuantity`, `rows[].purchaseQuantity`, `transactions.purchases` (আর `previous`/`change`-এর একই নামের ঘর)                                                                                                    | `purchase.view`     |
| `purchaseAmount`, `rows[].purchaseAmount`, `transactions.purchases[].amount` (আর `previous`/`change`-এর একই নামের ঘর)                                                                                                                | `product.cost.view` |
| `commissionAmount`, `commissionCount`, `rows[].commissionAmount`, `transactions.commissions` (আর `previous`/`change`-এর একই নামের ঘর)                                                                                                | `commission.view`   |
| `dueAtEnd`, `advanceAtEnd`                                                                                                                                                                                                           | `customer.due.view` |
| `suppliers` (উত্তরের উপরের স্তরে; নিচে, নতুন ২০২৬-১২-২৪)                                                                                                                                                                                | `supplier.due.view` |
| `profit` (`sales`, `cogs`, `grossProfit`, `expenses`, `commission`, `netProfit`, `cashFlowNet`, `bridge`, `costComplete` — `dashboard/finance-summary`-এর একই হিসাব; পুরো সূত্রটা পর্দায় লিখে দেখানোর জন্য প্রতিটা ঘর আসে, নতুন ২০২৬-১২-০৯) | `profit.view`       |
| `cash` (`opening`, `in`, `out`, `closing` — নগদ, ব্যাংক ও অনির্ধারিত মিলিয়ে, `dashboard/cashbook`-এর একই হিসাব)                                                                                                                        | `cashbook.view`     |

- `previous` = আগের সময়ের (`previousWindow`, উপরে) একই মোট, `from`/`to`-সহ; `change` = `totals`-এর প্রতিটা সংখ্যার শতাংশে বদল (এক দশমিক, আগেরটা শূন্য হলে `null`)। `dueAtEnd`, `profit`, `cash` ও ভাগগুলোর (`collectionByMethod`, `expenseByCategory`) তুলনা নেই।
- `dueAtEnd` / `advanceAtEnd` (**বদলেছে ২০২৬-১২-০৯**): `to`-এর দিন শেষে প্রতিটা গ্রাহকের নিজের ব্যালেন্স (এখনকার ব্যালেন্স থেকে `to`-এর পরের ডেলিভারি বাদ ও আদায় যোগ করে), তারপর ধনাত্মকগুলোর যোগফল `dueAtEnd` আর ঋণাত্মকগুলোর (পরম মান) যোগফল `advanceAtEnd`। একজনের অগ্রিম আরেকজনের বাকি কাটে না। আগে সব গ্রাহকের ব্যালেন্স একসাথে নেট হতো, ফলে বাকি কম দেখাত আর অগ্রিম থাকলে ঋণাত্মকও হতে পারত।
- `suppliers` (**নতুন ২০২৬-১২-২৪**, সব `detail`-এ): `totals{ dueAtStart, advanceAtStart, opening, purchased, paidAtPurchase, paidLater, paid, closing, dueAtEnd, dueCount, advanceAtEnd, advanceCount }` আর `items[{ supplier{id,code,nameEn,nameBn}, opening, purchased, paid, closing }]` (বেশি বাকি আগে; যার চারটাই শূন্য সে নেই; সর্বোচ্চ ২০০০)। `opening`/`closing` চিহ্নসহ (ঋণাত্মক = অগ্রিম), `paid` = `paidAtPurchase` (কেনার সময়) + `paidLater` (পরের পেমেন্ট)। প্রতি সারিতে ও মোটে `opening + purchased − paid = closing`, আর `closing = dueAtEnd − advanceAtEnd`। হিসাব এখনকার ব্যালেন্স থেকে পেছনে গিয়ে, তাই আজ শেষ হওয়া সময়ে `suppliers/summary`-র সঙ্গে হুবহু মেলে। নিষ্ক্রিয় সরবরাহকারীও ধরা। opening-balances-এ টাইপ করা মাস এখানে নেই (ওগুলোর সরবরাহকারী নেই), তাই ওই মাস থাকলে `totals.purchaseAmount` এর চেয়ে বেশি হতে পারে।
- `[from, to]`-এর ভেতরের opening-balances মাস `totals`-এ যোগ হয়, আর `detail=month` হলে নিজের মাসের সারিতে; `day`/`transaction`-এ `openingRow`-এ (একটা আলাদা সারি, `key: "opening"`), যাতে `rows` + `openingRow` = `totals`। সংখ্যাগুলো (`*Count`) শুধু সফটওয়্যারের রেকর্ড।
- `detail=month`-এ প্রথম যে মাসে কোনো রেকর্ড বা opening-balances মাস আছে, তার আগের ফাঁকা মাসগুলো `rows`-এ আসে না (শেষ মাস সবসময় থাকে)। তাই "সব সময়" (`from=2000-01-01`) বছরের পর বছর ফাঁকা মাস দিয়ে শুরু হয় না; মোট বদলায় না।
- `transaction`-এ প্রতিটা তালিকা সর্বোচ্চ ২০০০; কোনোটা বেশি হলে 400 `REPORT_TOO_LARGE` (`details.total` = সবচেয়ে লম্বা তালিকার সংখ্যা, অন্তত ২০০১)।

**বিক্রয় রিপোর্ট** (`sales`): active ডেলিভারির পরিমাণ ও মূল্য, তারিখ/গ্রাহক/পণ্য/ক্যাটাগরি ধরে। `product`/`category`-তে পাতাভাগ মেমরিতে (গ্রুপের সংখ্যা সবসময় পণ্য/ক্যাটাগরির সংখ্যার মধ্যে)।

**`sort`** শুধু `groupBy=customer`-এর জন্য (অন্য `groupBy`-তে উপেক্ষিত): `amount` (ডিফল্ট, আগের মতোই — ডেলিভারির মোট, সব এককসহ) অথবা `quantity` — "কোন গ্রাহক সবচেয়ে বেশি বস্তা কিনেছে" জাতীয় তালিকার জন্য। `sort=quantity`-তে `items[].quantity`/`amount` শুধু ব্যবসার নিজের ডিফল্ট এককের (`GET product-units`-এর `defaultUnitKey`, Akij-এ `bag`) লাইন-আইটেম থেকে, যাতে ভিন্ন একক একসাথে যোগ না হয়; `totalQuantity`/`totalAmount`-ও তখন সেই ফিল্টার করা যোগফল (সব `groupBy`/`sort`-এই `status: active` বাদে বাতিল ডেলিভারি/লাইন কখনো গোনা হয় না)।

**বাকির তালিকা** (`dues`): active গ্রাহক, যার ব্যালেন্স শূন্য নয়, নামের ক্রমে। `dueAmount` ও `advanceAmount` আলাদা (একটা সময় একটাই শূন্য-বহির্ভূত)। `totalDue` = সব active গ্রাহকের ধনাত্মক ব্যালেন্সের যোগ, `totalAdvance` = ঋণাত্মক ব্যালেন্সের যোগের পরম মান — আলাদা যোগ, নেট নয় (`accounts/summary` ও dashboard-এর `customerDue`-এর সঙ্গে একই)। `aging` (`d0To7`, `d8To30`, `d30Plus`): আদায় কোনো ডেলিভারিতে বরাদ্দ হয় না, তাই FIFO হিসাব — শুরুর বাকি সবচেয়ে পুরনো ধরে, গ্রাহকের খাতা পুরনো থেকে নতুন মিলিয়ে; তিন bucket-এর যোগ সবসময় `dueAmount`।

```json
{
  "items": [
    {
      "id": "...",
      "code": "C-00007",
      "nameEn": "City Hardware",
      "currentBalance": "9000.00",
      "dueAmount": "9000.00",
      "advanceAmount": "0.00",
      "aging": { "d0To7": "4000.00", "d8To30": "3000.00", "d30Plus": "2000.00" }
    }
  ],
  "totalDue": "145000.00",
  "totalAdvance": "8000.00",
  "page": 1,
  "pageSize": 10,
  "total": 214
}
```

**দৈনিক সারাংশ** (`daily-summary`): আজকের (না দিলে) অর্ডার, ডেলিভারি, আদায়, খরচ — সংখ্যা ও টাকা। `cash` অংশ (`openingBalance`, `closingBalance`, `net`) শুধু `cashbook.view` থাকলে আসে, সার্ভারে বাদ দেওয়া হয়, frontend-এ লুকানো নয়। এটা ক্যাশ বইকেই ডাকে, তাই ২০২৬-১২-০৯ থেকে এখানেও কমিশন রসিদ ও হাতে বসানো এন্ট্রি গোনা হয় (আগে হতো না)।

### ত্রুটি

| Status | `code` (`field`)                                                         | কখন                                                                       |
| ------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 400    | `EXPENSE_METHOD_UNKNOWN` (`method`)                                      | পদ্ধতি ব্যবসার তালিকায় নেই                                                  |
| 400    | `EXPENSE_CATEGORY_NOT_FOUND_OR_INACTIVE` (`categoryId`)                  | ধরন নেই, অন্য ব্যবসার, বা নিষ্ক্রিয়                                           |
| 400    | `AMOUNT_TOO_SMALL` / `AMOUNT_INVALID` (`amount`)                         | টাকা শূন্য বা তার কম, বা রূপ ভুল                                              |
| 400    | `EXPENSE_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`, `expenseDate`) | তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের                                      |
| 400    | `FROM_INVALID` / `TO_INVALID` (`from` / `to`)                            | তারিখ আসল নয়, বা `to` < `from`                                            |
| 400    | `REPORT_TOO_LARGE` (—, `details: {limit, total}`)                        | প্রিন্টের (`all=true`) বা সম্মিলিত রিপোর্টের লাইনের তালিকায় ২০০০-এর বেশি সারি |
| 404    | `EXPENSE_NOT_FOUND`, `EXPENSE_CATEGORY_NOT_FOUND`                        | নেই বা অন্য ব্যবসার                                                         |
| 409    | `EXPENSE_ALREADY_VOID`                                                   | বাতিল খরচে আবার বদল বা বাতিল                                              |
| 409    | `NAME_EN_DUPLICATE` / `NAME_BN_DUPLICATE` (`nameEn` / `nameBn`)          | এই নামের ধরন আগেই আছে                                                     |

---

## ১৪. হিসাব (Accounts)

ব্যবসার সব টাকার movement এক জায়গায় (general ledger): আদায়, খরচ, কেনা, কমিশন রসিদ — এগুলো নিজ নিজ module থেকেই স্বয়ংক্রিয়ভাবে বসে — আর হাতে দেওয়া entry ও সরবরাহকারীর পেমেন্ট, এই দুটো সরাসরি এখানে। সব পথ `/api/v1/b/:businessSlug/accounts/...`-এর নিচে। `GET reports/dues` (অংশ ১৩) অপরিবর্তিত; `totalDue`/`totalAdvance` এখানে আর তার হিসাব একই উৎস (গ্রাহকের `currentBalance`), কিন্তু এখানে তারিখ-নিরপেক্ষ সার্বক্ষণিক স্নাপশট।

### সারাংশ

**`byType`-এ নতুন (২০২৬-১২-১৬) `capital_in`, `capital_out`, `transfer_in`, `transfer_out`; `GET accounts/ledger?type=`-ও এই চারটা নেয়।**

**নতুন (২০২৬-১২-২১) `method_transfer_in` / `method_transfer_out`:** ব্যবসার নিজের পদ্ধতিগুলোর মধ্যে সরানো (§১৪-গ, `method-transfers`)। `GET accounts/ledger?type=`-এ এই দুটো নেওয়া ও দেখানো যায়, কিন্তু `accounts/summary`-র `totalIn`/`totalOut`/`net` ও `byType` থেকে **বাদ**, কারণ কিছু ঢোকেওনি বেরোয়ওনি। `dashboard/cashbook`-এর নগদ/ব্যাংক বালতিতে এগুলো পড়ে (কোন বালতিতে কত আছে সেটাই বদলায়), তাই বালতিগুলোর যোগফল (`availableCashAndBank`) অপরিবর্তিত।

**`GET accounts/summary?from=&to=`** (`ledger.view`): **`net` হলো নিট নগদ প্রবাহ (টাকা ঢোকা − টাকা বেরোনো), লাভ নয়** — বিক্রির টাকা এতে নেই (শুধু আদায়), আর কেনার পুরো টাকা এতে আছে (গুদামে পড়ে থাকা মালও), তাই একই সময়ে লাভ ধনাত্মক আর এই `net` ঋণাত্মক হওয়া স্বাভাবিক। লাভ আর এই সংখ্যার পুরো পার্থক্যটা `dashboard/finance-summary`-র `cashFlowNet` + `bridge`-এ ভেঙে দেখানো আছে, আর frontend-এ নামটাই "নিট নগদ প্রবাহ"। না দিলে `from`/`to` চলতি মাস। `totalIn`/`totalOut`/`net` তারিখ-সীমার ভেতরের active এন্ট্রি থেকে, **এবং** ওই সীমায় পড়া opening-balance মাসের `collectionAmount`+`commissionAmount` (`totalIn`-এ; টাইপ করা বিক্রি নয়, কারণ লাইভ বিক্রিও টাকা-ঢোকা নয়, শুধু আদায়) ও `purchaseAmount`+`expenseAmount` (`totalOut`-এ)। এই টাইপ করা অংশ `byType`-এর শেষ লাইন `opening_balance`-এ আলাদা দেখায় (**নতুন, ২০২৬-১২-০৯**), তাই `byType`-এর সব `in` যোগ করলে `totalIn` আর সব `out` যোগ করলে `totalOut` হয়। `totalDue`/`totalAdvance` তারিখ-সীমার বাইরে, সার্বক্ষণিক (active গ্রাহকদের `currentBalance` যোগ করে, ধনাত্মক ও ঋণাত্মক আলাদাভাবে, `totalDue`-এ টাইপ করা `dueAmount` কখনো যোগ হয় না: ওটা মাস-শেষের স্ন্যাপশট, যোগ করলে একই বাকি কয়েকবার গোনা হতো)।

```json
{
  "from": "2026-11-01",
  "to": "2026-11-20",
  "totalIn": "9500.00",
  "totalOut": "3000.00",
  "net": "6500.00",
  "totalDue": "145000.00",
  "totalAdvance": "8000.00",
  "byType": [
    { "type": "collection", "in": "9500.00", "out": "0.00" },
    { "type": "expense", "in": "0.00", "out": "2000.00" },
    { "type": "purchase", "in": "0.00", "out": "1000.00" },
    { "type": "commission_receipt", "in": "0.00", "out": "0.00" },
    { "type": "manual", "in": "0.00", "out": "0.00" },
    { "type": "supplier_payment", "in": "0.00", "out": "0.00" },
    { "type": "opening_balance", "in": "0.00", "out": "0.00" }
  ]
}
```

- `byType`-এ ব্যবসার সবরকম ধরন সবসময় থাকে, কোনো এন্ট্রি না থাকলেও (`"0.00"`)। `opening_balance` কোনো ledger এন্ট্রির ধরন নয় (`accounts/ledger`-এর `type` ফিল্টারে নেই): শুধু টাইপ করা মাসগুলোর যোগফল।
- বাতিল (`status: "void"`) হওয়া এন্ট্রি কখনো গোনা হয় না।

### খাতা (ledger)

**`GET accounts/ledger?from=&to=&type=&page=`** (`ledger.view`): না দিলে `from`/`to` চলতি মাস; রেঞ্জের প্রস্থে কোনো সীমা নেই, lifetime পর্যন্ত চাওয়া যায়। পাতাভাগ ১০ সারি, নতুন থেকে পুরনো। `type` ঐচ্ছিক ফিল্টার (`collection` | `expense` | `purchase` | `commission_receipt` | `manual` | `supplier_payment`)।

```json
{
  "items": [
    {
      "id": "...",
      "code": null,
      "type": "collection",
      "direction": "in",
      "amount": "3000.00",
      "method": "bkash",
      "referenceType": "collection",
      "referenceId": "...",
      "entryDate": "2026-11-20",
      "note": null,
      "status": "active",
      "createdBy": { "id": "...", "name": "..." },
      "createdAt": "2026-11-20T10:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 37
}
```

- `referenceType`/`referenceId` উৎস দলিল দেখায় (যেমন `collection`); হাতে দেওয়া entry ও payment-এ `null`।
- `code` (**নতুন, ২০২৬-১২-২৪**): শুধু হাতে দেওয়া (`manual`) সারির ভাউচার নম্বর (`VCH-0001`, ব্যবসার `codePrefixes.voucher`); বাকি সারিতে `null` (সেগুলোর নম্বর উৎস দলিলে)।
- `GET accounts/ledger/:id` (`ledger.view`): একটা সারি, একই রূপে (ভাউচার ছাপার জন্য)। না থাকলে বা অন্য ব্যবসার হলে 404 `LEDGER_ENTRY_NOT_FOUND`।
- উৎস দলিল বাতিল হলে এখানকার এন্ট্রিও `status: "void"` হয় (নিজে বাতিলযোগ্য নয়)।

### হাতে দেওয়া entry

**`POST accounts/entries`** (`ledger.entry.create`; হিসাবরক্ষক)। **`Idempotency-Key` header বাধ্যতামূলক** (না দিলে 400 `IDEMPOTENCY_KEY_REQUIRED`)।

```json
{
  "direction": "in",
  "amount": "500.00",
  "method": "cash",
  "entryDate": "2026-11-20",
  "note": "মালিকের নগদ জমা"
}
```

- `direction`: `"in"` বা `"out"`। `type` সবসময় `"manual"` বসে।
- `entryDate` না দিলে আজ (ব্যবসার সময়-অঞ্চলে); ভবিষ্যৎ নয়; সর্বোচ্চ ৭ দিন আগে, ছাড় নেই।
- `method` ঐচ্ছিক; দিলে ব্যবসার `collectionMethods`-এর একটা হতে হবে।
- একই `Idempotency-Key` দ্বিতীয়বার: 200, নতুন সারি তৈরি হয় না।

### সরবরাহকারীর পেমেন্ট (বন্ধ, ২০২৬-১২-০৯)

**`POST accounts/payments`** (`payment.create`) **এখন বন্ধ:** কিছু না পড়ে বা না লিখে সবসময় 403 `SUPPLIER_PAYMENT_NOT_ALLOWED` দেয় (`payment.create` না থাকলে আগের মতোই সাধারণ 403 `FORBIDDEN`)।

কারণ: কেনা সবসময় সাথে সাথে নগদ/ব্যাংকে পরিশোধ হয়, তাই কেনা সেভ হলেই তার পুরো টাকা খাতায় `out` হিসেবে বসে। এই পেমেন্ট কোনো কেনার সঙ্গে যুক্ত ছিল না, ফলে একই কেনার টাকা দ্বিতীয়বার `out` হয়ে Accounts ও Dashboard-এ দুবার কাটত। আগের `supplier_payment` সারি (যদি থাকে) `accounts/ledger`-এ আগের মতোই পড়া যায় ও গোনা হয়; `npm run ledger:backfill` সেগুলো তালিকায় দেখায়।

### স্বয়ংক্রিয় এন্ট্রি

নিচের প্রতিটা নিজের module-এর create/void-এর একই transaction-এ, কোনো আলাদা call নয়:

| উৎস                                    | `type`               | `direction` |
| -------------------------------------- | -------------------- | ----------- |
| আদায় (`collection`) তৈরি               | `collection`         | `in`        |
| খরচ (`expense`) তৈরি                   | `expense`            | `out`       |
| কেনা (`purchase`) তৈরি                 | `purchase`           | `out`       |
| কমিশন রসিদ (`commission_receipt`) তৈরি | `commission_receipt` | `in`        |

আদায়/খরচ/কেনা বাতিল হলে সংশ্লিষ্ট এন্ট্রি `status: "void"` হয়ে যায় (নতুন উল্টো এন্ট্রি নয়)।

কেনা, আদায় ও খরচ **সংশোধন** হলে (সরাসরি বা অনুমোদিত অনুরোধে) তার এন্ট্রির `amount`, `method` ও `entryDate` একই সারিতে হালনাগাদ হয়, নতুন সারি তৈরি হয় না: তারিখ বদলালে এন্ট্রি দলিলের নিজের মাসে যায়, পদ্ধতি বদলালে টাকা `dashboard/cashbook`-এর পুরনো বালতি (নগদ/ব্যাংক) থেকে বেরিয়ে নতুনটায় যায়। সক্রিয় এন্ট্রি না থাকলে (ledger চালুর আগের দলিল) একটা যোগ হয়। **আদায় ও খরচে এটা ২০২৬-১২-০৯ থেকে**; আগে সংশোধিত আদায়/খরচে `accounts/summary`, `accounts/ledger` ও `dashboard/cashbook` পুরনো টাকা, তারিখ ও পদ্ধতিই দেখাত, যদিও ক্যাশ বই ও রিপোর্ট নতুন মান দেখাত।

পুরনো ডেটা মেলাতে `npm run ledger:backfill -- --business <slug>` (ডিফল্ট dry-run, কিছু লেখে না): এন্ট্রি-ছাড়া দলিলের এন্ট্রি যোগ করে, পুরনো মান থাকা এন্ট্রি হালনাগাদ করে; `--commit --fingerprint <মান>`-এ লেখে, `--rollback <run id>`-এ যোগ করা সারি বাতিল করে। বিস্তারিত `DECISIONS.md`-এ। আগে এটা হতো না — সংশোধিত কেনায় `accounts/summary` ও `accounts/ledger` পুরনো টাকাই দেখাত, যদিও ক্যাশ বই (যা কেনার সারি সরাসরি গোনে) নতুন টাকা দেখাত।

### ত্রুটি

| Status | `code` (`field`)                                                         | কখন                                              |
| ------ | ------------------------------------------------------------------------ | ------------------------------------------------ |
| 400    | `IDEMPOTENCY_KEY_REQUIRED` (`Idempotency-Key`)                           | `entries`/`payments`-এ header নেই                |
| 400    | `AMOUNT_TOO_SMALL` (`amount`)                                            | টাকা শূন্য বা তার কম                               |
| 400    | `LEDGER_ENTRY_METHOD_UNKNOWN` (`method`)                                 | পদ্ধতি ব্যবসার তালিকায় নেই                         |
| 400    | `ENTRY_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`, `entryDate`)     | তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের             |
| 400    | `PAYMENT_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`, `paymentDate`) | পেমেন্ট বন্ধ থাকায় এখন আর আসে না                   |
| 403    | `SUPPLIER_PAYMENT_NOT_ALLOWED`                                           | `POST accounts/payments`: সরবরাহকারীর পেমেন্ট বন্ধ |
| 400    | `FROM_INVALID` / `TO_INVALID` (`from` / `to`)                            | তারিখ আসল নয়, বা `to` < `from`                   |

---

## ১৪-ক. ড্যাশবোর্ড: নগদ অবস্থান ও মাসিক সারসংক্ষেপ

ড্যাশবোর্ডের জন্য শুধু-পড়া সমষ্টি। প্রতিটা সংখ্যা সক্রিয় (`active`) সারির যোগফল; বাতিল সারি কখনো গোনা হয় না। তারিখ ব্যবসার সময়-অঞ্চলে (Asia/Dhaka)। নতুন কোনো নিয়ম বা হিসাবের পদ্ধতি এখানে নেই: মূল বই (`accounts/ledger`) আর বিদ্যমান মডিউলের সারি থেকে সরাসরি গোনা।

### `GET dashboard/cashbook?from=&to=` (`cashbook.view`)

নগদ, ব্যাংক ও পদ্ধতিহীন সারির আলাদা অবস্থান। `from`/`to` না দিলে চলতি মাস।

- **নগদ** = ব্যবসার `cashMethodKeys` (ডিফল্ট `cash`)। **ব্যাংক** = বাকি সব পদ্ধতি (bkash, nagad, bank, cheque…)।
- **পদ্ধতিহীন** (`method` নেই, যেমন কমিশন রসিদ) আলাদা; নগদ বা ব্যাংকে যোগ হয় না। opening-balances-এর মাসগুলোর (`collectionAmount`+`commissionAmount` ইন, `purchaseAmount`+`expenseAmount` আউট; টাইপ করা বিক্রি টাকা-ঢোকা নয়, লাইভ বিক্রির মতোই) কোনো পদ্ধতি জানা নেই, তাই এগুলোও এখানেই যোগ হয় (`from`-এর আগের মাস `opening`-এ, `[from, to]`-এর ভেতরের মাস `in`/`out`-এ)।
- `opening` = `from`-এর আগের সব active সারির নিট (in − out); `closing` = `opening + in − out`।
- `collectionsIn` = শুধু আদায় (`collection`) থেকে আসা টাকা; `in` = সব টাকা ঢোকা (আদায়, কমিশন রসিদ, হাতে দেওয়া entry)।
- `availableCashAndBank` = `cash.closing + bank.closing + unassigned.closing`, অর্থাৎ ব্যবসার হাতে থাকা সব টাকা। **বদলেছে:** আগে পদ্ধতিহীন এতে ছিল না, ফলে মালিকের টাইপ করা মাসের টাকা কোথাও দেখা যেত না।

```json
{
  "from": "2026-11-01",
  "to": "2026-11-26",
  "cash": {
    "opening": "12000.00",
    "collectionsIn": "3000.00",
    "in": "3000.00",
    "out": "1200.00",
    "closing": "13800.00"
  },
  "bank": {
    "opening": "5000.00",
    "collectionsIn": "500.00",
    "in": "500.00",
    "out": "150.00",
    "closing": "5350.00"
  },
  "unassigned": {
    "opening": "300.00",
    "collectionsIn": "0.00",
    "in": "250.00",
    "out": "0.00",
    "closing": "550.00"
  },
  "availableCashAndBank": "19700.00"
}
```

### `GET dashboard/overview?dayFrom=&dayTo=&monthFrom=&monthTo=&prevFrom=&prevTo=&fiscalFrom=&fiscalTo=&fiscalYear=&part=` (`report.view`)

**নতুন, ২০২৬-১২-১৩।** Dashboard-এর প্রথম পর্দার সব সংখ্যা এক অনুরোধে (আগে প্রায় ১২টা আলাদা)। কিছু নতুন হিসাব নেই: প্রতিটা অংশ **নিজের endpoint-এর হুবহু উত্তর**, যে window ব্রাউজার নিজে নাম দেয় তার জন্য, আর সেই endpoint-এর একই ঘর-অনুমতিতে ছাঁটা। পুরনো endpoint-গুলো আগের মতোই আছে।

সব নয়টা query ঘর বাধ্যতামূলক (`YYYY-MM-DD`; `fiscalYear` পূর্ণসংখ্যা, ২০০১–২১০০): `day*` আজকের, `month*` চলতি মাসের, `prev*` তুলনার মাসের, `fiscal*` অর্থবছরের শুরু থেকে আজ। `fiscalYear` চার্টের অর্থবছর; এর আগের বছরও আসে। উত্তর:

```json
{
  "kpis": { "day": { "current": {…} }, "month": { "current": {…} }, "fiscal": { "current": {…} } },
  "finance": { "day": {…}, "month": {…}, "previous": {…}, "fiscal": {…} },
  "monthlySeries": { "thisFiscalYear": {…}, "lastFiscalYear": {…} },
  "settings": { "monthlyPurchaseTargetBags": null },
  "commissionSeries": { "thisFiscalYear": {…}, "lastFiscalYear": {…} },
  "cashbook": {…}
}
```

- `kpis.*` = `GET dashboard/kpis`, `finance.*` = `GET dashboard/finance-summary`, `monthlySeries.*` = `GET dashboard/monthly-series?fiscalYear=`, `settings` = `GET dashboard/settings`, `commissionSeries.*` = `GET dashboard/commission-series?fiscalYear=`, `cashbook` = `GET dashboard/cashbook` (`month` window)।
- `commissionSeries` শুধু `commission.view` (owner-only) থাকলে আসে; `cashbook` শুধু `cashbook.view` থাকলে। না থাকলে ঘরটাই নেই (খালি নয়) এবং সেটা গণনাও হয় না। বাকি ঘরের ভেতরে লুকানো ফিল্ড (`profit.view` ইত্যাদি) আলাদা endpoint-এর মতোই সার্ভারে বাদ যায়।
- **`part` (ঐচ্ছিক, ২০২৬-১২-১৩):** `core` = `finance` ছাড়া সব (হালকা, তাই সংখ্যা আগে আসে), `finance` = শুধু `finance` (ভারী: চার window-র finance-summary)। না দিলে দুটোই। দুই অংশ জোড়া দিলে পুরো উত্তরের সমান; অনুমতির নিয়ম দুই অংশেই একই। অন্য মান হলে 400 `VALIDATION_FAILED`। কারণ: ভারী অংশ হালকা অংশের সংখ্যা আটকে রাখত। একই অনুরোধের ভেতরে window-নিরপেক্ষ পাঠ (বাকির যোগফল, ক্রেডিট সীমা, পণ্যের স্টক, একই তারিখের স্টক-মূল্য) একবারই হয়; ফল একই।
- ত্রুটি: ঘর না দিলে বা ভুল তারিখ হলে 400 `VALIDATION_FAILED`; `report.view` না থাকলে 403। একটা অংশ ব্যর্থ হলে পুরোটাই ব্যর্থ (আংশিক উত্তর নেই), তাই frontend তখন আলাদা endpoint-এ ফিরে যায়।

### `GET dashboard/kpis?from=&to=` (`report.view`)

ড্যাশবোর্ডের KPI কার্ডের চারটা সংখ্যা এক কলে, একটা সময়ের (`from`/`to`)। আগে প্রতিটা সংখ্যার জন্য আলাদা রিপোর্ট কল লাগত। `from`/`to` না দিলে চলতি মাস। **কোনো তুলনার সময় নেই**: `prevFrom`/`prevTo` ও উত্তরের `previous` তুলে দেওয়া হয়েছে (মালিকের নির্দেশে, KPI কার্ডে গত মাস/গতকালের সঙ্গে তুলনা নেই); `prevFrom`/`prevTo` পাঠালে এখন অন্য সব অজানা প্যারামিটারের মতো 400 `NOT_ALLOWED`। তাই **ডিপ্লয়ের ক্রম: আগে frontend, পরে API**।

- `collection`: আদায় (active), `sales`: active ডেলিভারির মূল্য, `salesQuantity`: ডেলিভারি হওয়া বস্তা। তিনটাই `reports/collections` ও `reports/sales`-এর `totalAmount` / `totalQuantity`-এর সমান।
- **শুরুর হিসাবের মাস** (অংশ ১৪-খ): যে মাসের ১ তারিখ `[from, to]`-এর ভেতরে পড়ে, তার `collectionAmount`, `salesAmount`, `salesQuantity` ও `purchaseQuantity` চারটা ঘরেই যুক্ত হয় (আগে যুক্ত হতো না)। তাই "All Time" আর অর্থবছরের window খাতার সঙ্গে মেলে; "আজ" বা মাসের মাঝের window কোনো টাইপ করা মাস ছোঁয় না।
- `purchaseQuantity`: কেনা বস্তা, `purchases/summary`-র `totalQuantity`-র সমান। শুধু `purchase.view` থাকলে উত্তরে আসে; না থাকলে ঘরটাই থাকে না (রিপোর্ট দেখার অনুমতি আছে এমন হিসাবরক্ষকের জন্যও না)।

```json
{
  "current": {
    "from": "2026-11-01",
    "to": "2026-11-27",
    "collection": "325750.00",
    "sales": "485200.00",
    "salesQuantity": "1250.000",
    "purchaseQuantity": "980.000"
  }
}
```

ত্রুটি: `from`/`to` ভুল 400 (`FROM_INVALID` / `TO_INVALID`); অনুমতি নেই 403 `ACCESS_DENIED`। (`PREV_*` code আর আসে না; নিচের তালিকায় শুধু ইতিহাস হিসেবে আছে, অন্য অর্থে ব্যবহার হবে না।)

### `GET dashboard/monthly-series?year=` বা `?fiscalYear=` (`report.view`)

একটা বছরের ১২ মাস: আদায়, বিক্রয় (সক্রিয় ডেলিভারির মূল্য), বিক্রয়ের বস্তা, কেনার বস্তা। ভবিষ্যৎ মাসও ০ হিসেবে আসে (কোনো আলাদা ধরন নেই)।

- **বছর বাছা:** `year` = ক্যালেন্ডার বছর, মাস জানুয়ারি → ডিসেম্বর ক্রমে। `fiscalYear` = অর্থবছর, মাস **জুলাই → জুন** ক্রমে (`fiscalYear=2026`: `2026-07` … `2027-06`; মাসের key সবসময় ক্যালেন্ডার `YYYY-MM`)। কোনোটাই না দিলে চলতি ক্যালেন্ডার বছর (ব্যবসার সময়-অঞ্চল)। দুটোরই সীমা ২০০০–২১০০, বাইরে 400 `VALIDATION_FAILED`। দুটো একসাথে দিলে 400 `FISCAL_YEAR_NOT_ALLOWED` (`fiscalYear`)।
- উত্তরে শুধু যেটা চাওয়া হয়েছে সেই ঘর থাকে: `year` অথবা `fiscalYear`।
- `purchaseAmount` (কেনার মোট টাকা) শুধু `product.cost.view` থাকলে উত্তরে আসে; না থাকলে ঘরটাই থাকে না।
- ওই ১২ মাসের যে মাসগুলোর opening-balances সারি আছে, তার `salesAmount`/`salesQuantity`/`purchaseAmount`/`purchaseQuantity` সেই মাসের ঘরে যুক্ত হয় (period ক্যালেন্ডার `YYYYMM`, তাই অর্থবছরের জানুয়ারি পরের ক্যালেন্ডার বছরের ঘরে বসে)। `collectionAmount` সেই মাসের `collection`-এও যুক্ত হয়।

```json
{
  "year": 2026,
  "months": [
    {
      "month": "2026-01",
      "collection": "0.00",
      "sales": "0.00",
      "salesQuantity": "0.000",
      "purchaseQuantity": "0.000",
      "purchaseAmount": "0.00"
    },
    {
      "month": "2026-11",
      "collection": "325750.00",
      "sales": "485200.00",
      "salesQuantity": "1250.000",
      "purchaseQuantity": "980.000",
      "purchaseAmount": "310000.00"
    }
  ]
}
```

`?fiscalYear=2026`:

```json
{
  "fiscalYear": 2026,
  "months": [
    {
      "month": "2026-07",
      "collection": "0.00",
      "sales": "0.00",
      "salesQuantity": "0.000",
      "purchaseQuantity": "0.000",
      "purchaseAmount": "0.00"
    },
    {
      "month": "2027-06",
      "collection": "0.00",
      "sales": "0.00",
      "salesQuantity": "0.000",
      "purchaseQuantity": "0.000",
      "purchaseAmount": "0.00"
    }
  ]
}
```

### `GET dashboard/commission-series?year=` বা `?fiscalYear=` (`commission.view`, owner-only)

কমিশনে পাওয়া টাকার মাসওয়ারি হিসাব (`received` = entry-র `amount`, `receivedDate`-এর মাসে ধরা)। `yearReceived` = চাওয়া ১২ মাসের মোট (ক্যালেন্ডার বা অর্থবছর), `lifetimeReceived` = সব সময়ের মোট। ওই ১২ মাসের opening-balances মাসগুলোর `commissionAmount` সেই মাসের ঘরে ও `yearReceived`-এ যুক্ত হয়; প্রতিটা মাসের (সব বছরের) `commissionAmount`-এর lifetime যোগফল `lifetimeReceived`-এও যুক্ত হয়। `year` / `fiscalYear`-এর নিয়ম, মাসের ক্রম ও ত্রুটি `monthly-series`-এর মতোই (৩০ জুনের entry এক অর্থবছরে, ১ জুলাইয়েরটা পরেরটায়)।

```json
{
  "year": 2026,
  "months": [{ "month": "2026-11", "received": "350000.00" }],
  "yearReceived": "2100000.00",
  "lifetimeReceived": "2100000.00"
}
```

`?fiscalYear=2026`: `{ "fiscalYear": 2026, "months": [ { "month": "2026-07", … }, …, { "month": "2027-06", … } ], "yearReceived": "…", "lifetimeReceived": "…" }`

এই তিনটা endpoint-এ কোনো লেখা নেই, কোনো Idempotency-Key নেই। ত্রুটি: `from`/`to` ভুল বা অজানা তারিখ 400 (`FROM_INVALID` / `TO_INVALID`), `year` / `fiscalYear` সীমার বাইরে 400 `VALIDATION_FAILED` (`year` / `fiscalYear`), দুটো একসাথে 400 `FISCAL_YEAR_NOT_ALLOWED` (`fiscalYear`), অনুমতি নেই 403 `ACCESS_DENIED`।

---

### `GET dashboard/finance-summary?from=&to=` (`report.view`)

আর্থিক সারসংক্ষেপের সব সংখ্যা একটা কলে, যাতে একই সময়ের দুটো ঘর কখনো আলাদা কথা না বলে। `from`/`to` না দিলে চলতি মাস।

**মোট লাভ = বিক্রয় − বিক্রিত পণ্যের ক্রয়মূল্য (`cogs`)। নিট লাভ = বিক্রয় − `cogs` − খরচ + পাওয়া কমিশন।**

**নিট লাভ ≠ নিট নগদ প্রবাহ, আর সেটা ভুল নয়** (নতুন ২০২৬-১২-০৯): `cashFlowNet` ঘরে একই সময়ের **টাকা ঢোকা − টাকা বেরোনো** আসে, অর্থাৎ `accounts/summary`-র `net`-এর হুবহু সমান সংখ্যা, আর `bridge` ঘরে পুরো পার্থক্যটা কী দিয়ে তৈরি:

```
netProfit − bridge.creditSales − bridge.stockBuildUp − bridge.manualNet + bridge.financingNet = cashFlowNet   (হুবহু, পয়সাসহ)
```

| ঘর                    | মানে                                                                            | হিসাব                                                             |
| --------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `bridge.creditSales`  | বাকিতে বিক্রি — ডেলিভারি হয়েছে, টাকা আসেনি                                       | `sales − collection`                                              |
| `bridge.stockBuildUp` | গুদামে জমা মাল — টাকা বেরিয়েছে, এখনো খরচ নয়                                      | খাতার `purchase` + `supplier_payment` − `cogs`                    |
| `bridge.manualNet`    | Accounts পেজে হাতে বসানো এন্ট্রি, যা লাভের হিসাবে নেই                             | `manual` out − `manual` in                                        |
| `bridge.financingNet` | পুঁজি ঢোকা/বেরোনো ও অন্য ব্যবসার সাথে টাকা সরানো (নতুন ২০২৬-১২-১৬): লাভও নয়, মালও নয় | (`capital_in` + `transfer_in`) − (`capital_out` + `transfer_out`) |

টাইপ করা মাসের কেনা দুই দিকেই (ওই মাসের cost হিসেবে আর নগদ out হিসেবে) থাকে, তাই এই অভেদে কাটাকাটি হয়ে যায়। `bridge`-এর কেনা ও সরবরাহকারী পেমেন্ট **খাতা** থেকে (Accounts পেজের মতো), উপরের `totalPurchase` কার্ডের মতো `purchases` টেবিল থেকে নয়। অভেদটা টেস্টে বাঁধা (`test/profit-and-cash-agree.e2e-spec.ts`)।

- **বিক্রয় ডেলিভারির দিনে**: অর্ডার বা ইনভয়েসে নয়; আংশিক ডেলিভারিতে শুধু যতটুকু পৌঁছেছে। মাসিক ও দৈনিক সংখ্যা ডেলিভারির তারিখে, কেনার তারিখে নয়।
- **কেনার পুরো টাকা লাভ থেকে বাদ যায় না**: গুদামে পড়ে থাকা বস্তা খরচ নয়, সম্পদ। শুধু যা ডেলিভারি হয়েছে তা-ই বাদ যায়, প্রতিটা বস্তা যে কেনার ব্যাচ থেকে এসেছে সেই ব্যাচের দামে (FIFO)। প্রতিটা ডেলিভারি লাইনে জমা থাকা সেই খরচ (`delivery_items.cost_amount`), সঙ্গে এই সময়ে বসা কোনো সংশোধন (`inventory_cost_corrections`)।
- **আদায় ও বাকি লাভের হিসাবে নেই**: টাকা ঢোকা মানে আয় নয়, আর পাওনা মানে খরচ নয়। দুটোই শুধু দেখানোর জন্য; আদায় ডেলিভারির খরচ বদলায় না।
- **কমিশন আলাদা আয়**: বিক্রয়ে মেশে না, শুধু পাওয়া কমিশন (`commission_receipt`) একবার যোগ হয়।
- **opening-balances-এর মাসগুলো** (`[from, to]`-এর ভেতরে পড়লে): `salesAmount`→`sales`, `purchaseAmount`→`totalPurchase`, `expenseAmount`→`expenses`, `commissionAmount`→`commissionReceived`। এই মাসগুলোর কোনো ডেলিভারি-লাইন বা FIFO খরচ নেই, তাই তাদের অংশের লাভ আনুমানিক: `sales − purchase` (ওই মাসের নিজের কেনার টাকাকে cost ধরে), আসল `cogs` দিয়ে না। `costComplete` শুধু আসল ডেলিভারি-লাইনের সম্পূর্णতা দেখায়, এই আনুমানিক অংশ নয়। `collectionAmount` `collection`-এ যুক্ত হয় (লাভে নয়), `purchaseQuantity` `purchaseQuantity`-তে। **`customerDue`-তে টাইপ করা `dueAmount` কখনো যোগ হয় না**: `dueAmount` মাস-শেষের স্ন্যাপশট, যোগ করলে একই বাকি বারবার গোনা হতো; `customerDue` শুধু active গ্রাহকদের এখনকার ব্যালেন্সের যোগফল (প্রতিটা গ্রাহক শুরু করেন নিজের `openingBalance` নিয়ে)।

`cogs`, `grossProfit`, `netProfit`, `cashFlowNet`, `bridge`, `totalPurchase`, `currentStockValue`, `openingStockValue`, `closingStockValue`, `uncostedQuantityDelivered`, `uncostedQuantityOnHand`, `uncostedDeliveryLines`, `productsWithUnknownCostStock`, `costComplete` শুধু `profit.view` (owner-only) থাকলে উত্তরে আসে; `purchaseQuantity` শুধু `purchase.view` থাকলে; **`customerCreditLimit` শুধু `customer.due.view` থাকলে** (নতুন ২০২৬-১২-১২); **`commissionReceived` শুধু `commission.view` (owner-only) থাকলে** (সংশোধন ২০২৬-১২-১০: আগে সব `report.view` ইউজার কমিশনের অঙ্কটা দেখতেন, যা CLAUDE.md-র নিয়ম — "কমিশন owner-only" — ভাঙত)। না থাকলে ঘরগুলো থাকেই না, বাকি সারসংক্ষেপ আসে।

```json
{
  "from": "2026-11-01",
  "to": "2026-11-27",
  "sales": "485200.00",
  "collection": "325750.00",
  "customerDue": "275000.00",
  "customerCreditLimit": "400000.00",
  "supplierCreditLimit": "1500000.00",
  "expenses": "95000.00",
  "commissionReceived": "125000.00",
  "totalPurchase": "310000.00",
  "purchaseQuantity": "540.000",
  "currentStockQuantity": "980.000",
  "currentStockValue": "588000.00",
  "openingStockQuantity": "620.000",
  "closingStockQuantity": "980.000",
  "openingStockValue": "356000.00",
  "closingStockValue": "588000.00",
  "cogs": "454750.00",
  "grossProfit": "30450.00",
  "netProfit": "60450.00",
  "cashFlowNet": "45750.00",
  "bridge": {
    "creditSales": "159450.00",
    "stockBuildUp": "-144750.00",
    "manualNet": "0.00",
    "financingNet": "0.00"
  },
  "uncostedQuantityDelivered": "0.000",
  "uncostedQuantityOnHand": "0.000",
  "uncostedDeliveryLines": 0,
  "productsWithUnknownCostStock": 0,
  "costComplete": true
}
```

- **`supplierCreditLimit`** (নতুন ২০২৬-১২-২৪) = সব _active_ সরবরাহকারীর `creditLimit`-এর যোগফল, `null` যোগে ০; এটাও সময়-সীমার নয়। শুধু `supplier.due.view` থাকলে আসে।
- **`customerCreditLimit`** = সব _active_ গ্রাহকের `creditLimit`-এর যোগফল, `customerDue`-র একই ভিত্তি; `creditLimit: null` (সীমা নেই) যোগে ০। `customerDue` এখনকার ব্যালেন্স, তাই এটাও সময়-সীমার নয়। dashboard এ দুটো তুলনা করে: `customerDue > customerCreditLimit` হলে লাল সংকেত। সীমাহীন গ্রাহকের বাকি `customerDue`-তে থাকে কিন্তু এই যোগে নয়।
- **মজুদের হিসাব মেলে**: `শুরুর মূল্য + এই সময়ে কেনা − cogs ± সমন্বয় = শেষ মূল্য`। এক মাসের শেষ পরের মাসের শুরু; মাস বদলালে খরচ শূন্য হয় না। `openingStock*` মানে `from`-এর আগের দিনের শেষ, `closingStock*` মানে `to`-এর শেষ। `*StockQuantity` সব স্টকের (stock movements থেকে); `*StockValue` শুধু জানা-দামের ব্যাচের (দাম অজানা বস্তার মূল্য বসে না)।
- **`costComplete: false`** মানে এই সময়ে এমন বস্তা ডেলিভারি হয়েছে যার ক্রয়মূল্য জানা নেই (দাম ছাড়া স্টক সমন্বয়ে ঢোকা, বা ব্যাচ-ব্যবস্থার আগের স্টক)। তখন `cogs` অসম্পূর্ণ, `grossProfit`/`netProfit` বেশি দেখাচ্ছে — যাচাই-করা নয়। `uncostedQuantityDelivered` (বস্তা) ও `uncostedDeliveryLines` (লাইন) দেখায় কতটা। frontend তখন সতর্কতা দেখায়; শূন্য `cogs`-কে যাচাই-করা ফল বলে দেখায় না। কোনো দাম বানিয়ে বসানো হয় না।

### `GET dashboard/settings` (`report.view`) ও `PUT dashboard/settings` (`dashboard.settings.manage`, owner-only)

মালিকের ড্যাশবোর্ড-পছন্দ। এখন শুধু মাসিক কেনার লক্ষ্যমাত্রা; পরে আরও পছন্দ এলে একই ঘরে বসবে, যাতে frontend এক কলেই সব পায়। মান রাখা হয় `businesses.config` JSONB-এর `dashboard` namespace-এ, তাই নতুন migration লাগে না।

- **GET** — যে কেউ ড্যাশবোর্ড দেখেন (`report.view`) তিনি এই সংখ্যাটাও পান, যাতে কর্মচারীরাও "আজকের কেনা লক্ষ্যের কতটা হলো" দেখতে পান। লেখা শুধু owner-only।
- **PUT body**: `{ "monthlyPurchaseTargetBags": 40000 }` — ১ থেকে ৯,৯৯৯,৯৯৯ পূর্ণ বস্তা। `null` দিলে লক্ষ্য মুছে যায়। `0`, ভগ্নাংশ বা সীমার বাইরের মান 400 `VALIDATION_FAILED`। ঘরটা না পাঠালে 400। লেখা audit-এ যায় (`dashboard_settings.updated`, আগের/পরের মান)।
- **Response (দুই endpoint-এই)**:

```json
{ "monthlyPurchaseTargetBags": 40000 }
```

লক্ষ্য সেট করা না থাকলে `null` আসে; frontend-এর progress বার তখন লুকানো থাকে।

ত্রুটি: অনুমতি নেই 403 `ACCESS_DENIED`; body-র মান ভুল 400 `VALIDATION_FAILED` (`monthlyPurchaseTargetBags`)।

### মজুদের মূল্য: FIFO, ক্রয়-ব্যাচ ধরে

আগের চলমান-গড় পদ্ধতি বদলে FIFO (First In, First Out) এসেছে (কারণ ও সিদ্ধান্ত `DECISIONS.md`-তে)। শারীরিকভাবে গুদামে বস্তা মেশানো থাকতে পারে; FIFO শুধু হিসাবের বণ্টন।

- **প্রতিটা কেনার লাইন নিজেই একটা ব্যাচ** (`inventory_batches`): নিজের পণ্য, তারিখ, পরিমাণ, প্রতি বস্তার দাম, বাকি পরিমাণ। নতুন কেনা আগের ব্যাচের দাম মেশায় না বা বদলায় না। যা প্রথম এন্ট্রি হয়েছিল (`original*`) তা চিরকাল থাকে (ডেটাবেস trigger-এ আটকানো); সংশোধনের পর চলতি মান আলাদা কলামে।
- **ডেলিভারি সবচেয়ে পুরনো ব্যাচ থেকে নেয়**। উদাহরণ: ব্যাচ A ১০০ বস্তা × ৫৭০, ব্যাচ B ১০০ বস্তা × ৫৮০; ১২০ বস্তা ডেলিভারি → A থেকে ১০০ (৫৭,০০০) + B থেকে ২০ (১১,৬০০) = **৬৮,৬০০**; A-তে ০, B-তে ৮০ বাকি, মূল্য **৪৬,৪০০**। ডেলিভারি লাইন কোন ব্যাচ থেকে কত বস্তা নিয়েছে তা `delivery_item_allocations`-এ জমা থাকে (শুধু-যোগ-হয়)।
- **বিক্রয়মূল্য ক্রয়মূল্যের উপর নির্ভর করে না**: লাইনের বিক্রয়মূল্য ব্যাচগুলোর মধ্যে বস্তার অনুপাতে ভাগ হয় (উপরের উদাহরণে ১০০/১২০ ও ২০/১২০), পয়সার অবশিষ্ট শেষ ব্যাচে; যোগফল ঠিক লাইনের মোট।
- **ডেলিভারির খরচ জমে যায়**: লাইনে `unit_cost`/`cost_amount` বসে যায় (= ওই ডেলিভারি নিজে যা নিয়েছে) এবং পরের কেনা তা কখনো বদলায় না।
- **দাম ছাড়া বস্তা** (স্টক সমন্বয়ে "পাওয়া", ব্যাচ-ব্যবস্থার আগের স্টক): দাম-অজানা ব্যাচ। নিজের পালায় (পুরনো আগে) ডেলিভারি হয়, স্টক থাকলে বাধা নেই; তবে সেই অংশের খরচ `null` (কখনো শূন্য নয়), লাইনের `uncostedQuantity` বাড়ে, আর খরচ, লাভ ও ব্যাচ অসম্পূর্ণ/যাচাইহীন দেখায়। পরের কেনা এদের দাম বসায় না।
- **হিসাবের ক্রম ব্যবসার তারিখ অনুযায়ী** (একই দিনে হলে এন্ট্রির ক্রমে)।
- **পুরনো কেনা সংশোধন (দাম/পরিমাণ/তারিখ), কেনা বাতিল, পুরনো তারিখের কেনা বা ডেলিভারি**: কোনো মূল রেকর্ড বদলায় না। ইতিহাস আবার তারিখের ক্রমে FIFO-তে হিসাব হয়; ডেলিভারি লাইনের দেখানো খরচ ও আগের allocation যেমন ছিল তেমনই থাকে, আর পার্থক্যটা শুধু-যোগ-হওয়া `adjustment` allocation ও একটা `inventory_cost_corrections` সারি (`cogs_delta`, `stock_value_delta`, `kind`, `reason`) হয়ে **সংশোধনের দিনের** তারিখে বসে — যেভাবে এই সিস্টেমে সব উল্টো এন্ট্রি বাতিলের তারিখে বসে। ফলে বন্ধ হয়ে যাওয়া মাসের রিপোর্ট আর বদলায়; ঢুকে যায় যে মাসে সংশোধন হলো সেই মাসে। বিক্রয়মূল্য বদলায় না, শুধু ব্যাচগুলোর মধ্যে সরে যায়।
- **ডেলিভারি বাতিল বা কমলে** বস্তা যে ব্যাচ থেকে বেরিয়েছিল ঠিক সেই ব্যাচেই, যে দামে বেরিয়েছিল সেই দামে ফেরত ঢোকে (`reversal` সারি)।
- **ব্যবসার তারিখের ক্রমে স্টক ঋণাত্মক হয়ে গেলে** (যে কেনা মাল দিয়েছে তার আগের তারিখে ডেলিভারি) কাজটা 409 `BACKDATED_STOCK_NEGATIVE` দিয়ে আটকে যায় (`details`: `productId`, `date`, `shortfall`) — আন্দাজে কোনো দাম বসানো হয় না।

**ব্যাচ-ব্যবস্থার আগের ডেটা**: migration শুধু খালি টেবিল যোগ করে, কোনো সারি বদলায় না, কোনো ব্যাচ বানায় না। তার আগের স্টক "ব্যাচহীন" (দাম অজানা, সবচেয়ে পুরনো বলে আগে বেরোয়)। ইতিহাস থেকে ব্যাচ গড়তে: `npm run inventory:fifo-backfill -- --business <slug>` — **ডিফল্ট dry-run, কিছু লেখে না**; পণ্য-ভিত্তিক রিপোর্ট দেয় (গড়া ব্যাচ, ছোঁয়া ডেলিভারি লাইন, আগের ও পরের cogs/নিট লাভ, বাকি স্টক ও মূল্য, উদ্ধার-অযোগ্য ও অস্পষ্ট অংশ) আর একটা `fingerprint`। `--commit --fingerprint <মান>` তখনই চলে যখন সদ্য-করা dry-run-এর fingerprint মেলে; প্রতি পণ্য আলাদা transaction, আবার চালালে ব্যাচওয়ালা পণ্য বাদ (idempotent), লেখা সব সারিতে run id, `--rollback <run id>` দিয়ে ফেরানো যায় (পরে সেই ব্যাচে ডেলিভারি/সংশোধন হলে নয়)। কোনো দাম বানানো হয় না: দাম-ছাড়া বস্তা অজানাই থাকে, ইতিহাস মেলে না এমন পণ্য `unresolved` ধরে বাদ। আগে জমা চলমান-গড় খরচ কখনো নিজে নিজে বদলানো হয় না; FIFO-র সঙ্গে পার্থক্য `--book-policy-correction` দিলে তবেই একটা `costing_policy_change` সংশোধনে বসে।

### `GET inventory/batches` ও `GET inventory/batches/:id` (`profit.view`, owner-only)

ক্রয়-ব্যাচ রিপোর্টের ডেটা। শুধু পড়া; ব্যাচ বদলায় কেবল কেনা, ডেলিভারি ও তাদের অনুমোদিত সংশোধনে। প্রতি পাতায় ১০ সারি (`page`)। ফিল্টার (সব ঐচ্ছিক, একসাথে চলে): `productId`, `supplierId`, `purchaseFrom`/`purchaseTo` (ব্যাচের কেনার তারিখ), `deliveryFrom`/`deliveryTo` (এই সীমার ডেলিভারিই শুধু ডেলিভারি/আয়/খরচে গোনা হয়), `result=profit|loss` (শুধু জানা-দামের ব্যাচ), `source=purchase|adjustment`। সাজানো: কেনার তারিখ, তারপর ব্যাচের ক্রমে (পুরনো আগে)।

```json
{
  "items": [
    {
      "id": "…",
      "productId": "…",
      "productCode": "P-0001",
      "productNameEn": "Cement",
      "productNameBn": "সিমেন্ট",
      "sourceType": "purchase",
      "purchaseId": "…",
      "purchaseCode": "PUR-0001",
      "supplierId": "…",
      "purchaseDate": "2026-09-01",
      "originalPurchaseDate": "2026-09-01",
      "unitCost": "570.00",
      "originalUnitCost": "570.00",
      "purchasedQuantity": "100",
      "originalQuantity": "100",
      "purchaseValue": "57000.00",
      "deliveredQuantity": "100",
      "remainingQuantity": "0",
      "remainingValue": "0.00",
      "revenue": "90000.00",
      "cogs": "57000.00",
      "grossProfit": "33000.00",
      "profitPerBag": "330.00",
      "costComplete": true
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 2
}
```

- `revenue` = এই ব্যাচের বস্তা যে ডেলিভারি লাইনে গেছে তার বিক্রয়মূল্যের ভাগ (বস্তার অনুপাতে); `cogs` = সেই বস্তাগুলোর খরচ; `grossProfit = revenue − cogs`; `profitPerBag = grossProfit ÷ deliveredQuantity` (ডেলিভারি না হলে `null`)। সব ডেলিভারি-allocation থেকে হিসাব, চলতি দামকে মোট বিক্রয়ের সঙ্গে তুলনা করে নয়।
- **দাম-অজানা ব্যাচ** (`source=adjustment`): `unitCost`, `purchaseValue`, `remainingValue`, `cogs`, `grossProfit`, `profitPerBag` সব `null`, `costComplete: false` — শূন্য নয়, যাচাইহীন।
- `GET inventory/batches/:id` একই ঘরগুলোর সঙ্গে `deliveries` (কোন ডেলিভারি কত বস্তা, খরচ ও আয় নিয়েছে, তারিখের ক্রমে) আর `events` (প্রাপ্তি, সংশোধন, বাতিল — শুধু-যোগ-হওয়া ইতিহাস) দেয়। অন্য ব্যবসার বা না-থাকা id হলে 404 `BATCH_NOT_FOUND`।

## ১৪-খ. শুরুর হিসাব (Opening balances)

পথের উপসর্গ `/b/:businessSlug/opening-balances`। ব্যবসা প্ল্যাটফর্মে আসার আগে যে মাসগুলো চলেছে, তার হিসাব। সাতটা সংখ্যা মালিক নিজে লেখেন, এক মাসে একটাই সারি; `dueAmount` কখনো টাইপ করা হয় না — সার্ভার নিজে হিসাব করে, আগের (টাইপ করা) মাসের `dueAmount` + এই মাসের `salesAmount` − এই মাসের `collectionAmount` (প্রথম টাইপ করা মাসে আগের due ধরা হয় শূন্য; **বদলেছে ২০২৬-১২-১০**, আগে এটাও টাইপ করতে হতো)। কোনো মাসের `salesAmount`/`collectionAmount` সংশোধন করলে, বা কোনো মাস অন্য একটা টাইপ করা মাসের আগে (period-এ) নতুন যোগ হলে, তার পরের সব টাইপ করা মাসের `dueAmount`-ও শিকল ধরে নতুন করে হিসাব হয় (version বাড়ে, `audit_logs`-এ action `opening_balance.due_recomputed` দিয়ে লেখা হয়)।

এই বদলের আগে টাইপ করা সারির `dueAmount` ম্যানুয়াল ছিল, সূত্রের সাথে না মিলতে পারে। পুরনো ডেটা মেলাতে `npm run opening-balance:recompute -- --business <slug>` (বা সব ব্যবসার জন্য `--all`; ডিফল্ট dry-run, কিছু লেখে না): কোন মাস কোথা থেকে কোথায় বদলাবে তা দেখায়; `--commit` দিলে লেখে, আগের ও নতুন মান `audit_logs`-এ। দ্বিতীয়বার চালালে নিরাপদ (যা ঠিক আছে তা বাদ)।

এই সংখ্যাগুলো Accounts সারাংশ, Cashbook, Dashboard (cashbook/KPI/মাসিক সারি/কমিশন সারি/Financial Summary), আর Sales/Expenses/Dues/Purchase summary/Commission summary রিপোর্টের `from`–`to` range-এ পড়া প্রতিটা মাসের totals-এ যুক্ত হয় (সারণি/গ্রাফের row-এ নয়, শুধু লগ-লেভেল totals-এ, কারণ এই মাসের কোনো তারিখ/গ্রাহক/পণ্য নেই) — নিয়ম: `collectionAmount`+`commissionAmount` = নগদ "in" (`salesAmount` নয়: বিক্রি বাকি তৈরি করে, টাকা ঢোকায় না), `purchaseAmount`+`expenseAmount` = নগদ "out", `dueAmount` কোথাও যোগ হয় না (মাস-শেষের স্ন্যাপশট; শুধু বার্ষিক হালনাগাদ রিপোর্টে প্রতি মাসে দেখানো হয়)। **কোন মাস কোন window-তে পড়বে:** শুধু যখন window-র ভেতরে ওই মাসের ১ তারিখ পড়ে; তাই "আজ" বা মাসের মাঝের window কোনো টাইপ করা মাস ছোঁয় না, আর `from`-এর আগের মাস cash book-এর `openingBalance`-এ যায়। পুরনো মাসের net profit/gross profit আসল FIFO COGS দিয়ে হয় না (ডেলিভারি-লাইন নেই); আনুমানিক হিসাবে `purchaseAmount`-কে ওই মাসের cost ধরা হয় (`sales − purchase`)।

অর্থবছর জুলাই–জুন: `fiscalYear: 2024` মানে জুলাই ২০২৪ – জুন ২০২৫। `month` ৭–১২ ওই অর্থবছরের (জুলাই ২০২৪ → `month: 7`), আর ১–৬ পরের ক্যালেন্ডার বছরের (জানুয়ারি ২০২৫ → `month: 1`)। ডাটাবেসে শুধু মাস (`YYYYMM`) থাকে; `fiscalYear` ও `month` API-তেই গণনা হয়।

**`POST opening-balances`** (`opening.balance.manage`; ডিফল্টে মালিক-স্তর):

```json
{
  "fiscalYear": 2024,
  "month": 7,
  "purchaseAmount": "125000.00",
  "purchaseQuantity": "500",
  "salesAmount": "140000.00",
  "salesQuantity": "480",
  "collectionAmount": "118000.00",
  "commissionAmount": "3500.00",
  "expenseAmount": "9000.00"
}
```

- `fiscalYear` ২০০০–২১০০, `month` ১–১২; সাতটা সংখ্যার ঘর ঐচ্ছিক, না দিলে `"0"`। `collectionAmount` = ওই মাসে গ্রাহকদের কাছ থেকে আদায়। `dueAmount` body-তে পাঠানো যায় না (অজানা ঘর, 400) — এটা **মাস শেষে** সব গ্রাহকের কাছে মোট পাওনা, সার্ভারের নিজের হিসাব (উপরে দেখো), যোগফল নয়।
- টাকা স্ট্রিং, দুই দশমিক (`"125000.00"`); পরিমাণ স্ট্রিং, তিন দশমিক পর্যন্ত (`"500"`, `"500.250"`)। ঋণাত্মক নয়।
- একই ব্যবসায় একই অর্থবছর+মাস আবার দিলে 409 `OPENING_BALANCE_DUPLICATE`। সংঘর্ষ দুই ঘর মিলে, তাই `field` নেই এবং আগের সারির কথা কিছু বলা হয় না।
- উত্তরে `version: 1`।

**`GET opening-balances?fiscalYear=&page=`** (`opening.balance.view`; শুধু `opening.balance.manage` থাকলেও চলে, কারণ লেখার অনুমতি দেখার অনুমতিও বোঝায়): প্রতি পাতায় ১০ সারি, নতুন মাস আগে। `fiscalYear` দিলে শুধু ওই অর্থবছরের জুলাই–জুন।

```json
{
  "items": [
    {
      "id": "01a1f347-c33b-7546-b92d-f977780d6726",
      "fiscalYear": 2024,
      "month": 7,
      "purchaseAmount": "125000.00",
      "purchaseQuantity": "500",
      "salesAmount": "140000.00",
      "salesQuantity": "480",
      "commissionAmount": "3500.00",
      "expenseAmount": "9000.00",
      "dueAmount": "22000.00",
      "collectionAmount": "118000.00",
      "version": 1,
      "createdAt": "2026-11-30T10:00:00.000Z",
      "updatedAt": "2026-11-30T10:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 1
}
```

- `purchaseAmount` শুধু `product.cost.view` থাকলে আসে, `commissionAmount` শুধু `commission.view` (owner-only) থাকলে, `dueAmount` শুধু `customer.due.view` থাকলে (`collectionAmount` সবাই দেখে)। না থাকলে ঘরটা **থাকেই না** (`null` নয়) — সার্ভারেই বাদ পড়ে।

**`PATCH opening-balances/:id`** (`opening.balance.manage` + `reason`): সাতটা সংখ্যার ঘর বদলানো যায় (`dueAmount` এখানেও পাঠানো যায় না, 400)।

```json
{ "salesAmount": "150000.00", "reason": "খাতার হিসাবে ১৫০০০০ ছিল" }
```

- `fiscalYear`, `month` বা `period` বদলানো যায় না (অজানা ঘর পাঠালে 400)। ভুল মাস হলে মালিক সেটা শূন্য করে সঠিক মাস যোগ করেন; এখানে কিছু মোছা হয় না।
- `reason` বাধ্যতামূলক (৩–৫০০ অক্ষর), কারণ এটা আর্থিক সংশোধন। প্রতিটা সফল সংশোধনে `version` এক বাড়ে আর `audit_logs`-এ আগের ও পরের মান ও কারণ লেখা হয়; `salesAmount`/`collectionAmount` বদলালে এই সারির `dueAmount`-ও ওই একই সংশোধনের মধ্যে নতুন করে হিসাব হয় (আলাদা `version`/audit entry নয়), আর পরের প্রতিটা টাইপ করা মাস শিকল ধরে নিজের আলাদা `due_recomputed` entry নিয়ে বদলায়।
- কোনো ঘরই আসলে না বদলালে 400 `NOTHING_TO_CHANGE` — `dueAmount` শিকলের বাইরের কোনো প্রভাবে বদলে গেলে (যেমন আগের একটা মাস পরে সংশোধন হওয়ায়) সেটাও একটা বদল, তখন `reason` লাগবে।

### বার্ষিক হালনাগাদ: `GET reports/fiscal-year?fiscalYear=`

`report.view`। জুলাই থেকে জুন, মাসে মাসে: কী কেনা, বিক্রি, আদায়, খরচ হলো আর মাস শেষে কত বাকি — খাতার সঙ্গে মেলানোর জন্য। `fiscalYear` না দিলে চলতি অর্থবছর (ব্যবসার সময়-অঞ্চলে); ২০০০–২১০০ বাইরে 400 `VALIDATION_FAILED`। `2026` মানে জুলাই ২০২৬ – জুন ২০২৭। সবসময় ১২টা মাস, তাই পাতাভাগ নেই।

প্রতি মাসের `source`: `opening` (মালিকের টাইপ করা সারি আছে; ওই মাসে সফটওয়্যারে কিছু হয়ে থাকলে সেটাও যোগ হয়), `live` (সফটওয়্যারের নিজের মাস), `missing` (সবচেয়ে নতুন টাইপ করা মাসের আগে অথচ কোনো সারি নেই, অর্থাৎ খাতা থেকে তোলা বাকি), `future` (চলতি মাসের পরে)।

```json
{
  "fiscalYear": 2026,
  "from": "2026-07-01",
  "to": "2027-06-30",
  "months": [
    {
      "period": 202607,
      "fiscalYear": 2026,
      "month": 7,
      "source": "opening",
      "purchaseAmount": "125000.00",
      "purchaseQuantity": "500",
      "salesAmount": "140000.00",
      "salesQuantity": "480",
      "collectionAmount": "118000.00",
      "expenseAmount": "9000.00",
      "commissionAmount": "3500.00",
      "dueAtEnd": "22000.00",
      "advanceAtEnd": null,
      "dueCheck": null
    }
  ],
  "totals": {
    "purchaseAmount": "125000.00",
    "purchaseQuantity": "500",
    "salesAmount": "140000.00",
    "salesQuantity": "480",
    "collectionAmount": "118000.00",
    "expenseAmount": "9000.00",
    "commissionAmount": "3500.00",
    "dueAtEnd": "22000.00",
    "advanceAtEnd": null
  },
  "previousTotals": {
    "fiscalYear": 2025,
    "from": "2025-07-01",
    "to": "2026-06-30",
    "purchaseAmount": "1500000.00",
    "purchaseQuantity": "6000",
    "salesAmount": "1700000.00",
    "salesQuantity": "5800",
    "collectionAmount": "1600000.00",
    "expenseAmount": "100000.00",
    "commissionAmount": "40000.00"
  },
  "change": {
    "purchaseAmount": "-91.7",
    "purchaseQuantity": "-91.7",
    "salesAmount": "-91.8",
    "salesQuantity": "-91.7",
    "collectionAmount": "-92.6",
    "expenseAmount": "-91.0",
    "commissionAmount": "-91.3"
  },
  "goLiveCheck": {
    "fiscalYear": 2026,
    "month": 11,
    "typedDue": "30000.00",
    "softwareDue": "28500.00",
    "softwareAdvance": "4000.00",
    "difference": "1500.00"
  }
}
```

- **`previousTotals` ও `change`** (মালিক, ২০২৬-১২-০৮): আগের অর্থবছরের একই মোট (`dueAtEnd` বাদে, ওটা স্ন্যাপশট), আর প্রতিটার শতাংশে বদল (এক দশমিক, half up; আগেরটা শূন্য হলে `null`)। গোপন ঘরের নিয়ম `totals`-এর মতোই।

- **মাস-শেষের বাকি (`dueAtEnd`) যোগফল নয়, স্ন্যাপশট।** `opening` মাসে মালিকের লেখা `dueAmount`। `live` মাসে সফটওয়্যারের হিসাব: প্রতিটা গ্রাহকের এখনকার ব্যালেন্স থেকে ওই মাসের পরের তার ডেলিভারি বাদ আর আদায় যোগ, তারপর ধনাত্মকগুলোর যোগফল `dueAtEnd` আর ঋণাত্মকগুলোর (পরম মান) যোগফল `advanceAtEnd` (**বদলেছে ২০২৬-১২-০৯:** আগে সব গ্রাহক একসাথে নেট হতো, ফলে একজনের অগ্রিম আরেকজনের বাকি কেটে দিত)। `opening` মাসে `advanceAtEnd` `null` (মালিক শুধু বাকি লেখেন); `missing`/`future` মাসে দুটোই `null`। `totals.dueAtEnd`/`advanceAtEnd` = শেষ যে মাসের বাকি আছে সেটার।
- **`dueCheck`** = আগের মাসের বাকি + এই মাসের বিক্রি − এই মাসের আদায় − এই মাসের বাকি; `live` মাসে "বাকি" এখানে `dueAtEnd − advanceAtEnd` (খাতার হিসাব নিট ব্যালেন্সেই মেলে)। **`opening` মাসে, আগের মাসের বাকি জানা থাকলে, এখন সবসময় `"0.00"`** (**বদলেছে ২০২৬-১২-১০**: `dueAmount` আর টাইপ করা হয় না, সার্ভার নিজে এই একই সূত্রে হিসাব করে — তাই টাইপ করা মাসে ব্যবধান থাকার উপায় নেই)। `live` মাসে সত্যিকারের ব্যবধান থাকতে পারে (টাকায়), যা বাদ পড়া আদায়/বিক্রি বা হিসাবহীন সংশোধন ধরিয়ে দেয়। আগের মাসের বাকি অজানা হলে (যেমন প্রথম টাইপ করা মাস) `null`।
- **`goLiveCheck`** (সফটওয়্যার চালুর সংযোগস্থল): সবচেয়ে নতুন টাইপ করা মাসের `typedDue` (সার্ভারের হিসাব করা `dueAmount`) বনাম ওই মাস-শেষে সফটওয়্যারের গ্রাহকদের বাকি (`softwareDue`, প্রতিটা গ্রাহকের ধনাত্মক ব্যালেন্সের যোগফল; অগ্রিম আলাদা `softwareAdvance`-এ, বাকি থেকে কাটা নয়), আর `difference = typedDue − softwareDue`। `"0.00"` মানে প্রতিটা গ্রাহকের `openingBalance` টাইপ করা মাসগুলোর হিসাবের সঙ্গে মিলেছে; অমিল থাকলে বোঝা যায় কোনো গ্রাহকের `openingBalance` ভুল বসেছে বা বসানোই হয়নি। কোনো সারি টাইপ না করা থাকলে `null`।
- **গোপন ঘর (সার্ভারে বাদ, `null` নয়):** `purchaseAmount` শুধু `product.cost.view`, `purchaseQuantity` শুধু `purchase.view`, `commissionAmount` শুধু `commission.view` (owner-only), `dueAtEnd`/`advanceAtEnd`/`dueCheck`/`goLiveCheck` শুধু `customer.due.view` থাকলে।

### ত্রুটি

| Status | `code` (`field`)            | কখন                                                                                     |
| ------ | --------------------------- | --------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`         | `fiscalYear`/`month` সীমার বাইরে, টাকা বা পরিমাণের রূপ ভুল, `reason` নেই বা ছোট, অজানা ঘর |
| 400    | `NOTHING_TO_CHANGE`         | সংশোধনে কোনো ঘরই বদলায়নি                                                                |
| 404    | `OPENING_BALANCE_NOT_FOUND` | সারি নেই বা অন্য ব্যবসার                                                                  |
| 409    | `OPENING_BALANCE_DUPLICATE` | ওই অর্থবছর+মাসে এই ব্যবসার সারি আগেই আছে                                                  |

---

## ১৪-গ. পুঁজি, ব্যবসাগুলোর মধ্যে টাকা সরানো ও ফান্ড (নতুন ২০২৬-১২-১৬)

মালিক একজনই; তিনি ভিন্ন ভিন্ন ব্যবসায় টাকা ঢালেন। তাই অংশীদার বা লাভ-ভাগ নেই। প্রতিটা ব্যবসা জানে তার হাতে কত টাকা আছে, মালিকের নিজের পুঁজি কত, আর বাকিটা কী (মাল, গ্রাহকের বাকি, সরবরাহকারীর দেনা)।

**সব endpoint owner-only** (`capital.view` / `capital.manage`): শুধু platform owner; ব্যবসা-স্তরের `owner` রোলও 403। টাকার প্রতিটা নড়াচড়া ব্যবসার একই খাতায় (`business_ledger_entries`) নতুন চার ধরনে ওঠে (`capital_in`, `capital_out`, `transfer_in`, `transfer_out`), তাই ক্যাশ বই, Accounts, ড্যাশবোর্ড আর ফান্ডের সংখ্যা সবসময় এক। কিছু মোছা হয় না, বাতিল (void) হয় — খাতার সারিও একই transaction-এ বাতিল। টাকা পুরো টাকার অঙ্কে (`"500000"`), পয়সা নয়।

### পুঁজি: `b/:businessSlug/capital`

- **`POST capital`** (`capital.manage`, `Idempotency-Key` ঐচ্ছিক; একই key আবার দিলে 200 ও আগেরটাই): `{ "investorId": "<uuid>", "kind": "investment" | "withdrawal", "method": "cash", "amount": "2000000", "entryDate"?: "YYYY-MM-DD", "reference"?, "note"? }`। সাড়া 201: `{ id, code ("CAP-0001"), kind, investor: { id, code, name }, entryDate, method, amount, reference, note, status, version, createdBy, createdAt, voidedAt, voidReason, voidedBy }`। `investment` = মালিক ব্যবসায় টাকা দিলেন (ফান্ড বাড়ে); `withdrawal` = মালিক টাকা তুললেন (ফান্ড কমে; ফান্ড-নিয়ন্ত্রণ চালু থাকলে ব্যবসার হাতে না থাকলে আটকায়)। তারিখ না দিলে আজ (ব্যবসার সময়-অঞ্চল); পেছনের তারিখ চলে, ভবিষ্যতের নয়। **`investorId` বাধ্যতামূলক (২০২৬-১২-২১):** এই ব্যবসার একটা সক্রিয় investor; না দিলে 400 `INVESTOR_REQUIRED`, অন্য ব্যবসার/না-থাকা/নিষ্ক্রিয় হলে 400 `INVESTOR_NOT_FOUND_OR_INACTIVE` (দুটোর উত্তর একই)।
- **`GET capital?kind=&status=&investorId=&from=&to=&page=`** (`capital.view`): `{ items, page, pageSize, total }`। **`GET capital/:id`**।
- **`POST capital/:id/void`** (`capital.manage`): `{ "reason": "..." }` (৩–৫০০ অক্ষর)। বিনিয়োগ বাতিল করলে ব্যবসার হাতে সেই টাকা না থাকলে 409 `FUND_INSUFFICIENT` (ফান্ড-নিয়ন্ত্রণ চালু থাকলে)।

### Investor: `b/:businessSlug/investors`

**নতুন, ২০২৬-১২-২১।** কে এই ব্যবসায় টাকা দিল বা তুলল তার রেকর্ড। শুধু রেকর্ড: লগইন নেই, লাভের ভাগ নেই। ব্যবসা-পিছু আলাদা তালিকা, কিছু মোছা হয় না (নিষ্ক্রিয়)। সব endpoint owner-only (`capital.view` / `capital.manage`)।

- **`POST investors`** (`capital.manage`, `Idempotency-Key` ঐচ্ছিক; একই key আবার দিলে 200 ও আগেরটাই): `{ "name" (১–১২০), "phone"? (01XXXXXXXXX বা +8801XXXXXXXXX; ব্যবসার ভেতরে unique), "address"? (২৫৫), "note"? (৫০০) }`। সাড়া 201: investor (নিচে)। কোড `INV-0001` (প্রতি ব্যবসায় আলাদা গোনা)।
- **`GET investors?search=&active=true|false|all&page=`** (`capital.view`): `{ items, summary, page, pageSize, total }`, পাতায় ১০ সারি। `search` নাম, কোড বা ফোন মেলায় (ব্যবসা-সারির বেলায় ব্যবসার নাম)। `active` ডিফল্ট `true` (নিষ্ক্রিয়রা লুকানো; `all` বা `false` দিলে দেখা যায়; ব্যবসা-সারি `false`-এ আসে না)।
  - **ক্রম:** আগে রেকর্ড-করা investor (শেষে যোগ করাটা আগে; `?sort=name` দিলে নামের ক্রমে), তারপর ব্যবসা-সারি (ব্যবসার নামের ক্রমে)।
  - **সারি (`type: "person"`):** `{ type, id, code, name, business: null, phone, address, note, isActive, version, timesInvested, totalInvested, timesWithdrawn, totalWithdrawn, net, capitalNet: null, loanNet: null, lastEntryDate, createdAt }`। সংখ্যাগুলো শুধু **সক্রিয়** পুঁজি-এন্ট্রি থেকে (বাতিল গোনা হয় না): `timesInvested`/`totalInvested` = `investment`, `timesWithdrawn`/`totalWithdrawn` = `withdrawal`, `net` = দেওয়া − তোলা (ঋণাত্মক হতে পারে; আটকানো হয় না)।
  - **সারি (`type: "business"`):** অন্য যে ব্যবসা এই ব্যবসায় টাকা পাঠিয়েছে, `fund_transfers` থেকে সরাসরি পড়া (আলাদা কিছু লেখা বা সংরক্ষণ হয় না): `id`/`code`/`version`/`createdAt` null, `business: { slug, nameEn, nameBn }`, `name` = ব্যবসার ইংরেজি নাম। **দেওয়া** = সেই ব্যবসা থেকে আসা `capital` ও `loan`; **ফেরত/তোলা** = তাকে যাওয়া `capital` ও `repayment`। `capitalNet` = আসা capital − যাওয়া capital; `loanNet` = আসা loan − শোধ; `net` = দুটোর যোগ। এই ব্যবসা যে ধার দিয়েছে বা যে শোধ পেয়েছে (উল্টো দিক) এখানে গোনা হয় না। বাতিল সরানো গোনা হয় না।
  - **`summary`** (ফিল্টার/পাতা নির্বিশেষে সবকিছুর যোগ, নিষ্ক্রিয় investor-সহ): `{ investorCount, businessCount, totalInvested, totalWithdrawn, net, capitalNet, loanNet }`। `capitalNet` সবসময় `fund/position`-এর `capital.net`-এর সমান।
- **`GET investors/:id`** (`capital.view`): একজন investor, একই আকারে। অন্য ব্যবসার বা না-থাকা id → 404 `INVESTOR_NOT_FOUND`।
- **`GET investors/from-business/:slug`** (`capital.view`): অন্য একটা ব্যবসা এই ব্যবসার investor হিসেবে, `type: "business"` আকারে। সেই ব্যবসা থেকে কখনো capital/ঋণ না এলে (বা slug না থাকলে) হুবহু একই 404 `INVESTOR_NOT_FOUND`। তার প্রতিটা সরানো দেখতে `GET fund-transfers?counterpart=<slug>`।
- **`PATCH investors/:id`** (`capital.manage`): শুধু বদলানো ঘর: `{ name?, phone? ("" বা null মুছে দেয়), address?, note?, isActive?, reason? }`। `isActive` বদলালে `reason` (৩–৫০০ অক্ষর) বাধ্যতামূলক (400 `REASON_REQUIRED`); কিছুই না বদলালে 400 `NOTHING_TO_CHANGE`। নিষ্ক্রিয় investor-এর নামে নতুন পুঁজি-এন্ট্রি হয় না, পুরনো এন্ট্রি আগের মতোই থাকে ও গোনা হয়। audit-এ আগের/পরের মান।
- **পুরনো এন্ট্রি:** এই বদলের আগের পুঁজি-এন্ট্রি থাকা প্রতিটা ব্যবসায় migration একটা investor "Owner (earlier entries)" (`INV-0001`) বানিয়ে সেগুলো তার নামে বসিয়েছে; নতুন investor `INV-0002` থেকে।

### ব্যবসাগুলোর মধ্যে টাকা সরানো: `b/:businessSlug/fund-transfers`

একটা সরানো = দুই ব্যবসায় দুটো সারি (`side: "out"` ও `"in"`, একই `pairId`) আর দুই খাতার দুটো সারি, সব একই transaction-এ। এক ব্যবসা শুধু নিজের সারি দেখে। প্রাপক ব্যবসা অবশ্যই এমন হতে হবে যেখানে মালিকের `capital.manage` আছে।

- **`POST fund-transfers`** (`capital.manage`, `Idempotency-Key` ঐচ্ছিক): `{ "toBusinessSlug": "pr-trade", "kind": "loan" | "repayment" | "capital", "method": "cash", "amount": "300000", "entryDate"?, "note"? }`। এই ব্যবসা (URL-এর) টাকা **পাঠায়**।
  - `loan`: ফেরত আসবে। প্রেরক পাবে (প্রাপ্য), প্রাপক দেবে (দেনা)। কোনো ব্যবসার লাভ-ক্ষতি বদলায় না।
  - `repayment`: ঋণ শোধ। পাঠানো ব্যবসা যত ধার নিয়েছে তার বেশি ফেরত দেওয়া যায় না (409 `REPAYMENT_TOO_LARGE`)।
  - `capital`: স্থায়ী। প্রেরকের পুঁজি কমে, প্রাপকের বাড়ে।
  - সাড়া 201: প্রেরকের সারি `{ id, code ("FTR-0001"), pairId, side: "out", counterpart: { slug, nameEn, nameBn }, kind, entryDate, method, amount, note, status, version, createdBy, createdAt, voidedAt, voidReason, voidedBy }`।
  - প্রেরকের ফান্ডে না থাকলে (নিয়ন্ত্রণ চালু) 409 `FUND_INSUFFICIENT`।
- **`GET fund-transfers?kind=&side=&status=&counterpart=&from=&to=&page=`**, **`GET fund-transfers/:id`** (`capital.view`)। `counterpart` = অন্য ব্যবসার slug (শুধু তার সাথের সরানো)।
- **`POST fund-transfers/:id/void`** (`capital.manage`, `{ "reason" }`): যেকোনো পাশ থেকে বাতিল করা যায়; দুই ব্যবসার সারি ও খাতা একসাথে বাতিল। প্রাপকের হাতে সেই টাকা না থাকলে 409 `FUND_INSUFFICIENT`; যে ঋণের উপর শোধ আছে তা বাতিল করতে চাইলে 409 `FUND_TRANSFER_HAS_REPAYMENTS` (আগে শোধ বাতিল করুন)।

### ফান্ড: `b/:businessSlug/fund`

- **`GET fund/position?check=true`** (`capital.view`): ব্যবসার আজকের অবস্থান।

```json
{
  "asOf": "2026-12-16",
  "fundControl": "off",
  "fund": {
    "total": "1200000.00",
    "ledgerNet": "1200000.00",
    "openingMonthsNet": "0.00",
    "byMethod": [
      {
        "method": "cash",
        "in": "2400000.00",
        "out": "1200000.00",
        "net": "1200000.00",
        "available": "1200000.00"
      }
    ]
  },
  "capital": {
    "invested": "2000000.00",
    "withdrawn": "0.00",
    "transferredIn": "0.00",
    "transferredOut": "0.00",
    "net": "2000000.00"
  },
  "stock": { "value": "900000.00", "uncostedQuantity": "0.000", "costComplete": true },
  "assets": {
    "fund": "1200000.00",
    "stock": "900000.00",
    "customerReceivable": "300000.00",
    "supplierAdvance": "0.00",
    "interBusinessReceivable": "0.00",
    "total": "2400000.00"
  },
  "liabilities": {
    "supplierPayable": "300000.00",
    "customerAdvance": "0.00",
    "interBusinessPayable": "0.00",
    "bankLoan": "0.00",
    "bankOverdraft": "0.00",
    "total": "300000.00"
  },
  "bankOverdraftDetail": null,
  "netWorth": "2100000.00",
  "retained": "100000.00",
  "safeToMove": "900000.00",
  "profitCheck": {
    "netProfit": "100000.00",
    "manualNet": "0.00",
    "customerOpeningBalances": "0.00",
    "supplierOpeningBalances": "0.00",
    "openingMonthsCreditSales": "0.00",
    "expectedRetained": "100000.00",
    "retained": "100000.00",
    "difference": "0.00",
    "balanced": true
  }
}
```

- `fund.total` ক্যাশ বইয়ের closing balance-এর হুবহু সমান (একই খাতা, একই টাইপ-করা-মাস)। `byMethod`-এ method না থাকা সারি `"unassigned"`।
- **`byMethod[].available`** (নতুন ২০২৬-১২-২১): ওই পদ্ধতির "থলিতে" এখন খরচ করার মতো কত আছে; ফান্ড-নিয়ন্ত্রণ ঠিক এই সংখ্যার সাথেই মেলায়। `net`-এর সাথে পার্থক্য শুধু প্রথম নগদ পদ্ধতিতে (`cashMethodKeys[0]`): পদ্ধতিহীন টাকা (কমিশন রসিদ) আর টাইপ-করা মাসের টাকা সেই থলিতে যোগ হয়; `unassigned` সারির `available` সবসময় `"0.00"`। ব্যবসার প্রতিটা পদ্ধতি সারিতে আসে, টাকা না থাকলেও (`available: "0.00"`)।
- `netWorth` = `assets.total − liabilities.total`; `retained` = `netWorth − capital.net` (ব্যবসা যা আয় করে রেখেছে; ঋণাত্মক = ক্ষতি)। `safeToMove` = ফান্ড − সরবরাহকারীর দেনা (০-র নিচে নয়)।
- **`liabilities.bankOverdraft`** (নতুন, ২০২৬-১২-২৫): CC/OD লিমিটওয়ালা ব্যাংক অ্যাকাউন্টের শূন্যের নিচের অংশ, ব্যালেন্সশিটের `bankOverdraft`-এর সমান। `assets.fund` = `fund.total + bankOverdraft` (হাতে থাকা টাকা), তাই `netWorth` ও `retained` বদলায় না; `fund.total` আগের মতোই ক্যাশ বইয়ের closing।
- **`bankOverdraftDetail`** (নতুন, ২০২৬-১২-২৫): কোনো অ্যাকাউন্টে CC/OD লিমিট না থাকলে `null`; থাকলে `{ limit, drawn, available }` — `limit` সব লিমিটওয়ালা অ্যাকাউন্টের লিমিটের যোগফল, `drawn` ঠিক `liabilities.bankOverdraft`-এর সমান, `available` = `limit + (প্রতিটা লিমিটওয়ালা অ্যাকাউন্টের নিজের ব্যালেন্স যোগ)` — কোনো অ্যাকাউন্ট আজ ক্রেডিটে (ব্যালেন্স ধনাত্মক) থাকলে তার লিমিটের বেশিও এখানে ধরা পড়ে, ঠিক `payment-accounts/balances`-এর একটা অ্যাকাউন্টের `available`-এর মতো। শুধু আজকের লিমিট দিয়ে হিসাব, তাই ঐতিহাসিক তারিখের জন্য নয় — `balance-sheet`-এ এই ফিল্ড নেই।
- **`liabilities.bankLoan`** (নতুন, ২০২৬-১২-২৪): ব্যাংক বা ব্যক্তির সক্রিয় ঋণ − শোধ করা আসল (`loans`), ব্যালেন্সশিটের `bankLoan`-এর সমান, `liabilities.total`-এ ধরা। আগে বাদ ছিল, তাই ঋণ বাকি থাকলে `netWorth`, `retained` ও `profitCheck.difference` ঠিক ততটা বেশি আসত। সুদ দেনা নয়, খরচ। `safeToMove`-এর সূত্র বদলায়নি।
- `profitCheck` (`check=false` দিলে `null`, ধীর অংশ বাদ): `retained` আর রিপোর্টের নিট লাভের হিসাব মেলার পরীক্ষা। `difference` ≠ 0 মানে হাতে মজুদ সমন্বয়, অজানা-দামের বস্তা বা অন্য কোনো গরমিল — লুকানো হয় না, দেখানো হয়।
- **`GET fund/inter-business`** (`capital.view`): অন্য ব্যবসার সাথে ঋণের হিসাব: `{ items: [{ counterpart: { slug, nameEn, nameBn }, lent, repaidToUs, borrowed, repaidByUs, net }], receivable, payable }`। `net` ধনাত্মক = সে আমাদের দেবে; ঋণাত্মক = আমরা তাকে দেব।
- **`GET fund/settings`** (`capital.view`) → `{ fundControl: "off" | "block", fundBalance }`। **`PATCH fund/settings`** (`capital.manage`) `{ "fundControl": "block" }` → একই আকারের সাড়া। বদল audit-এ (আগের/পরের মান)।

### ফান্ড-নিয়ন্ত্রণ (`fundControl`)

`block` চালু থাকলে **ব্যবসার হাতে, এবং ওই পদ্ধতির থলিতে, যত টাকা আছে তার বেশি বেরোতে পারে না**: কেনার নগদ অংশ, সরবরাহকারীকে পেমেন্ট, খরচ, হাতে-দেওয়া out এন্ট্রি, পুঁজি তোলা, টাকা পাঠানো, পদ্ধতি-বদলে প্রেরক থলি, এবং এগুলোর যেকোনোটা পরে বাড়িয়ে সংশোধন (শুধু বাড়তি অংশ ধরা হয়)। বাকিতে কেনায় টাকা বেরোয় না, তাই আটকায় না। ডিফল্ট `off`: চালু না করা পর্যন্ত কিছু বদলায় না। দুটো একসঙ্গে খরচ করলেও একটা ব্যবসার ভেতরে ক্রমানুসারে চেক হয় (দুটোই একই ব্যালেন্সে পাস করতে পারে না)।

**থলি = পদ্ধতি (নতুন ২০২৬-১২-২১):** নগদ, ব্যাংক, bKash, নগদ (Nagad), চেক প্রতিটা আলাদা। ব্যাংকে পুঁজি এলে সেই টাকা ব্যাংকের থলিতে; নগদে খরচ করতে চাইলে 409 `FUND_INSUFFICIENT` আসে, সাথে `details.method` (কোন থলি খালি) — আগে `POST method-transfers` দিয়ে ব্যাংক থেকে নগদে নিতে হয়। পদ্ধতিহীন টাকা (কমিশন রসিদ) আর টাইপ-করা মাসের টাকা প্রথম নগদ পদ্ধতির (`cashMethodKeys[0]`) থলিতে। পদ্ধতি বদলে সংশোধনে (যেমন ব্যাংকের খরচ নগদে) নতুন থলিতে পুরো অঙ্ক লাগে; একই পদ্ধতিতে শুধু বাড়তি অংশ। উত্তরে কোনো ব্যালেন্স যায় না।

সীমা: ইতিমধ্যে থাকা অন্য মডিউলের টাকা-ঢোকা এন্ট্রি (যেমন আদায়) পরে বাতিল করলে ফান্ড বা কোনো থলি ঋণাত্মক হতে পারে; এটা আটকানো হয় না, `fund/position`-এ দেখা যায়।

### পদ্ধতি-বদল: `b/:businessSlug/method-transfers` (নতুন ২০২৬-১২-২১)

ব্যবসার নিজের এক থলি থেকে অন্য থলিতে টাকা সরানো: ব্যাংক থেকে নগদে তোলা, নগদ ব্যাংকে জমা, ব্যাংক থেকে bKash। কিছু ঢোকে বা বেরোয় না, তাই লাভ, মোট ফান্ড আর পুঁজি বদলায় না; শুধু কোন থলিতে কত আছে বদলায়। খাতায় দুটো লাইন (`method_transfer_out` প্রেরক পদ্ধতিতে, `method_transfer_in` প্রাপক পদ্ধতিতে), একই transaction-এ; কোনোটাই Accounts-এর `totalIn`/`totalOut`/`byType`-এ আসে না (`accounts/summary` থেকে বাদ), ক্যাশ বইয়ের `in`/`out`/`days` থেকেও বাদ (উপরের `totals.methodTransferred` দেখুন)। শুধু মালিক (`capital.view`, `capital.manage`)।

- **`POST method-transfers`** (`capital.manage`; ঐচ্ছিক `Idempotency-Key`: একই key আবার = একই সরানো, 200): `{ "fromMethod": "bank", "toMethod": "cash", "amount": "200000.00", "entryDate"?, "reference"?, "note"? }` → 201:

```json
{
  "id": "…",
  "code": "MTR-0001",
  "entryDate": "2026-12-21",
  "fromMethod": "bank",
  "toMethod": "cash",
  "amount": "200000.00",
  "reference": null,
  "note": null,
  "status": "active",
  "version": 1,
  "createdBy": { "id": "…", "name": "…" },
  "createdAt": "…",
  "voidedAt": null,
  "voidReason": null,
  "voidedBy": null
}
```

প্রেরক থলিতে যথেষ্ট না থাকলে (নিয়ন্ত্রণ চালু) 409 `FUND_INSUFFICIENT` (`details.method` = প্রেরক)। তারিখের নিয়ম পুঁজি-এন্ট্রির মতো (ভবিষ্যৎ নয়, মালিক পেছনে যেতে পারেন)।

- **`GET method-transfers?status=&from=&to=&page=`** (`capital.view`): `{ items, page, pageSize, total }`, নতুন আগে, ১০টা করে। **`GET method-transfers/:id`**।
- **`POST method-transfers/:id/void`** (`capital.manage`, `{ "reason" }` ৩–৫০০ অক্ষর): দুটো লাইনসহ বাতিল। টাকা ফেরত দিতে হয়, তাই প্রাপক থলিতে সেই টাকা না থাকলে 409 `FUND_INSUFFICIENT` (`details.method` = প্রাপক)। কখনো সংশোধন নয়: ভুল হলে বাতিল করে আবার।

### ত্রুটি

| Status | `code` (`field`)                                                               | কখন                                                                                                                                                                                                    |
| ------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | `AMOUNT_TOO_SMALL` (`amount`)                                                  | টাকা শূন্য                                                                                                                                                                                               |
| 400    | `CAPITAL_METHOD_UNKNOWN` (`method`)                                            | পদ্ধতি ব্যবসার তালিকায় নেই                                                                                                                                                                               |
| 400    | `CAPITAL_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`, `entryDate`)         | তারিখ আসল নয় / ভবিষ্যৎ / সীমার আগের                                                                                                                                                                     |
| 400    | `TRANSFER_METHOD_UNKNOWN` (`method`)                                           | পদ্ধতি দুই ব্যবসার কোনো একটার তালিকায় নেই                                                                                                                                                                 |
| 400    | `TRANSFER_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`, `entryDate`)        | একই                                                                                                                                                                                                    |
| 400    | `COUNTERPART_BUSINESS_INVALID` (`toBusinessSlug`)                              | নিজের ব্যবসাতেই পাঠানো                                                                                                                                                                                  |
| 404    | `COUNTERPART_BUSINESS_NOT_FOUND` (`toBusinessSlug`)                            | ব্যবসা নেই, বা মালিক সেখানে ঢুকতে পারেন না (দুটোর উত্তর হুবহু এক)                                                                                                                                            |
| 400    | `INVESTOR_REQUIRED` (`investorId`)                                             | পুঁজি-এন্ট্রিতে investor দেওয়া হয়নি                                                                                                                                                                        |
| 400    | `INVESTOR_NOT_FOUND_OR_INACTIVE` (`investorId`)                                | investor এই ব্যবসার সক্রিয় কেউ নয় (অন্য ব্যবসার বা না-থাকা id-তেও একই)                                                                                                                                     |
| 400    | `PHONE_INVALID` (`phone`)                                                      | investor-এর ফোন আসল নয়                                                                                                                                                                                 |
| 409    | `PHONE_DUPLICATE` (`phone`)                                                    | ফোন এই ব্যবসার অন্য investor-এর                                                                                                                                                                          |
| 404    | `INVESTOR_NOT_FOUND`                                                           | এই ব্যবসায় এমন investor নেই (অন্য ব্যবসারটাও একই), বা `from-business`-এ সেই ব্যবসা কখনো টাকা পাঠায়নি                                                                                                       |
| 404    | `CAPITAL_ENTRY_NOT_FOUND`                                                      | এই ব্যবসায় এমন entry নেই (অন্য ব্যবসারটাও একই)                                                                                                                                                            |
| 404    | `FUND_TRANSFER_NOT_FOUND`                                                      | এই ব্যবসায় এমন সরানো নেই (অন্য ব্যবসারটাও একই)                                                                                                                                                            |
| 409    | `FUND_INSUFFICIENT`                                                            | ব্যবসার হাতে যথেষ্ট টাকা নেই (`fundControl: "block"`); কোনো অঙ্ক সাড়ায় আসে না। কোনো নির্দিষ্ট পদ্ধতির থলি খালি হলে সাথে **`details: { "method": "cash" }`** (নতুন ২০২৬-১২-২১); মোট ফান্ডই কম হলে `details` নেই |
| 400    | `FROM_METHOD_UNKNOWN` (`fromMethod`) / `TO_METHOD_UNKNOWN` (`toMethod`)        | পদ্ধতি ব্যবসার তালিকায় নেই (পদ্ধতি-বদল)                                                                                                                                                                   |
| 400    | `TO_METHOD_INVALID` (`toMethod`)                                               | প্রেরক ও প্রাপক একই পদ্ধতি                                                                                                                                                                                |
| 400    | `METHOD_TRANSFER_DATE_*` (`_INVALID` / `_IN_FUTURE` / `_TOO_OLD`, `entryDate`) | তারিখ আসল নয় / ভবিষ্যৎ / সীমার আগের                                                                                                                                                                     |
| 404    | `METHOD_TRANSFER_NOT_FOUND`                                                    | এই ব্যবসায় এমন পদ্ধতি-বদল নেই (অন্য ব্যবসারটাও একই)                                                                                                                                                        |
| 409    | `METHOD_TRANSFER_ALREADY_VOID`                                                 | আগেই বাতিল                                                                                                                                                                                             |
| 409    | `REPAYMENT_TOO_LARGE` (`amount`)                                               | যত ধার নিয়েছে/ফেরত দেয়নি তার বেশি শোধ                                                                                                                                                                  |
| 409    | `CAPITAL_ENTRY_ALREADY_VOID`                                                   | আগেই বাতিল                                                                                                                                                                                             |
| 409    | `FUND_TRANSFER_ALREADY_VOID`                                                   | আগেই বাতিল                                                                                                                                                                                             |
| 409    | `FUND_TRANSFER_HAS_REPAYMENTS`                                                 | যে ঋণের উপর শোধ আছে তা বাতিল                                                                                                                                                                           |
| 403    | —                                                                              | `capital.*` অনুমতি নেই (মালিক ছাড়া সবাই)                                                                                                                                                                |

---

## ১৪-গ২. পূর্ণ ব্যাকআপ (নতুন ২০২৬-১২-২৪)

সব ব্যবসার সব হিসাব মানুষের পড়ার মতো ফাইলে, যাতে software বা ইন্টারনেট না থাকলেও খাতায় বা Excel-এ ব্যবসা চালানো যায়। এই ফাইল থেকে software-এ ডেটা **ফেরানো যায় না**। শুধু platform owner; কোনো environment সুইচ লাগে না।

### `GET /admin/backup`

`lastBackupAt`: Settings থেকে শেষ সম্পূর্ণ ব্যাকআপ কখন পাঠানো হয়েছে; একটাও না হলে `null`।

`computers` (নতুন ২০২৬-১২-২৪): মালিকের যেসব কম্পিউটারে (Windows বা Mac) নিজে থেকে ব্যাকআপ জমা হয়, নতুনটা আগে; প্রতিটার নাম ও শেষ ব্যাকআপ। কোনোটা বসানো না থাকলে `[]`। ৬০ দিন ব্যাকআপ না এলে সেই কম্পিউটার তালিকা থেকে সরে যায়।

```json
{
  "lastBackupAt": "2026-12-24T08:49:21.412Z",
  "computers": [{ "name": "DOKAN-PC", "lastBackupAt": "2026-12-24T15:00:41.090Z" }]
}
```

কম্পিউটারের program API ডাকে না: সীমিত login দিয়ে সরাসরি ডাটাবেস পড়ে (README, "কম্পিউটারে নিজে থেকে ব্যাকআপ"), আর শেষে `audit_logs`-এ `database.pc_backup` লেখে।

### `POST /admin/backup`

```json
{ "password": "নিজের পাসওয়ার্ড", "language": "bn" }
```

`language`: `en` বা `bn` (ফাইলের ভাষা)। মিনিটে ৫টির বেশি অনুরোধে 429; ১৫ মিনিটে ৫ বার পাসওয়ার্ড ভুল হলে ১৫ মিনিটের জন্য 429 `RATE_LIMITED`।

সফল 200: `Content-Type: application/zip`, `Content-Disposition: attachment; filename="business-backup-YYYY-MM-DD.zip"`, `Cache-Control: no-store`। ZIP-এ প্রতিটা ব্যবসার আলাদা ফোল্ডার:

- `<ব্যবসা> <তারিখ>.pdf`: প্রিন্ট করে খাতা শুরু করার জন্য। আগে এই মুহূর্তের অবস্থা (নগদ, প্রতিটা অ্যাকাউন্ট, স্টক, পাওনা, দেনা, ঋণ, পুঁজি), তারপর প্রতিটা গ্রাহক, সরবরাহকারী, টাকার জায়গা ও পণ্যের খাতা, শেষে সব রেকর্ড। ২০ হাজারের বেশি লাইন হলে PDF সাম্প্রতিক লাইন রাখে ও আগের জের টানে; প্রথম পাতায় তা লেখা থাকে।
- `<ব্যবসা> <তারিখ>.xlsx`: সবকিছু, প্রতিটা বিষয় আলাদা শিটে, আসল সংখ্যা ও তারিখ হিসেবে।

সব সংখ্যা একই মুহূর্তের (এক snapshot)। বাতিল রেকর্ড "বাতিল" চিহ্নসহ থাকে, যোগফলে ধরা হয় না। পাসওয়ার্ড, session বা ইউজারের লগইনের তথ্য ফাইলে নেই।

প্রথম byte আসতে কয়েক সেকেন্ড, আর বড় ডেটায় পুরোটা নামতে এক মিনিটের কাছাকাছি লাগতে পারে: client-এর timeout লম্বা রাখুন। পাঠানোর মাঝপথে সমস্যা হলে সংযোগ কেটে যায় (আধখানা ফাইল সফল হিসেবে আসে না)।

`audit_logs`-এ `database.backup_started` (পাঠানো শুরুর আগে) ও `database.backup` (পুরোটা পাঠানোর পরে)।

ত্রুটি (সব JSON, প্রথম byte-এর আগে): 403 `BACKUP_FORBIDDEN`; 400 `PASSWORD_INVALID` (`password`); 409 `BACKUP_ALREADY_RUNNING`; 409 `BACKUP_TOO_LARGE`; 409 `BACKUP_UNSUPPORTED`।

---

## ১৪-ঘ. Development: ডাটাবেস রিসেট

business-এর হিসাব নতুন করে পরীক্ষার জন্য। **সুইচ `ALLOW_DB_RESET=true` না থাকলে (production-এ ডিফল্টে) সবসময় 403।** production-এ চালু করলে সব ব্যবসার সব ডেটা মুছে যায়; কাজ শেষে সুইচ বন্ধ করুন।

### `POST /admin/reset-database`

ব্যবসা-নির্দিষ্ট পথ নয় (`/b/:slug` নেই)। শর্ত, এই ক্রমে: (১) server-এ `ALLOW_DB_RESET=true` (যেকোনো `NODE_ENV`-এ; সুইচ না দিলে production-এও বন্ধ), (২) লগইন করা, সক্রিয় platform owner (`isPlatformOwner`), (৩) body-র পাসওয়ার্ড ঠিক ও `confirmText` হুবহু `RESET`। মিনিটে ৫টির বেশি অনুরোধে 429; ১৫ মিনিটে ৫ বার পাসওয়ার্ড ভুল হলে ১৫ মিনিটের জন্য 429 `RATE_LIMITED`।

```json
{ "password": "নিজের পাসওয়ার্ড", "confirmText": "RESET" }
```

**রাখা হয়** (খালি হয় না): `users`, `roles`, `permissions`, `role_permissions`, `user_business_access`, `businesses`, `sessions` (যাতে মালিক লগইন থাকেন), আর `_prisma_migrations`। বাকি সব টেবিল (পণ্য, গ্রাহক, কেনা, স্টক, অর্ডার, ডেলিভারি, আদায়, খাতা, খরচ, পুঁজি, অনুরোধ, `document_counters`, `audit_logs` ইত্যাদি) এক transaction-এ `TRUNCATE … RESTART IDENTITY CASCADE`-এ খালি হয়; টেবিলের তালিকা ডাটাবেস থেকে আসে। এরপর `audit_logs`-এ একটাই সারি থাকে: `database.reset`। পরে প্রতিটা ব্যবসার মূল সরবরাহকারী ও ডিফল্ট খরচের ধরন ফিরে পেতে `npm run db:seed` চালাতে হয়।

সফল 200:

```json
{
  "truncatedCount": 33,
  "truncatedTables": ["audit_logs", "capital_entries", "…"],
  "preservedTables": [
    "businesses",
    "permissions",
    "role_permissions",
    "roles",
    "sessions",
    "user_business_access",
    "users"
  ]
}
```

ত্রুটি: 403 `DATABASE_RESET_NOT_ALLOWED` (সুইচ `ALLOW_DB_RESET=true` নেই); 403 `DATABASE_RESET_FORBIDDEN` (platform owner নন); 400 `PASSWORD_INVALID` (`password`); 400 `CONFIRM_TEXT_INVALID` (`confirmText`); 409 `DATABASE_RESET_UNSUPPORTED` (রাখা কোনো টেবিল খালি-হওয়া টেবিলের উপর নির্ভর করে, কিছু মোছা হয়নি)।

---

## ১৪-ঙ. ব্যাংক ও মোবাইল অ্যাকাউন্ট (নতুন ২০২৬-১২-২২)

টাকা কোন অ্যাকাউন্টে ঢুকল বা কোন অ্যাকাউন্ট থেকে গেল, তা প্রতিটা লেনদেনে রাখা হয়।

### নিয়ম

- অ্যাকাউন্ট প্রতি ব্যবসার আলাদা। `channel`: `bank` (চেকও এখানে জমা হয়) বা ব্যবসার মোবাইল পদ্ধতির key (`bkash`, `nagad`)। নগদের অ্যাকাউন্ট নেই।
- **কখন বাধ্যতামূলক:** কোনো `channel`-এ ব্যবসার অন্তত একটা **সক্রিয়** অ্যাকাউন্ট থাকলে ওই পদ্ধতির লেনদেনে অ্যাকাউন্ট দিতেই হবে (400 `PAYMENT_ACCOUNT_REQUIRED`)। অ্যাকাউন্ট না খোলা পর্যন্ত সব আগের মতো।
- অ্যাকাউন্টের নিজের কোনো ব্যালেন্স বা শুরুর ব্যালেন্স নেই: ব্যালেন্স = যে খাতার লাইনগুলোতে ওই অ্যাকাউন্ট আছে তাদের যোগফল। অ্যাকাউন্ট খোলার আগের টাকা "অনির্ধারিত" থাকে, `POST method-transfers` (`fromAccountId` ছাড়া, `toAccountId` সহ; `fromMethod`=`toMethod` চলবে) দিয়ে ভাগ করা হয়।
- ফান্ড-আটকানো চালু থাকলে (`fundControl: block`) চেক হয় অ্যাকাউন্ট-পিছু; অ্যাকাউন্ট ছাড়া টাকার থলি আগের মতো পদ্ধতি-পিছু। `fund/position`-এর `byMethod[].available` এখন শুধু অ্যাকাউন্টের বাইরের টাকা।
- কিছুই মোছা নয়, নিষ্ক্রিয়। নিষ্ক্রিয় অ্যাকাউন্টের পুরনো লেনদেন থাকে, নতুন লেনদেন নয়।
- **ধরন (`accountType`, নতুন ২০২৬-১২-২৫):** `current` | `savings` | `snd` (SND/STD) | `cc` (ক্যাশ ক্রেডিট) | `od` (OD/SOD) | `other`। নতুন ব্যাংক অ্যাকাউন্টে বাধ্যতামূলক; আগে খোলা অ্যাকাউন্টে `null` থাকতে পারে। মোবাইল অ্যাকাউন্টে সবসময় `null` (পাঠালে বাদ যায়)।
- **CC/OD লিমিট (`overdraftLimit`, নতুন ২০২৬-১২-২৫):** ব্যাংক অ্যাকাউন্ট শূন্যের কত নিচে নামতে পারে। বসানো থাকলে ওই অ্যাকাউন্ট থেকে টাকা বের হওয়ার প্রতিটা পথে (কেনা, খরচ, পুঁজি তোলা, সরানো, ঋণ শোধ, হাতের এন্ট্রি, টাকা-ঢোকা এন্ট্রি বাতিলের যেগুলো ফান্ড যাচাই করে) `ব্যালেন্স + লিমিট`-এর বেশি হলে 409 `ACCOUNT_LIMIT_INSUFFICIENT`, `fundControl` চালু-বন্ধ যা-ই হোক, মালিকসহ সবার জন্য। সংশোধনে শুধু বাড়তি অংশ গোনা হয়। `null` = লিমিট নেই (আগের নিয়ম: শুধু `fundControl`); `"0"` = শূন্যের নিচে নামবে না। মোবাইল অ্যাকাউন্টে নেই।
- `fundControl: block`-এ লিমিট থেকে নেওয়া টাকা অন্য থলির খরচ আটকায় না।

### Endpoint

**`GET payment-accounts`** → `{ items: Account[], channels: string[] }` (সর্বোচ্চ ১০০, পাতাভাগ নেই: এটা বাছাইয়ের তালিকা)। `Account`: `id`, `channel`, `bankName`, `branchName`, `accountType`, `accountName`, `numberLast4`, `note`, `isActive`, `version`, `createdAt`; `accountNumber` ও `overdraftLimit` (টাকা বা `null`) শুধু `payment.account.manage` থাকলে। ক্রম: সক্রিয়গুলো আগে, তার ভেতরে শেষে যোগ করাটা আগে।

**`POST payment-accounts`** (`Idempotency-Key` বাধ্যতামূলক): `{ channel, bankName?, branchName?, accountType?, overdraftLimit?, accountNumber, accountName, note? }`। `bank`-এ `bankName`, `branchName` ও `accountType` বাধ্যতামূলক; `overdraftLimit` পূর্ণ টাকা (স্ট্রিং), ঐচ্ছিক; `accountNumber` ৪-৪০ অক্ষর (`A-Z 0-9` ফাঁক `-`)।

**`PATCH payment-accounts/:id`**: শুধু বদলানো ঘর: `bankName`, `branchName`, `accountNumber`, `accountName`, `accountType`, `overdraftLimit` (`null` = লিমিট তুলে দেওয়া), `note`, `isActive`, `reason`। নম্বর, লিমিট বা `isActive` বদলালে `reason` বাধ্যতামূলক। `channel` বদলায় না।

**`GET payment-accounts/balances`** → `{ accounts: [Account-এর পরিচয় + branchName, accountType, isActive, balance, overdraftLimit, available], others: [{ method, balance, unassigned }], total }`। `others` = অ্যাকাউন্টের বাইরের থলি (নগদ সবসময় থাকে, বাকিগুলো শূন্য না হলে); `unassigned: true` মানে ওই পদ্ধতির অ্যাকাউন্ট আছে অথচ এই টাকা কোনোটায় নেই। `total` = ক্যাশ বইয়ের closing। `available` = `balance + overdraftLimit` (আর কত খরচ করা যাবে); লিমিট না থাকলে `null`।

**`GET payment-accounts/:id/statement?from=&to=&page=`** → `{ account, from, to, openingBalance, totalIn, totalOut, closingBalance, items (accounts/ledger-এর সারি), page, pageSize, total }`। `from`/`to` না দিলে চলতি মাস। `account` = `balances`-এর সারির মতো একই ঘর, সময়সীমা যা-ই হোক এখনকার অবস্থা।

### লেনদেনে নতুন ঘর

| Endpoint                                    | request                                           | response                         |
| ------------------------------------------- | ------------------------------------------------- | -------------------------------- |
| `collections` (POST, PATCH, সংশোধনের অনুরোধ) | `accountId`                                       | `account`                        |
| `deliveries` (গাড়ি ভাড়া)                    | `freightAccountId`                                | —                                |
| `purchases` (POST, PATCH, অনুরোধ)            | `paymentAccountId` (`paidAmount` > 0 হলে)         | `paymentAccount`                 |
| `expenses` (POST, PATCH, অনুরোধ)             | `accountId`                                       | `account`                        |
| `capital`                                   | `accountId`                                       | `account`                        |
| `method-transfers`                          | `fromAccountId` (ঐচ্ছিক), `toAccountId`            | `fromAccount`, `toAccount`       |
| `fund-transfers`                            | `accountId` (প্রেরক), `toAccountId` (প্রাপক ব্যবসার) | `account` (নিজের পাশের)          |
| `commission-entries` (POST, PATCH)          | `method?`, `accountId`                            | `method`, `account`              |
| `accounts/entries`                          | `accountId`                                       | `account` (`accounts/ledger`-এও) |

`account` = `null` বা `{ id, channel, bankName, accountName, numberLast4 }`। সংশোধনে পদ্ধতি অন্য `channel`-এ গেলে অ্যাকাউন্ট নিজে থেকে খালি হয় (নতুন পদ্ধতির অ্যাকাউন্ট থাকলে দিতে হবে); কিছু না বদলালে পুরনো (অ্যাকাউন্টহীন বা নিষ্ক্রিয়) মান থাকে। সরবরাহকারী পেমেন্ট (বন্ধ) অ্যাকাউন্ট রাখে না।

`method-transfers`-এ একই পদ্ধতির দুই আলাদা অ্যাকাউন্টের মধ্যে সরানো চলে (ব্যাংক → ব্যাংক)।

### ত্রুটি (অ্যাকাউন্ট)

| code                                          | status | field                                                                 | কখন                                                                                         |
| --------------------------------------------- | ------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `PAYMENT_ACCOUNT_REQUIRED`                    | 400    | `accountId` / `paymentAccountId` / `freightAccountId` / `toAccountId` | ওই পদ্ধতির সক্রিয় অ্যাকাউন্ট আছে, দেওয়া হয়নি                                                    |
| `PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE`       | 400    | ঐ ঘর                                                                  | নেই, অন্য ব্যবসার বা নিষ্ক্রিয়                                                                  |
| `PAYMENT_ACCOUNT_METHOD_INVALID`              | 400    | ঐ ঘর                                                                  | অ্যাকাউন্টটা ওই পদ্ধতির নয়                                                                     |
| `PAYMENT_ACCOUNT_NOT_FOUND`                   | 404    | —                                                                     | `PATCH`, `statement`                                                                        |
| `PAYMENT_ACCOUNT_DUPLICATE`                   | 409    | `accountNumber`                                                       | একই `channel`-এ একই নম্বর                                                                    |
| `PAYMENT_ACCOUNT_TOO_LARGE`                   | 409    | —                                                                     | ১০০-র বেশি অ্যাকাউন্ট                                                                         |
| `CHANNEL_UNKNOWN`                             | 400    | `channel`                                                             | ব্যবসা ওই ধরনের টাকা নেয় না                                                                  |
| `BANK_NAME_REQUIRED` / `BRANCH_NAME_REQUIRED` | 400    | `bankName` / `branchName`                                             | ব্যাংক অ্যাকাউন্টে খালি                                                                        |
| `ACCOUNT_TYPE_REQUIRED`                       | 400    | `accountType`                                                         | নতুন ব্যাংক অ্যাকাউন্টে ধরন নেই (২০২৬-১২-২৫)                                                    |
| `ACCOUNT_LIMIT_INSUFFICIENT`                  | 409    | —                                                                     | ব্যাংক অ্যাকাউন্টের ব্যালেন্স ও CC/OD লিমিট মিলিয়েও যথেষ্ট নয়; কোনো অঙ্ক সাড়ায় আসে না (২০২৬-১২-২৫) |
| `TO_ACCOUNT_INVALID`                          | 400    | `toAccountId`                                                         | একই অ্যাকাউন্টে সরানো                                                                         |
| `COMMISSION_METHOD_UNKNOWN`                   | 400    | `method`                                                              | ব্যবসার পদ্ধতি নয়                                                                             |

---

## ১৪-চ. ব্যাংক ঋণ ও ব্যালেন্সশিট (নতুন ২০২৬-১২-২২)

সব endpoint owner-only (`capital.view` / `capital.manage`)।

### ঋণ: `b/:businessSlug/loans`

মালিকের ব্যবসাগুলোর **বাইরে** থেকে নেওয়া ঋণ (ব্যাংক বা ব্যক্তি)। ঋণ আয় নয়, পুঁজিও নয়: টাকা ঢোকে (`loan_in`) আর সমান দেনা হয়। কিস্তির আসল (`loan_out`) দেনা কমায়, খরচ নয়; সুদ একই transaction-এ "Loan interest" ধরনের সাধারণ খরচ হিসেবে ওঠে, তাই সব খরচ ও লাভের হিসাবে আপনা থেকেই আসে।

- **`POST loans`** (`Idempotency-Key` ঐচ্ছিক; একই key আবার দিলে 200): `{ "lenderName" (১–১২০), "method", "accountId"?, "amount", "entryDate"?, "note"? }` → 201, ঋণ (নিচে)। কোড `LOAN-0001`। তারিখ পেছনের চলে, ভবিষ্যতের নয়।
- **`GET loans?status=active|void&page=`** → `{ items, page, pageSize, total, totalOutstanding }`।
- **`GET loans/:id`** → `{ id, code, lenderName, entryDate, method, account, amount, repaid, outstanding, interestPaid, note, status, createdBy, createdAt, voidReason, repayments: [{ id, code, entryDate, method, account, principal, interest, note, status, createdBy, createdAt, voidReason }] }`।
- **`POST loans/:id/repayments`** (`Idempotency-Key` ঐচ্ছিক): `{ "method", "accountId"?, "principal", "interest"?, "entryDate"?, "note"? }` → 201, ঋণের বিস্তারিত। `principal` বাকির বেশি নয়; `principal + interest > 0`; শুধু সুদ দিলে `principal: "0"`। ফান্ড-নিয়ন্ত্রণ চালু থাকলে 409 `FUND_INSUFFICIENT`।
- **`POST loans/:id/repayments/:repaymentId/void`** `{ "reason" }` (৩–৫০০) → 200; কিস্তি, তার সুদের খরচ ও খাতার সারি একসাথে বাতিল।
- **`POST loans/:id/void`** `{ "reason" }` → 200; সক্রিয় কিস্তি থাকলে 409 `LOAN_HAS_REPAYMENTS`।
- কিস্তির সুদের খরচ আলাদা করে বাতিল বা সংশোধন হয় না: 409 `EXPENSE_FROM_LOAN`।

### ব্যালেন্সশিট: `b/:businessSlug/balance-sheet`

- **`GET balance-sheet?date=&compareDate=`** → `{ current, previous, change }`। `change` = `current` − `previous`, একই ঘরগুলোতে (`assets`, `liabilities`, `equity`, `liabilitiesAndEquity`); `previous` না থাকলে `null`। `date` না দিলে আজ; ভবিষ্যৎ নয়। `compareDate` দিলে সেটা `date`-এর আগের হতে হবে, না দিলে `previous: null`। প্রতিটা অংশ:

```json
{
  "date": "2026-12-22",
  "assets": {
    "cash": "850000.00",
    "bankMobile": "0.00",
    "stock": "300000.00",
    "customerReceivable": "90000.00",
    "supplierAdvance": "0.00",
    "interBusinessReceivable": "0.00",
    "total": "1240000.00"
  },
  "liabilities": {
    "supplierPayable": "200000.00",
    "customerAdvance": "0.00",
    "interBusinessPayable": "0.00",
    "bankLoan": "0.00",
    "bankOverdraft": "0.00",
    "total": "200000.00"
  },
  "equity": { "capital": "1000000.00", "retained": "40000.00", "total": "1040000.00" },
  "liabilitiesAndEquity": "1240000.00",
  "check": { "expectedRetained": "40000.00", "difference": "0.00", "balanced": true },
  "costComplete": true
}
```

- `assets.total = liabilitiesAndEquity` সবসময়, কারণ `retained` = সম্পদ − দায় − পুঁজি। আসল যাচাই `check`: `retained` রিপোর্টের নিট লাভের সাথে মেলে কি না (ফান্ড পাতার `profitCheck`-এর একই নিয়ম)।
- টাকা, বাকি, দেনা, পুঁজি ও ঋণ এখন সক্রিয় রেকর্ড থেকে, প্রতিটা নিজের তারিখে; তাই বাতিল বা সংশোধন আগের দিনগুলোতেও প্রতিফলিত হয়। স্টক FIFO মূল্য, যেখানে পরের সংশোধন সেই দিনেই বসে; তাই পরে সংশোধিত পুরনো তারিখে `difference` আসতে পারে।
- `cash` = `cashMethodKeys`-এর ও পদ্ধতিহীন টাকা (কোনো অ্যাকাউন্টে নয়) + টাইপ-করা আগের মাস; বাকি সব `bankMobile`। **`bankOverdraft`** (নতুন ২০২৬-১২-২৫): এখন CC/OD লিমিট বসানো আছে এমন ব্যাংক অ্যাকাউন্টের ওই দিনের শূন্যের নিচের অংশ, দেনা হিসেবে; `bankMobile`-এ তা কাটা হয় না।
- **`GET balance-sheet/transactions?list=in|out|sales|purchases&group=&from=&to=&page=&all=`** → `{ from, to, items: [{ id, date, type, party, reference, amount }], page, pageSize, total, totalAmount }`। না দিলে চলতি মাস। `in`/`out` = খাতার টাকা (পদ্ধতি-বদল বাদে); `group` (`all` ডিফল্ট, `collections`, `expenses`, `commission`, `supplier_payments` (কেনার সময়ের নগদসহ), `loans`, `capital`) শুধু এ দুটোয় খাটে। `sales` = ডেলিভারি, `purchases` = কেনা (টাকা দেওয়া হোক বা না হোক)। টাইপ-করা আগের মাস তালিকায় আসে না। `totalAmount` সব পাতার যোগফল।
- **`GET balance-sheet/totals?from=&to=`** (২০২৬-১২-২৪) → `{ from, to, salesAmount, purchasesAmount }`: ওই সময়ের সক্রিয় ডেলিভারি ও কেনার মোট, হুবহু `transactions?list=sales` ও `list=purchases`-এর `totalAmount`, সারি ছাড়া। না দিলে চলতি মাস। অনুমতি ও ত্রুটি `transactions`-এর মতোই (`capital.view`; `FROM_INVALID`, `TO_INVALID`)।

### ত্রুটি (ঋণ ও ব্যালেন্সশিট)

| code                                              | status | field                    | কখন আসে                                   |
| ------------------------------------------------- | ------ | ------------------------ | ----------------------------------------- |
| `LOAN_NOT_FOUND`                                  | 404    |                          | ঋণ নেই বা অন্য ব্যবসার                      |
| `LOAN_REPAYMENT_NOT_FOUND`                        | 404    |                          | এই ঋণের এমন কিস্তি নেই                     |
| `LOAN_ALREADY_VOID`                               | 409    |                          | বাতিল ঋণে কিস্তি বা আবার বাতিল             |
| `LOAN_REPAYMENT_ALREADY_VOID`                     | 409    |                          | কিস্তি আগেই বাতিল                          |
| `LOAN_HAS_REPAYMENTS`                             | 409    |                          | সক্রিয় কিস্তিসহ ঋণ বাতিল                    |
| `LOAN_PRINCIPAL_TOO_LARGE`                        | 409    | `principal`              | আসল বাকির বেশি                            |
| `LOAN_METHOD_UNKNOWN`                             | 400    | `method`                 | ব্যবসার পদ্ধতি নয়, বা এতে সুদ দেওয়া যায় না   |
| `LOAN_DATE_INVALID` / `LOAN_DATE_IN_FUTURE`       | 400    | `entryDate`              | ভুল, ঋণের আগের বা ভবিষ্যতের তারিখ           |
| `PRINCIPAL_TOO_SMALL` / `INTEREST_TOO_SMALL`      | 400    | `principal` / `interest` | ঋণাত্মক অঙ্ক                                |
| `EXPENSE_FROM_LOAN`                               | 409    |                          | কিস্তির সুদের খরচ আলাদা করে বাতিল বা সংশোধন |
| `DATE_INVALID` / `DATE_IN_FUTURE`                 | 400    | `date`                   | ব্যালেন্সশিটের তারিখ                        |
| `COMPARE_DATE_INVALID` / `COMPARE_DATE_IN_FUTURE` | 400    | `compareDate`            | তুলনার তারিখ (`date`-এর আগের হতে হবে)      |

---

## ১৪-ছ. কর্মচারী ও বেতন (payroll) (নতুন ২০২৬-১২-৩১)

ব্যবসা যাঁদের রাখে, তাঁদের তালিকা আর প্রতি মাসে কাকে কত দেওয়া হলো।

### মূল নিয়ম

- **বেতন পদবির নয়, মানুষের।** `employees.monthlySalary` প্রতিটা কর্মচারীর নিজের; পদবি (`employee-designations`) শুধু একটা নাম, তাতে কোনো টাকা নেই। তাই দুইজন "ম্যানেজার" ভিন্ন বেতনে থাকতে পারেন, এবং পরিশোধের সময়ও অঙ্ক হাতে বদলানো যায়।
- **ইতিহাস রাখা হয়।** ধার্য বেতন প্রতিবার বসানোর সময় `employee_salary_changes`-এ একটা সারি লেখা হয়: কত হলো, **আগে কত ছিল**, কোন তারিখ থেকে, আর কেন। এই টেবিল শুধু-যোগ-হয় (trigger), তাই ইতিহাস কখনো বদলায় না। `GET employees/:id/salary-history` দিয়ে পড়া যায়।
- **কিছু মোছা হয় না।** যিনি চলে গেছেন, তাঁকে কারণসহ নিষ্ক্রিয় করা হয় (`deactivate`); কারণটা সারিতেই থাকে (`inactiveReason`), পরে ফিরলে `activate`।
- **বেতনের ঘর সার্ভারে লুকানো।** `employee.salary.view` ছাড়া `monthlySalary` ও `monthlySalaryTotal` উত্তরেই থাকে না (কেবল frontend-এ লুকানো নয়)। `salary-history` পুরোটাই ওই অনুমতির পেছনে।
- **ধার্য বেতন বদল আর্থিক সংশোধন:** `employee.salary.edit` লাগে (ডিফল্টে মালিক-স্তর) এবং `reason` বাধ্যতামূলক। যাঁর সরাসরি অনুমতি নেই, তিনি সংশোধনের অনুরোধ পাঠান (`entityType: "employee"`, §১২)।

### পদবি: `b/:businessSlug/employee-designations`

- **`GET ?active=true|false|all&sort=newest|name`** → `{ items: [{ id, nameEn, nameBn, sortOrder, isActive, employeeCount, version, createdAt, updatedAt }] }`। `employeeCount` = ওই পদবির সক্রিয় কর্মচারীর সংখ্যা। তালিকা ছোট, তাই পাতা নেই।
- **`POST`** (`employee.designation.manage`): `{ "nameEn" (১–৮০), "nameBn" (১–৮০), "sortOrder"? }` → 201।
- **`PATCH :id`**: নাম ও ক্রম `employee.designation.manage`; `isActive` বদলাতে `employee.deactivate` **ও** `reason`। নিষ্ক্রিয় পদবিতে নতুন কর্মচারী যোগ করা যায় না (400 `EMPLOYEE_DESIGNATION_NOT_FOUND_OR_INACTIVE`)।

### কর্মচারী: `b/:businessSlug/employees`

একজন কর্মচারী সিস্টেমের ইউজার **নয়** — ড্রাইভার, লোডার, গার্ড কেউ লগইন করেন না। যাঁরা করেন, তাঁদের `userId` দিয়ে জোড়া যায় (এক ব্যবসায় এক ইউজারের একটাই কর্মচারী-সারি)।

- **`GET ?search=&designationId=&active=&sort=&page=`** (`employee.view`) → `{ items, page, pageSize, total }`, প্রতি পাতায় ১০। `search` নাম, ফোন ও কোডে মেলে। `sort=name` ফর্মের বাছাই-তালিকার জন্য; ডিফল্ট শেষেরটা আগে।
- **`GET summary`** (`employee.view`) → `{ employeeCount, activeCount, inactiveCount, monthlySalaryTotal? }`। `monthlySalaryTotal` শুধু **সক্রিয়** কর্মচারীদের ধার্য বেতনের যোগ (`employee.salary.view`)।
- **`GET :id`** → এক কর্মচারী (নিচের ঘরগুলো)।
- **`POST`** (`employee.manage`): `{ "name" (১–১২০), "designationId", "monthlySalary"?, "joiningDate"?, "phone"?, "userId"?, "address"?, "nid"?, "note"? }` → 201। `monthlySalary` দিলে `employee.salary.view` লাগে; না দিলে `"0.00"` থেকে শুরু। `joiningDate` না দিলে আজ (ব্যবসার সময়-অঞ্চলে); পেছনের তারিখ চলে, ভবিষ্যতের নয়। কোড `EMP-0001`। তৈরির সাথেই ইতিহাসের প্রথম সারি লেখা হয় (`previousAmount: null`)।
- **`PATCH :id`** (`employee.manage`): শুধু যোগাযোগের তথ্য, পদবি, `userId`, `joiningDate`, `note`। **বেতন ও নিষ্ক্রিয় করা এখানে নয়** — তাদের নিজস্ব endpoint আছে, কারণ দুটোতেই কারণ ও ইতিহাস লাগে। কিছুই না বদলালে 400 `NOTHING_TO_CHANGE`।
- **`GET :id/salary-history?page=`** (`employee.salary.view`) → `{ items: [{ id, effectiveFrom, previousAmount, amount, reason, createdBy, createdAt }], page, pageSize, total }`, শেষেরটা আগে। `previousAmount: null` মানে ওটাই প্রথম সারি (যে বেতনে কাজ শুরু)।
- **`POST :id/salary`** (`employee.salary.view` + `employee.salary.edit`): `{ "monthlySalary", "reason" (১–৫০০), "effectiveFrom"? }` → 201, হালনাগাদ কর্মচারী। একই অঙ্ক আবার দিলে 400 `NOTHING_TO_CHANGE`। সারি লক করে একই transaction-এ বেতন, ইতিহাসের সারি, `version` ও audit — তাই দুইজন একসাথে বদলালেও গোলমাল হয় না।
- **`POST :id/deactivate`** / **`POST :id/activate`** (`employee.deactivate`): `{ "reason" (১–৫০০) }` → 201। নিষ্ক্রিয় কর্মচারী তালিকা থেকে হারান না (`?active=false`), শুধু নতুন কাজে বাছাই করা যায় না।

কর্মচারীর ঘর: `{ id, code, name, phone, designation: { id, nameEn, nameBn }, user: { id, name } | null, monthlySalary?, joiningDate, isActive, inactiveReason, inactiveAt, address, nid, note, version, createdBy, createdAt, updatedAt }`।

### সংশোধনের অনুরোধ (§১২)

`entityType: "employee"` — বদলানো যায় `monthlySalary` (`employee.salary.edit` / দেখতে `employee.salary.view`) ও `isActive` (`employee.deactivate`)। অনুরোধের নিজের তারিখ নেই, তাই অনুমোদনের দিন থেকে বেতন গোনা হয়; সরাসরি বসালে (`POST :id/salary`) `effectiveFrom` দেওয়া যায়। `entityType: "employee_designation"` — শুধু `isActive`।

### ত্রুটি (কর্মচারী)

| code                                         | status | field             | কখন                                                         |
| -------------------------------------------- | ------ | ----------------- | ----------------------------------------------------------- |
| `EMPLOYEE_NOT_FOUND`                         | 404    | —                 | নেই, বা অন্য ব্যবসার id                                       |
| `EMPLOYEE_DESIGNATION_NOT_FOUND`             | 404    | —                 | পদবি নেই, বা অন্য ব্যবসার id                                  |
| `EMPLOYEE_DESIGNATION_NOT_FOUND_OR_INACTIVE` | 400    | `designationId`   | পদবি নেই বা নিষ্ক্রিয়                                         |
| `EMPLOYEE_DESIGNATION_DUPLICATE`             | 409    | `nameEn`/`nameBn` | একই ব্যবসায় একই নামের পদবি                                   |
| `EMPLOYEE_PHONE_DUPLICATE`                   | 409    | `phone`           | একই ব্যবসায় একই ফোন নম্বর                                     |
| `EMPLOYEE_USER_DUPLICATE`                    | 409    | `userId`          | ওই ইউজারের কর্মচারী-সারি আগেই আছে                            |
| `EMPLOYEE_USER_NOT_FOUND`                    | 400    | `userId`          | ইউজার এই ব্যবসার সদস্য নন (অন্য ব্যবসার ও না-থাকা id একই বার্তা) |
| `MONTHLY_SALARY_INVALID`                     | 400    | `monthlySalary`   | টাকার রূপ নয়, বা ঋণাত্মক                                      |
| `EFFECTIVE_FROM_INVALID` / `_IN_FUTURE`      | 400    | `effectiveFrom`   | ভুল বা ভবিষ্যতের তারিখ                                        |
| `JOINING_DATE_INVALID` / `_IN_FUTURE`        | 400    | `joiningDate`     | ভুল বা ভবিষ্যতের তারিখ                                        |
| `REASON_REQUIRED`                            | 400    | `reason`          | বেতন বদল, নিষ্ক্রিয় বা সক্রিয় করায় কারণ নেই                    |
| `NOTHING_TO_CHANGE`                          | 400    | —                 | একই মান আবার পাঠানো                                         |

### বেতন পরিশোধ: `b/:businessSlug/salary-payments` (নতুন ২০২৬-১২-৩১)

**একটা পরিশোধ মানেই একটা খরচ।** প্রতিটা সক্রিয় `salary_payments` সারির সঙ্গে একই transaction-এ একটা `expenses` সারি তৈরি হয় — ব্যবসার সংরক্ষিত "Salary / বেতন" খরচের ধরনে — আর ledger-এর লাইন ওই খরচের সঙ্গেই ঝোলে। তাই বেতন আপনা থেকেই ক্যাশবুক, তহবিল (ও "টাকা নেই" বাধা), ব্যালেন্স শিট, খরচ ও মুনাফার সব রিপোর্টে গোনা হয়; টাকার জন্য দ্বিতীয় কোনো পথ নেই, অথচ ধরনটা আলাদা বলে রিপোর্টে বেতন আলাদা লাইনেই দেখা যায়।

- **সংরক্ষিত ধরন।** `expense_categories.system_key = 'salary'` যে ধরনে, সেটা payroll-এর। `GET expense-categories`-এ সেটা `isSystem: true` হয়ে আসে, সাধারণ খরচের ফর্মে দেওয়া যায় না (400 `EXPENSE_CATEGORY_RESERVED`), অন্য খরচ ওই ধরনে সরানোও যায় না, আর নিষ্ক্রিয় করা যায় না। ব্যবসার শুরুর তালিকায় "Salary" থাকলে সেটাই সংরক্ষিত হয় (seed ও migration); না থাকলে প্রথম পরিশোধের সময় "Salary / বেতন" নামে একটা তৈরি হয়।
- **ওই খরচ একা সংশোধন বা বাতিল হয় না** (409 `EXPENSE_FROM_SALARY`): পরিশোধটাই সংশোধন বা বাতিল করতে হয়, তাতে খরচ ও ledger একসাথে নড়ে।
- **অঙ্ক মন মতো।** `amount` ধার্য বেতনের সমান হতে হয় না — অগ্রিম, আংশিক বা বেশি, সবই চলে। যা ধার্য ছিল, তা `agreedSalary`-তে সারিতেই রাখা হয়, তাই পরে বেতন বাড়লেও আগের মাস বদলায় না।
- **`periodMonth` (`YYYY-MM`) কোন মাসের বেতন**, কোন মাসে দেওয়া হলো তা নয় (`paymentDate`)। এক মাসে একাধিকবার দেওয়া যায় (আংশিক), কোনো বাধা নেই।
- **`GET`** → `{ items: [পরিশোধের ঘর], page, pageSize, total }`; `?all=true`-তে ছাপার জন্য সব সারি + `totalAmount` (সক্রিয় সারির যোগ)।
- **`GET methods`** → `{ items: [...] }` — ব্যবসার `config.expenseMethods`, খরচের মতোই।
- **`GET summary?periodMonth=`** → `{ periodMonth?, totalPaid, paymentCount, employeeCount, totalAgreed, totalRemaining }`। `totalAgreed` = এখনকার সব সক্রিয় কর্মচারীর ধার্য বেতনের যোগ; `totalRemaining` কখনো ঋণাত্মক হয় না (ধার্যের বেশি দেওয়া দেনা নয়)। `periodMonth` ছাড়া সব সময়ের যোগ।
- **`GET month?periodMonth=&designationId=&page=`** → `{ periodMonth, items: [{ employee: { id, code, name, designation }, agreedSalary, paidThisMonth, remaining, paymentCount }], page, pageSize, total }`। শুধু সক্রিয় কর্মচারী; `periodMonth` না দিলে ব্যবসার সময়-অঞ্চলের চলতি মাস। মাসিক পরিশোধের পর্দা এটা দিয়েই বানানো (পাতায় ১০ জন)।
- **`GET monthly?year=` / `?fiscalYear=`** → `{ year | fiscalYear, months: [{ month, totalAmount, paymentCount }] (১২টা, খালি মাসও), totalAmount }`। দুটো একসাথে দিলে 400 `FISCAL_YEAR_NOT_ALLOWED`।
- **`POST`** (`salary.payment.create`): `{ "employeeId", "periodMonth", "amount" (> 0, স্ট্রিং), "method", "accountId"?, "paymentDate"? (ডিফল্ট আজ), "note"? }` → `{ created, payment }`। `Idempotency-Key` দিলে একই key-তে দ্বিতীয়বার কিছু লেখা হয় না (`created: false`)।
- **`POST batch`** (`salary.payment.create`): `{ "periodMonth", "method", "accountId"?, "paymentDate"?, "items": [{ "employeeId", "amount", "method"?, "accountId"?, "note"? }] }` (১–১০০ জন) → `{ created, payments: [...] }`। **একটাই transaction**: একটা লাইনেও ভুল থাকলে কেউই লেখা হয় না। লাইনে `method` না দিলে উপরেরটা চলে। এক `Idempotency-Key` পুরো run-এর জন্য।
- **`POST :id/void`** (`salary.payment.void` + `reason`) → 200: পরিশোধ, তার খরচ আর ledger-এর লাইন একসাথে বাতিল হয়। কিছুই মোছা হয় না; বাতিল সারি তালিকায় থাকে (`?status=void`), কোনো যোগে নয়।

পরিশোধের ঘর: `{ id, code, employee: { id, code, name, designation }, periodMonth, paymentDate, method, account: { id, channel, bankName, accountName, numberLast4 } | null, amount, agreedSalary, note, status, version, expenseId, createdBy, createdAt, voidedAt, voidReason, voidedBy, updatedAt }`।

### সংশোধনের অনুরোধ: বেতন পরিশোধ

`entityType: "salary_payment"` — বদলানো যায় `amount`, `paymentDate`, `periodMonth`, `method`, `accountId`, `note` (সবগুলোরই সরাসরি অনুমতি `salary.payment.edit`, দেখতে `salary.payment.view`); বাতিল `salary.payment.void`। অনুমোদনে পরিশোধ ও তার খরচ একসাথে বদলায়, আর ledger-এর লাইন restate হয় (টাকা পুরনো নগদ/ব্যাংকের খোপ থেকে সরে নতুনটায় গোনা হয়)।

### ত্রুটি (বেতন পরিশোধ)

| code                            | status | field                      | কখন                                                               |
| ------------------------------- | ------ | -------------------------- | ----------------------------------------------------------------- |
| `SALARY_PAYMENT_NOT_FOUND`      | 404    | —                          | নেই, বা অন্য ব্যবসার id                                             |
| `SALARY_PAYMENT_ALREADY_VOID`   | 409    | —                          | আগেই বাতিল হওয়া পরিশোধ আবার বাতিল বা সংশোধন                         |
| `EMPLOYEE_NOT_FOUND_OR_INACTIVE`| 400    | `employeeId` / `items.N.employeeId` | কর্মচারী নেই, বা অন্য ব্যবসার id                           |
| `EMPLOYEE_DUPLICATE`            | 400    | `items.N.employeeId`       | একই মানুষ একই run-এ দুইবার                                         |
| `AMOUNT_TOO_SMALL`              | 400    | `amount` / `items.N.amount`| শূন্য বা তার কম                                                    |
| `PERIOD_MONTH_INVALID`          | 400    | `periodMonth`              | `YYYY-MM` নয় (যেমন `2026-13`)                                      |
| `SALARY_METHOD_UNKNOWN`         | 400    | `method` / `items.N.method`| ব্যবসার `expenseMethods`-এ নেই                                      |
| `SALARY_BATCH_EMPTY`            | 400    | `items`                    | কাউকে দেওয়া হয়নি                                                   |
| `SALARY_BATCH_TOO_LARGE`        | 400    | `items`                    | ১০০ জনের বেশি এক অনুরোধে                                            |
| `PAYMENT_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD` | 400 | `paymentDate` | ভুল, ভবিষ্যতের, বা অনুমোদিত সীমার চেয়ে পুরনো তারিখ |
| `PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE` | 400 | `accountId` / `items.N.accountId` | অ্যাকাউন্ট এই ব্যবসার নয়, নিষ্ক্রিয়, বা ভুল চ্যানেলের |
| `EXPENSE_CATEGORY_RESERVED`     | 400    | `categoryId` / `isActive`  | সংরক্ষিত ধরনে সাধারণ খরচ, বা সেটা নিষ্ক্রিয় করার চেষ্টা                |
| `EXPENSE_FROM_SALARY`           | 409    | —                          | বেতনের খরচ একা সংশোধন বা বাতিলের চেষ্টা                              |
| `FUND_INSUFFICIENT`             | 409    | —                          | তহবিলে টাকা নেই (ব্যবসার "টাকা নেই" বাধা চালু থাকলে)                   |

---

## ১৪-জ. পণ্য রিটার্ন (নতুন ২০২৭-০১-০১)

গ্রাহকের কাছ থেকে ফেরত আসা পণ্য (বিক্রয় রিটার্ন) এবং সরবরাহকারীকে ফেরত দেওয়া পণ্য (ক্রয় রিটার্ন)।

### বিক্রয় রিটার্ন (Sales Returns)

| Method | Path | Permission | বিবরণ |
|--------|------|------------|--------|
| `POST` | `/b/:slug/sales-returns` | `sales.return.create` | নতুন বিক্রয় রিটার্ন তৈরি |
| `GET` | `/b/:slug/sales-returns` | `sales.return.view` | তালিকা (পাতায়) |
| `GET` | `/b/:slug/sales-returns/:id` | `sales.return.view` | একটি রিটার্নের বিস্তারিত |
| `POST` | `/b/:slug/sales-returns/:id/void` | `sales.return.void` | রিটার্ন বাতিল |

**`POST /b/:slug/sales-returns`** — Header: `Idempotency-Key`

```jsonc
{
  "deliveryId": "string",       // বাধ্যতামূলক
  "returnDate": "YYYY-MM-DD",   // ঐচ্ছিক, ডিফল্ট আজ
  "note": "string",             // ঐচ্ছিক, সর্বোচ্চ ৫০০ অক্ষর
  "items": [
    { "deliveryItemId": "string", "quantity": "string" }  // quantity > 0, <= অবশিষ্ট
  ]
}
```

Response: `201 Created` (নতুন) বা `200 OK` (idempotent replay)। কোড `SR-XXXX`।

**`GET /b/:slug/sales-returns`** — Query: `page`, `from`, `to`, `customerId`, `deliveryId`, `status` (active/void), `all=true` (ছাপা)।

**`POST /b/:slug/sales-returns/:id/void`**

```jsonc
{ "reason": "string" }  // কমপক্ষে ৩ অক্ষর
```

#### প্রভাব
- স্টক ফেরত আসে (`stock_movements.kind = 'sales_return'`)।
- গ্রাহকের পাওনা কমে (`customer_ledger_entries.kind = 'sales_return'`)।
- বাতিলে উল্টো (`sales_return_void`)।

### ক্রয় রিটার্ন (Purchase Returns)

| Method | Path | Permission | বিবরণ |
|--------|------|------------|--------|
| `POST` | `/b/:slug/purchase-returns` | `purchase.return.create` | নতুন ক্রয় রিটার্ন তৈরি |
| `GET` | `/b/:slug/purchase-returns` | `purchase.return.view` | তালিকা (পাতায়) |
| `GET` | `/b/:slug/purchase-returns/:id` | `purchase.return.view` | একটি রিটার্নের বিস্তারিত |
| `POST` | `/b/:slug/purchase-returns/:id/void` | `purchase.return.void` | রিটার্ন বাতিল |

**`POST /b/:slug/purchase-returns`** — Header: `Idempotency-Key`

```jsonc
{
  "purchaseId": "string",       // বাধ্যতামূলক
  "returnDate": "YYYY-MM-DD",   // ঐচ্ছিক, ডিফল্ট আজ
  "note": "string",             // ঐচ্ছিক, সর্বোচ্চ ৫০০ অক্ষর
  "items": [
    { "purchaseItemId": "string", "quantity": "string" }  // quantity > 0, <= অবশিষ্ট
  ]
}
```

Response: `201 Created` (নতুন) বা `200 OK` (idempotent replay)। কোড `PR-XXXX`।

**`POST /b/:slug/purchase-returns/:id/void`**

```jsonc
{ "reason": "string" }  // কমপক্ষে ৩ অক্ষর
```

#### প্রভাব
- স্টক কমে (`stock_movements.kind = 'purchase_return'`)।
- সরবরাহকারীর পাওনা কমে (`supplier_ledger_entries.kind = 'purchase_return'`)।
- বাতিলে উল্টো (`purchase_return_void`)।

#### ত্রুটি কোড

| Code | Status | Field | কখন |
|------|--------|-------|------|
| `DELIVERY_NOT_FOUND_OR_VOID` | 404 | — | ডেলিভারি নেই বা বাতিল |
| `PURCHASE_NOT_FOUND_OR_VOID` | 404 | — | কেনা নেই বা বাতিল |
| `RETURN_QUANTITY_TOO_LARGE` | 400 | `items[i].quantity` | ফেরতের পরিমাণ অবশিষ্টের বেশি |
| `RETURN_QUANTITY_INVALID` | 400 | `items[i].quantity` | শূন্য বা ঋণাত্মক |
| `SALES_RETURN_ALREADY_VOID` | 409 | — | ইতিমধ্যে বাতিল |
| `PURCHASE_RETURN_ALREADY_VOID` | 409 | — | ইতিমধ্যে বাতিল |
| `STOCK_INSUFFICIENT` | 409 | — | বিক্রয় রিটার্ন বাতিলে স্টকে পণ্য নেই |

---

## ১৫. ত্রুটির রূপ ও কোড

### রূপ

সব ত্রুটিতে আগের ফিল্ডগুলো (`statusCode`, `error`, `message`) অপরিবর্তিত, সাথে যোগ হয়েছে:

- **`code`**: স্থির, মেশিন-পড়ার মতো নাম (`UPPER_SNAKE`)। **সব** ত্রুটিতে থাকে। বার্তার ভাষা বদলালেও code বদলায় না; frontend বার্তা বাছবে `code` দেখে।
- **`field`**: ত্রুটিটা একটা ঘরের হলে সেই ঘরের নাম (request body-র key; ভেতরের ঘর dot দিয়ে, যেমন `proposedChange.creditLimit`; header হলে `Idempotency-Key`)। ঘরের নয় এমন ত্রুটিতে থাকে না।
- **`errors[]`**: ঘরের ত্রুটি থাকলে সবসময়, প্রতিটা `{ field, code, message }`। form-এ ঘরের নিচে বার্তা দেখাতে শুধু এটাই পড়ুন।

একটা ব্যবসার নিয়মের ত্রুটি (এক ঘর):

```json
{
  "statusCode": 409,
  "error": "Conflict",
  "message": "A customer with this phone number already exists",
  "code": "PHONE_DUPLICATE",
  "field": "phone",
  "errors": [
    {
      "field": "phone",
      "code": "PHONE_DUPLICATE",
      "message": "A customer with this phone number already exists"
    }
  ]
}
```

form-এর কাঠামোর ত্রুটি (`message` আগের মতোই স্ট্রিংয়ের তালিকা; প্রতি ঘরে `errors[]`-এ একটা এন্ট্রি):

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": [
    "property defaultDiscount should not exist",
    "nameEn should not be empty",
    "phone must be shorter than or equal to 20 characters",
    "phone must be a string"
  ],
  "code": "VALIDATION_FAILED",
  "errors": [
    {
      "field": "defaultDiscount",
      "code": "DEFAULT_DISCOUNT_NOT_ALLOWED",
      "message": "property defaultDiscount should not exist"
    },
    { "field": "nameEn", "code": "NAME_EN_REQUIRED", "message": "nameEn should not be empty" },
    { "field": "phone", "code": "PHONE_INVALID", "message": "phone must be a string" }
  ]
}
```

ঘর ছাড়া ত্রুটি:

```json
{ "message": "Access denied", "error": "Forbidden", "statusCode": 403, "code": "ACCESS_DENIED" }
```

- `message` ইংরেজিতে, ডেভেলপারের জন্য। ইউজারকে দেখানোর বাংলা ও ইংরেজি বার্তা frontend-এর অনুবাদ ফাইলে `code` অনুযায়ী রাখুন; অজানা code এলে `statusCode` অনুযায়ী সাধারণ বার্তা।
- ত্রুটিতে কখনো অন্য ইউজার বা অন্য রেকর্ডের তথ্য (id, নাম, ফোন, ইমেইল) থাকে না। অন্য ব্যবসার id আর না-থাকা id-র উত্তর হুবহু এক। লগইনের সব ব্যর্থতায় একই `INVALID_CREDENTIALS`।

### form-এর কাঠামোর code (`VALIDATION_FAILED`-এর `errors[]`-এ)

রূপ `<ঘর>_<সমস্যা>`; ঘরের নাম `camelCase` থেকে `UPPER_SNAKE` (`nameEn` → `NAME_EN`, `proposedChange.creditLimit` → `CREDIT_LIMIT`)। প্রতি ঘরে একটাই code: আগে `REQUIRED`, তারপর `INVALID`, তারপর বাকিগুলো।

| সমস্যা         | কখন আসে                                                                             | উদাহরণ                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `REQUIRED`    | ঘরটা বাধ্যতামূলক কিন্তু খালি বা নেই                                                     | `NAME_EN_REQUIRED`, `REASON_REQUIRED`, `NOTE_REQUIRED`                                                                                         |
| `INVALID`     | ধরন বা রূপ ভুল (সংখ্যার জায়গায় লেখা, টাকা `"570"` রূপে নয়, ভুল uuid, তালিকার বাইরের মান) | `PHONE_INVALID`, `CREDIT_LIMIT_INVALID`, `CATEGORY_ID_INVALID`, `KIND_INVALID`                                                                 |
| `TOO_SHORT`   | নির্দিষ্ট অক্ষরের চেয়ে ছোট                                                             | `REASON_TOO_SHORT` (৩), `NOTE_TOO_SHORT` (৩)                                                                                                   |
| `TOO_LONG`    | নির্দিষ্ট অক্ষরের চেয়ে বড়                                                              | `NAME_EN_TOO_LONG` (১২০), `REASON_TOO_LONG` (৫০০)                                                                                              |
| `TOO_SMALL`   | সংখ্যা সর্বনিম্নের নিচে                                                                | `PAGE_TOO_SMALL`                                                                                                                               |
| `TOO_LARGE`   | সংখ্যা সর্বোচ্চের উপরে                                                                 | `SORT_ORDER_TOO_LARGE` (১০০০০)                                                                                                                 |
| `NOT_ALLOWED` | এই endpoint এই ঘর নেয় না                                                            | `DEFAULT_SALE_PRICE_NOT_ALLOWED` (পণ্যে বিক্রয়মূল্য নেই), `PURCHASE_PRICE_NOT_ALLOWED` / `LAST_PURCHASE_PRICE_NOT_ALLOWED` (কেনা-দাম শুধু কেনা থেকে) |

query string-এর ভুলও (`?page=0`) একই রূপে আসে, `field` হলো query-র নাম।

### ব্যবসার নিয়মের code

| code                                                                                              | status    | `field`                                                                                              | কখন আসে                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **সাধারণ**                                                                                        |           |                                                                                                      |                                                                                                                                                                |
| `VALIDATION_FAILED`                                                                               | 400       | - (`errors[]`-এ ঘরগুলো)                                                                               | form-এর কাঠামো ভুল (উপরের টেবিল)                                                                                                                                |
| `BAD_REQUEST`                                                                                     | 400       | -                                                                                                    | অন্য কোনো ভুল অনুরোধ (যেমন ভাঙা JSON)                                                                                                                             |
| `ID_INVALID`                                                                                      | 400       | -                                                                                                    | পথের id (`/products/:id`) সঠিক uuid নয়                                                                                                                         |
| `NOTHING_TO_CHANGE`                                                                               | 400       | -                                                                                                    | সংশোধনে পাঠানো সব মান আগের মতোই                                                                                                                                |
| `REASON_REQUIRED`                                                                                 | 400       | `reason`                                                                                             | দাম, বাকি, সীমা বা সক্রিয়-অবস্থা বদলে কারণ লেখা হয়নি                                                                                                             |
| `UNAUTHENTICATED`                                                                                 | 401       | -                                                                                                    | লগইন নেই বা সেশন শেষ (একবার refresh, অংশ ৩)                                                                                                                    |
| `ACCESS_DENIED`                                                                                   | 403       | -                                                                                                    | এই কাজ বা ব্যবসার অনুমতি নেই                                                                                                                                     |
| `ORIGIN_NOT_ALLOWED`                                                                              | 403       | -                                                                                                    | অবিশ্বস্ত ওয়েবসাইট থেকে বদলানোর অনুরোধ (কনফিগারেশনের ভুল)                                                                                                          |
| `NOT_FOUND`                                                                                       | 404       | -                                                                                                    | জিনিসটা নেই (নির্দিষ্ট code না থাকলে)                                                                                                                            |
| `ROUTE_NOT_FOUND`                                                                                 | 404       | -                                                                                                    | এমন কোনো API পথ নেই                                                                                                                                            |
| `CONFLICT`                                                                                        | 409       | -                                                                                                    | অন্য কোনো সংঘাত (নির্দিষ্ট code না থাকলে)                                                                                                                         |
| `RATE_LIMITED`                                                                                    | 429       | -                                                                                                    | অল্প সময়ে বেশি চেষ্টা; `Retry-After` সেকেন্ড পর্যন্ত অপেক্ষা                                                                                                         |
| `SERVICE_UNAVAILABLE`                                                                             | 503       | -                                                                                                    | ডাটাবেস পাওয়া যাচ্ছে না, সার্ভার সাময়িক বন্ধ                                                                                                                      |
| `INTERNAL_ERROR`                                                                                  | 500       | -                                                                                                    | অপ্রত্যাশিত ত্রুটি                                                                                                                                                 |
| **লগইন ও পাসওয়ার্ড**                                                                               |           |                                                                                                      |                                                                                                                                                                |
| `INVALID_CREDENTIALS`                                                                             | 401       | -                                                                                                    | লগইন ব্যর্থ (ভুল পাসওয়ার্ড, অজানা ইউজার, নিষ্ক্রিয় বা লক, সবই একই)                                                                                                   |
| `CURRENT_PASSWORD_INCORRECT`                                                                      | 400       | `currentPassword`                                                                                    | পাসওয়ার্ড বদলে বর্তমান পাসওয়ার্ড ভুল                                                                                                                               |
| `PASSWORD_INVALID`                                                                                | 400       | `password`                                                                                           | ডাটাবেস রিসেট, পূর্ণ ব্যাকআপ, ইউজার নিষ্ক্রিয় বা অন্যের পাসওয়ার্ড রিসেটে নিজের পাসওয়ার্ড ভুল                                                                                                                       |
| `PASSWORD_REQUIRED`                                                                               | 400       | `password`                                                                                           | ইউজার নিষ্ক্রিয় বা অন্যের পাসওয়ার্ড রিসেটে নিজের পাসওয়ার্ড দেওয়া হয়নি                                                                                           |
| `SESSION_CURRENT_NOT_ALLOWED`                                                                     | 400       | -                                                                                                    | `DELETE /auth/sessions/:id`-তে এই ডিভাইসেরই id (এটার জন্য logout)                                                                                                    |
| `SESSION_NOT_FOUND`                                                                               | 404       | -                                                                                                    | `DELETE /auth/sessions/:id`-তে অন্যের, না-থাকা বা আগেই শেষ হওয়া সেশনের id                                                                                           |
| `CONFIRM_TEXT_INVALID`                                                                            | 400       | `confirmText`                                                                                        | ডাটাবেস রিসেটে লেখা `RESET` নয়                                                                                                                                 |
| `DATABASE_RESET_NOT_ALLOWED`                                                                      | 403       | -                                                                                                    | `ALLOW_DB_RESET=true` নেই                                                                                                                                      |
| `DATABASE_RESET_FORBIDDEN`                                                                        | 403       | -                                                                                                    | ডাটাবেস রিসেট platform owner ছাড়া কেউ করতে পারেন না                                                                                                            |
| `DATABASE_RESET_UNSUPPORTED`                                                                      | 409       | -                                                                                                    | রিসেট নিরাপদ নয় (রাখা টেবিল খালি-হওয়া টেবিলের উপর নির্ভর করে); কিছু মোছা হয়নি                                                                                    |
| `BACKUP_FORBIDDEN`                                                                                | 403       | -                                                                                                    | পূর্ণ ব্যাকআপ platform owner ছাড়া কেউ নিতে পারেন না                                                                                                               |
| `BACKUP_ALREADY_RUNNING`                                                                          | 409       | -                                                                                                    | আরেকটা ব্যাকআপ এখনও তৈরি হচ্ছে (একসাথে একটাই)                                                                                                                    |
| `BACKUP_TOO_LARGE`                                                                                | 409       | -                                                                                                    | ডেটার তুলনায় সার্ভারের মেমরি কম; চেষ্টা করলে পুরো software বন্ধ হয়ে যেত, তাই শুরুই হয় না                                                                              |
| `BACKUP_UNSUPPORTED`                                                                              | 409       | -                                                                                                    | এমন ধরনের ব্যবসা আছে যার ব্যাকআপ লেখা হয়নি; কোনো ব্যবসা বাদ দিয়ে ফাইল দেওয়া হয় না                                                                                 |
| `PASSWORD_TOO_SHORT`                                                                              | 400       | `password` / `newPassword`                                                                           | নতুন পাসওয়ার্ড ১০ অক্ষরের কম                                                                                                                                      |
| `PASSWORD_TOO_LONG`                                                                               | 400       | `password` / `newPassword`                                                                           | নতুন পাসওয়ার্ড ১২৮ অক্ষরের বেশি                                                                                                                                   |
| `PASSWORD_MATCHES_IDENTITY`                                                                       | 400       | `password` / `newPassword`                                                                           | পাসওয়ার্ড ইউজারের নিজের ইমেইল বা ফোন                                                                                                                            |
| **Settings: ইউজার ও রোল**                                                                         |           |                                                                                                      |                                                                                                                                                                |
| `USER_NOT_FOUND`                                                                                  | 404       | -                                                                                                    | ইউজার নেই বা এই ব্যবসার নয়; খোঁজে কেউ মেলেনি                                                                                                                     |
| `USER_ALREADY_EXISTS`                                                                             | 409       | -                                                                                                    | এই ইমেইল বা ফোনের ইউজার আগে থেকে আছে (কে, তা বলা হয় না; `users/lookup` দিয়ে খুঁজুন)                                                                               |
| `EMAIL_OR_PHONE_REQUIRED`                                                                         | 400       | -                                                                                                    | নতুন ইউজারে ইমেইল ও ফোন দুটোই নেই                                                                                                                                |
| `PHONE_INVALID`                                                                                   | 400       | `phone`                                                                                              | ফোন নম্বর বাংলাদেশের সঠিক মোবাইল নম্বর নয়                                                                                                                        |
| `ROLE_NOT_FOUND`                                                                                  | 400 / 404 | `roleKey` (400-এ)                                                                                    | অজানা রোল                                                                                                                                                      |
| `OWNER_ROLE_FIXED`                                                                                | 400       | -                                                                                                    | `owner` রোলের অনুমতি বদলানোর চেষ্টা                                                                                                                              |
| `PERMISSION_UNKNOWN`                                                                              | 400       | `permissions`                                                                                        | তালিকায় অজানা অনুমতি (বা এই ধরনের ব্যবসায় প্রযোজ্য নয়)                                                                                                             |
| `PERMISSION_OWNER_ONLY`                                                                           | 400       | `permissions`                                                                                        | owner-only অনুমতি রোলে দেওয়ার চেষ্টা                                                                                                                             |
| `OWN_STATUS_CHANGE_FORBIDDEN`                                                                     | 400       | -                                                                                                    | নিজেকে নিষ্ক্রিয় বা সক্রিয় করার চেষ্টা                                                                                                                             |
| `PLATFORM_OWNER_PROTECTED`                                                                        | 400       | -                                                                                                    | platform owner অ্যাকাউন্ট এই API দিয়ে বদলানোর চেষ্টা                                                                                                              |
| **মাস্টার ডেটা**                                                                                   |           |                                                                                                      |                                                                                                                                                                |
| `NAME_EN_DUPLICATE`                                                                               | 409       | `nameEn`                                                                                             | এই ব্যবসায় একই ইংরেজি নামের পণ্য বা ক্যাটাগরি আছে (ছোট-বড় হাতের অক্ষর আলাদা ধরা হয় না)                                                                             |
| `PHONE_DUPLICATE`                                                                                 | 409       | `phone`                                                                                              | এই ব্যবসায় একই ফোনের গ্রাহক আছে                                                                                                                                  |
| `RECORD_DUPLICATE`                                                                                | 409       | -                                                                                                    | অন্য কোনো একই-রকম রেকর্ড আছে                                                                                                                                     |
| `CATEGORY_NOT_FOUND_OR_INACTIVE`                                                                  | 400       | `categoryId`                                                                                         | পণ্যের ক্যাটাগরি নেই বা নিষ্ক্রিয়                                                                                                                                  |
| `AREA_NAME_DUPLICATE`                                                                             | 409       | `nameEn`                                                                                             | এই ব্যবসায় একই নামের গ্রাহক-area আছে (ছোট-বড় হাতের অক্ষর আলাদা ধরা হয় না)                                                                                         |
| `AREA_NOT_FOUND_OR_INACTIVE`                                                                      | 400       | `areaId`                                                                                             | গ্রাহকের area নেই, অন্য ব্যবসার, বা নিষ্ক্রিয়                                                                                                                       |
| `AREA_NOT_FOUND`                                                                                  | 404       | -                                                                                                    | area নেই বা এই ব্যবসার নয় (PATCH `customer-areas/:id`)                                                                                                          |
| `ZONE_NAME_DUPLICATE`                                                                             | 409       | `nameEn`                                                                                             | এই ব্যবসায় একই নামের zone আছে (ছোট-বড় হাতের অক্ষর আলাদা ধরা হয় না)                                                                                               |
| `TERRITORY_NAME_DUPLICATE`                                                                        | 409       | `nameEn`                                                                                             | এই ব্যবসায় একই নামের territory আছে (`POST zones`-এ `alsoTerritory` দিলেও)                                                                                       |
| `SALES_ROUTE_NAME_DUPLICATE`                                                                      | 409       | `nameEn`                                                                                             | এই area-য় একই নামের route আছে                                                                                                                                  |
| `MARKET_NAME_DUPLICATE`                                                                           | 409       | `nameEn`                                                                                             | এই route-এ একই নামের market আছে                                                                                                                                |
| `ZONE_NOT_FOUND_OR_INACTIVE`                                                                      | 400       | `zoneId`                                                                                             | territory-র zone নেই, অন্য ব্যবসার, বা নিষ্ক্রিয়                                                                                                                   |
| `TERRITORY_NOT_FOUND_OR_INACTIVE`                                                                 | 400       | `territoryId`                                                                                        | area-র territory নেই, অন্য ব্যবসার, বা নিষ্ক্রিয়                                                                                                                   |
| `SALES_ROUTE_NOT_FOUND_OR_INACTIVE`                                                               | 400       | `routeId`                                                                                            | route নেই, অন্য ব্যবসার, বা নিষ্ক্রিয় (market তৈরি বা গ্রাহকের route)                                                                                               |
| `MARKET_NOT_FOUND_OR_INACTIVE`                                                                    | 400       | `marketId`                                                                                           | গ্রাহকের market নেই, অন্য ব্যবসার, বা নিষ্ক্রিয়                                                                                                                     |
| `SALES_ROUTE_INVALID`                                                                             | 400       | `routeId`                                                                                            | গ্রাহকের route বাছা area-র ভেতরে নয়                                                                                                                             |
| `MARKET_INVALID`                                                                                  | 400       | `marketId`                                                                                           | গ্রাহকের market বাছা route-এর উপর নয় (বা বাছা area-য় নয়)                                                                                                        |
| `SALES_ROUTE_ALREADY_USED`                                                                        | 409       | `areaId`                                                                                             | গ্রাহক আছে এমন route অন্য area-য় সরানোর চেষ্টা                                                                                                                    |
| `MARKET_ALREADY_USED`                                                                             | 409       | `routeId`                                                                                            | গ্রাহক আছে এমন market অন্য route-এ সরানোর চেষ্টা                                                                                                                  |
| `ZONE_NOT_FOUND`                                                                                  | 404       | -                                                                                                    | zone নেই বা এই ব্যবসার নয় (PATCH `zones/:id`)                                                                                                                   |
| `TERRITORY_NOT_FOUND`                                                                             | 404       | -                                                                                                    | territory নেই বা এই ব্যবসার নয় (PATCH `territories/:id`)                                                                                                        |
| `SALES_ROUTE_NOT_FOUND`                                                                           | 404       | -                                                                                                    | route নেই বা এই ব্যবসার নয় (PATCH `routes/:id`)                                                                                                                 |
| `MARKET_NOT_FOUND`                                                                                | 404       | -                                                                                                    | market নেই বা এই ব্যবসার নয় (PATCH `markets/:id`)                                                                                                               |
| `SR_TARGET_INVALID`                                                                               | 400       | -                                                                                                    | SR-এর দায়িত্বে `areaId` ও `territoryId`-এর ঠিক একটা নয়                                                                                                          |
| `SR_NOT_FOUND_OR_INACTIVE`                                                                        | 400 / 404 | `userId` / `srId`                                                                                    | দায়িত্ব বা লক্ষ্য যাঁর, বা অর্ডার/আদায়ের `srId`, এই ব্যবসার সক্রিয় বিক্রয়কর্মী নন (400); `GET sr-performance/me` বা `/:userId` বিক্রয়কর্মী নন এমন কারো (404, `field` নেই) |
| `SR_ID_NOT_ALLOWED`                                                                               | 400       | `srId`                                                                                               | বিক্রয়কর্মী নিজের অর্ডার বা আদায়ে অন্য কারো `srId` দিয়েছেন (নিজের কাজ নিজের নামে)                                                                                  |
| `AREA_ALREADY_ASSIGNED`                                                                           | 409       | `areaId`                                                                                             | area অন্য বিক্রয়কর্মীর দায়িত্বে; হস্তান্তরে `replace: true`                                                                                                          |
| `TERRITORY_ALREADY_ASSIGNED`                                                                      | 409       | `territoryId`                                                                                        | territory অন্য বিক্রয়কর্মীর দায়িত্বে; হস্তান্তরে `replace: true`                                                                                                     |
| `SR_ASSIGNMENT_DUPLICATE`                                                                         | 409       | `userId`                                                                                             | একই বিক্রয়কর্মী আগে থেকেই এই area বা territory-র দায়িত্বে                                                                                                         |
| `SR_ASSIGNMENT_NOT_FOUND`                                                                         | 404       | -                                                                                                    | দায়িত্বের রেকর্ড নেই বা এই ব্যবসার নয়                                                                                                                             |
| `SR_ASSIGNMENT_ALREADY_ENDED`                                                                     | 409       | -                                                                                                    | দায়িত্ব আগেই শেষ হয়েছে                                                                                                                                          |
| `AREA_ID_REQUIRED`                                                                                | 400       | `areaId`                                                                                             | সব এলাকার অনুমতি (`territory.all`) ছাড়া গ্রাহক তৈরি বা বদলে area বাধ্যতামূলক                                                                                       |
| `UNIT_UNKNOWN`                                                                                    | 400       | `unitKey` / `quantities.<n>.unitKey`                                                                 | ব্যবসার Settings-এ এই একক নেই (পণ্যে, বা বিক্রয়কর্মীর লক্ষ্যে)                                                                                                       |
| `UNIT_DUPLICATE`                                                                                  | 400       | `quantities.<n>.unitKey`                                                                             | `PUT sr-targets`-এ একই একক দুবার                                                                                                                                |
| `SR_TARGET_REQUIRED`                                                                              | 400       | —                                                                                                    | `PUT sr-targets`-এ কোনো লক্ষ্য নেই (এককের পরিমাণ বা টাকা, অন্তত একটা লাগে)                                                                                        |
| `PRODUCT_NOT_FOUND`                                                                               | 404       | -                                                                                                    | পণ্য নেই (বা অন্য ব্যবসার)                                                                                                                                        |
| `CATEGORY_NOT_FOUND`                                                                              | 404       | -                                                                                                    | ক্যাটাগরি নেই (বা অন্য ব্যবসার)                                                                                                                                   |
| `CUSTOMER_NOT_FOUND`                                                                              | 404       | -                                                                                                    | গ্রাহক নেই (বা অন্য ব্যবসার)                                                                                                                                      |
| `SUPPLIER_NOT_FOUND`                                                                              | 404       | -                                                                                                    | সরবরাহকারী নেই (বা অন্য ব্যবসার)                                                                                                                                 |
| **কেনা ও স্টক** (অংশ ১০)                                                                           |           |                                                                                                      |                                                                                                                                                                |
| `PURCHASE_NOT_FOUND`                                                                              | 404       | -                                                                                                    | কেনা নেই (বা অন্য ব্যবসার)                                                                                                                                       |
| `PRODUCT_DUPLICATE`                                                                               | 400       | `items.<n>.productId`                                                                                | এক কেনায় একই পণ্য দুবার                                                                                                                                          |
| `PRODUCT_NOT_FOUND_OR_INACTIVE`                                                                   | 400       | `items.<n>.productId`                                                                                | কেনার লাইনের পণ্য নেই, নিষ্ক্রিয় বা অন্য ব্যবসার                                                                                                                    |
| `QUANTITY_INVALID`                                                                                | 400       | `items.<n>.quantity` / `quantity` / `proposedChange.items.<id>.quantity` / `quantities.<n>.quantity` | পরিমাণ শূন্য, বা এককের দশমিক নিয়ম ভাঙে (বস্তা পূর্ণসংখ্যা)                                                                                                           |
| `UNIT_PRICE_INVALID`                                                                              | 400       | `items.<id>.unitPrice` (অনুরোধে `proposedChange.` সামনে)                                              | সংশোধনের দাম টাকার রূপে নয়                                                                                                                                      |
| `SUPPLIER_NOT_FOUND_OR_INACTIVE`                                                                  | 400       | `supplierId` (প্রিন্সিপাল না থাকলে নেই)                                                                | সরবরাহকারী নেই বা নিষ্ক্রিয়                                                                                                                                      |
| `PURCHASE_DATE_INVALID`                                                                           | 400       | `purchaseDate`                                                                                       | ক্যালেন্ডারে নেই এমন তারিখ (যেমন ৩০ ফেব্রুয়ারি)                                                                                                                    |
| `PURCHASE_DATE_IN_FUTURE`                                                                         | 400       | `purchaseDate`                                                                                       | আজকের (ব্যবসার সময়-অঞ্চলে) পরের তারিখ                                                                                                                            |
| `PURCHASE_DATE_TOO_OLD`                                                                           | 400       | `purchaseDate`                                                                                       | `purchase.edit` ছাড়া শেষ ৭ দিনের (Settings) আগের তারিখ                                                                                                         |
| `SUPPLIER_DUE_TOO_LARGE`                                                                          | 409       | -                                                                                                    | বাকিতে কেনা (বা কেনার সংশোধন) সরবরাহকারীর `creditLimit` ছাড়াত; `details`: `creditLimit`, `currentBalance`, `balanceAfter` (শুধু `supplier.due.view` থাকলে)       |
| `PURCHASE_ALREADY_VOID`                                                                           | 409       | -                                                                                                    | বাতিল কেনা আবার বাতিল বা সংশোধনের চেষ্টা                                                                                                                        |
| `STOCK_INSUFFICIENT`                                                                              | 409       | সংশোধনে `items.<id>.quantity`, সমন্বয়ে `quantity`, বাতিলে নেই                                         | স্টক শূন্যের নিচে নামত; `details`: `productId`, `available`, `required`                                                                                           |
| `BATCH_NOT_FOUND`                                                                                 | 404       | নেই                                                                                                  | `GET inventory/batches/:id`: না-থাকা বা অন্য ব্যবসার ব্যাচ                                                                                                        |
| `ADJUSTMENT_APPROVAL_REQUIRED`                                                                    | 403       | `quantity`                                                                                           | আজ এই পণ্যে নিজের সমন্বয়ের মোট দৈনিক সীমা পার; `details`: `limit`, `usedToday`; অনুরোধ পাঠাতে হবে                                                                 |
| `ADJUST_BY_INVALID`                                                                               | 400       | `proposedChange.adjustBy`                                                                            | বড় সমন্বয়ের অনুরোধে পরিমাণ শূন্য বা এককের নিয়ম ভাঙে                                                                                                                |
| `NOTE_INVALID` / `SUPPLIER_REFERENCE_INVALID`                                                     | 400       | `proposedChange.note` / `.supplierReference`                                                         | অনুরোধে লেখা খুব লম্বা বা লেখা নয়                                                                                                                                 |
| **অর্ডার, ডেলিভারি ও আদায়** (অংশ ১১)                                                               |           |                                                                                                      |                                                                                                                                                                |
| `ORDER_NOT_FOUND`                                                                                 | 404       | `orderId` (body-তে থাকলে)                                                                            | অর্ডার নেই, অন্য ব্যবসার, বা (বিক্রয়কর্মীর) অন্যের অর্ডার                                                                                                             |
| `DELIVERY_NOT_FOUND`                                                                              | 404       | -                                                                                                    | ডেলিভারি নেই বা অন্য ব্যবসার                                                                                                                                     |
| `COLLECTION_NOT_FOUND`                                                                            | 404       | -                                                                                                    | আদায় নেই বা অন্য ব্যবসার                                                                                                                                         |
| `CUSTOMER_NOT_FOUND`                                                                              | 404       | `customerId`                                                                                         | আদায়ে বা খাতায় গ্রাহক নেই (বা অন্য ব্যবসার)                                                                                                                       |
| `CUSTOMER_NOT_FOUND_OR_INACTIVE`                                                                  | 400       | `customerId`                                                                                         | অর্ডারে গ্রাহক নেই বা নিষ্ক্রিয়                                                                                                                                    |
| `DELIVER_BY_INVALID`                                                                              | 400       | `deliverBy`                                                                                          | প্রতিশ্রুত তারিখ আসল নয় বা অর্ডারের আগে                                                                                                                            |
| `DELIVERY_WINDOW_INVALID`                                                                         | 400       | `deliveryWindow`                                                                                     | সময়সীমা `today`, `two_days`, `one_week`-এর বাইরে                                                                                                               |
| `ORDER_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD`                                                  | 400       | `orderDate`                                                                                          | অর্ডারের তারিখ আসল নয় (বা প্রথম ডেলিভারির পরে) / ভবিষ্যৎ / ৭ দিনের আগের                                                                                           |
| `DELIVERY_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD`                                               | 400       | `deliveryDate`                                                                                       | ডেলিভারির তারিখ আসল নয় বা অর্ডারের আগে / ভবিষ্যৎ / ৭ দিনের আগের                                                                                                  |
| `COLLECTION_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD`                                             | 400       | `collectionDate`                                                                                     | আদায়ের তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের                                                                                                                    |
| `ORDER_ITEM_NOT_FOUND`                                                                            | 400       | `items.<n>.orderItemId`                                                                              | ডেলিভারির লাইন এই অর্ডারের নয়                                                                                                                                   |
| `ORDER_ITEM_DUPLICATE`                                                                            | 400       | `items.<n>.orderItemId`                                                                              | একই অর্ডার-লাইন এক ডেলিভারিতে দুবার                                                                                                                              |
| `DELIVERY_QUANTITY_TOO_LARGE`                                                                     | 400       | `items.<n>.quantity` / `items.<id>.quantity`                                                         | অর্ডার-লাইনের বাকির বেশি; `details.remaining`                                                                                                                   |
| `ORDER_QUANTITY_TOO_SMALL`                                                                        | 400       | `items.<id>.quantity`                                                                                | অর্ডারের বস্তা ডেলিভারি-হওয়ার নিচে নামানো                                                                                                                        |
| `COLLECTION_METHOD_UNKNOWN`                                                                       | 400       | `method` / `freightMethod`                                                                           | পদ্ধতি ব্যবসার তালিকায় নেই (ডেলিভারির ভাড়ায় `freightMethod`)                                                                                                     |
| `FREIGHT_AMOUNT_FORBIDDEN`                                                                        | 403       | `freightAmount`                                                                                      | ডেলিভারিতে ভাড়া দেওয়া হয়েছে অথচ `collection.create` নেই                                                                                                        |
| `AMOUNT_TOO_SMALL` / `AMOUNT_INVALID`                                                             | 400       | `amount` / `freightAmount`                                                                           | আদায়ের টাকা শূন্য (ডেলিভারির ভাড়ায় `freightAmount`) / সংশোধনে টাকার রূপ ভুল                                                                                        |
| `TRANSPORT_REFERENCE_INVALID` / `REFERENCE_INVALID`                                               | 400       | অনুরোধের ঘর                                                                                           | লেখা খুব লম্বা                                                                                                                                                   |
| `CREDIT_LIMIT_EXCEEDED`                                                                           | 409       | `items`                                                                                              | block মোডে ক্রেডিট সীমা পার; `details`: `creditLimit`, `balanceAfter`                                                                                           |
| `ORDER_ALREADY_VOID`                                                                              | 409       | -                                                                                                    | বাতিল অর্ডারে ডেলিভারি, সংশোধন বা বাতিল                                                                                                                         |
| `DELIVERY_ALREADY_VOID`                                                                           | 409       | -                                                                                                    | বাতিল ডেলিভারিতে সংশোধন বা বাতিল                                                                                                                               |
| `COLLECTION_ALREADY_VOID`                                                                         | 409       | -                                                                                                    | বাতিল আদায়ে সংশোধন বা বাতিল                                                                                                                                    |
| `DELIVERY_EXISTS`                                                                                 | 409       | -                                                                                                    | সক্রিয় ডেলিভারি থাকা অর্ডার বাতিল; আগে ডেলিভারি বাতিল করুন                                                                                                        |
| **সংশোধনের অনুরোধ** (অংশ ১২)                                                                       |           |                                                                                                      |                                                                                                                                                                |
| `ENTITY_TYPE_UNKNOWN`                                                                             | 400       | `entityType`                                                                                         | এই ধরনের রেকর্ডের অনুরোধ হয় না                                                                                                                                   |
| `VOID_NOT_SUPPORTED`                                                                              | 400       | `kind`                                                                                               | এই রেকর্ড বাতিল হয় না; নিষ্ক্রিয় করুন                                                                                                                              |
| `PROPOSED_CHANGE_EMPTY`                                                                           | 400       | `proposedChange`                                                                                     | বদলের অনুরোধে কোনো ঘর নেই                                                                                                                                       |
| `PROPOSED_CHANGE_NOT_ALLOWED`                                                                     | 400       | `proposedChange`                                                                                     | বাতিলের অনুরোধে প্রস্তাবিত মান পাঠানো হয়েছে                                                                                                                       |
| `FIELD_NOT_CHANGEABLE`                                                                            | 400       | `proposedChange.<ঘর>`                                                                                | এই ঘর অনুরোধে বদলানো যায় না (সরাসরি সম্পাদনা করুন)                                                                                                                |
| `<ঘর>_INVALID`                                                                                    | 400       | `proposedChange.<ঘর>`                                                                                | প্রস্তাবিত মানের রূপ ভুল: `OPENING_BALANCE_INVALID`, `CREDIT_LIMIT_INVALID`, `IS_ACTIVE_INVALID`                                                                   |
| `IDEMPOTENCY_KEY_INVALID`                                                                         | 400       | `Idempotency-Key`                                                                                    | header ৮–৬৪ অক্ষরের অক্ষর, সংখ্যা, `-` বা `_` নয়                                                                                                                  |
| `RECORD_NOT_FOUND`                                                                                | 404       | `entityId`                                                                                           | যে রেকর্ডের অনুরোধ, তা নেই (বা অন্য ব্যবসার)                                                                                                                       |
| `CHANGE_REQUEST_NOT_FOUND`                                                                        | 404       | -                                                                                                    | অনুরোধ নেই, অন্য ব্যবসার, বা দেখার অনুমতি নেই                                                                                                                      |
| `CHANGE_REQUEST_PENDING_EXISTS`                                                                   | 409       | -                                                                                                    | এই রেকর্ডে আগেই একটা অপেক্ষমাণ অনুরোধ আছে; অনুরোধকারী সেটা খুলতে পারলে (নিজের, বা `change.view.all`) উত্তরে `changeRequestId`                                        |
| `CHANGE_REQUEST_ALREADY_DECIDED`                                                                  | 409       | -                                                                                                    | অনুরোধ আর অপেক্ষমাণ নয় (অনুমোদিত, প্রত্যাখ্যাত, তুলে নেওয়া বা stale)                                                                                                  |
| `SELF_DECISION_FORBIDDEN`                                                                         | 403       | -                                                                                                    | নিজের অনুরোধ নিজে অনুমোদন বা প্রত্যাখ্যান                                                                                                                           |
| `STALE_REQUEST`                                                                                   | 409       | -                                                                                                    | অনুরোধের পরে রেকর্ড বদলেছে; অনুরোধ এখন stale, নতুন করে করতে হবে                                                                                                    |
| `ENTITY_TYPE_UNSUPPORTED`                                                                         | 409       | -                                                                                                    | এই ধরনের রেকর্ড আর বদলানো যায় না (module সরানো হয়েছে)                                                                                                           |
| `CHANGE_FIELD_UNSUPPORTED`                                                                        | 409       | -                                                                                                    | অনুরোধের কোনো ঘর আর নেই (যেমন সরানো বিক্রয়মূল্য)                                                                                                                   |
| **খরচ, ক্যাশ বই ও রিপোর্ট** (অংশ ১৩)                                                                |           |                                                                                                      |                                                                                                                                                                |
| `EXPENSE_METHOD_UNKNOWN`                                                                          | 400       | `method`                                                                                             | পদ্ধতি ব্যবসার তালিকায় নেই                                                                                                                                       |
| `EXPENSE_CATEGORY_NOT_FOUND_OR_INACTIVE`                                                          | 400       | `categoryId`                                                                                         | ধরন নেই, অন্য ব্যবসার, বা নিষ্ক্রিয়                                                                                                                                |
| `EXPENSE_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD`                                                | 400       | `expenseDate`                                                                                        | তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের                                                                                                                           |
| `FROM_INVALID` / `TO_INVALID`                                                                     | 400       | `from` / `to`                                                                                        | তারিখ আসল নয়, বা `to` < `from`                                                                                                                                 |
| `REPORT_TOO_LARGE`                                                                                | 400       | -                                                                                                    | প্রিন্টের (`all=true`) রিপোর্টে, বা সম্মিলিত রিপোর্টের কোনো লাইনের তালিকায়, ২০০০-এর বেশি সারি; `details: { limit: 2000, total }` — ছোট সময় বেছে নিতে হবে            |
| `PREV_FROM_REQUIRED` / `PREV_TO_REQUIRED`                                                         | 400       | `prevFrom` / `prevTo`                                                                                | **আর আসে না** (তুলনার সময় তুলে দেওয়া হয়েছে); আগে: একটা দিক পাঠানো, অন্যটা নয়                                                                                      |
| `PREV_FROM_INVALID` / `PREV_TO_INVALID`                                                           | 400       | `prevFrom` / `prevTo`                                                                                | **আর আসে না**; আগে: তারিখ আসল নয়, বা `prevTo` < `prevFrom`                                                                                                     |
| `EXPENSE_NOT_FOUND`                                                                               | 404       | -                                                                                                    | খরচ নেই বা অন্য ব্যবসার                                                                                                                                          |
| `EXPENSE_CATEGORY_NOT_FOUND`                                                                      | 404       | -                                                                                                    | ধরন নেই বা অন্য ব্যবসার                                                                                                                                          |
| `EXPENSE_ALREADY_VOID`                                                                            | 409       | -                                                                                                    | বাতিল খরচে আবার বদল বা বাতিলের চেষ্টা                                                                                                                           |
| **হিসাব** (অংশ ১৪)                                                                                |           |                                                                                                      |                                                                                                                                                                |
| `IDEMPOTENCY_KEY_REQUIRED`                                                                        | 400       | `Idempotency-Key`                                                                                    | `accounts/entries`-এ header নেই (আগে `accounts/payments`-এও)                                                                                                   |
| `LEDGER_ENTRY_METHOD_UNKNOWN`                                                                     | 400       | `method`                                                                                             | পদ্ধতি ব্যবসার তালিকায় নেই                                                                                                                                       |
| `LEDGER_ENTRY_NOT_FOUND`                                                                          | 404       | —                                                                                                    | `GET accounts/ledger/:id`: সারি নেই বা অন্য ব্যবসার                                                                                                              |
| `ENTRY_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD`                                                  | 400       | `entryDate`                                                                                          | তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের                                                                                                                           |
| `PAYMENT_DATE_INVALID` / `_IN_FUTURE` / `_TOO_OLD`                                                | 400       | `paymentDate`                                                                                        | **আর আসে না** (পেমেন্ট বন্ধ); আগে: তারিখ আসল নয় / ভবিষ্যৎ / ৭ দিনের আগের                                                                                          |
| `SUPPLIER_PAYMENT_NOT_ALLOWED`                                                                    | 403       | -                                                                                                    | `POST accounts/payments`: সরবরাহকারীর পেমেন্ট বন্ধ, কারণ কেনাতেই টাকা খাতায় বের হয়                                                                               |
| **শুরুর হিসাব** (অংশ ১৪-খ)                                                                          |           |                                                                                                      |                                                                                                                                                                |
| `OPENING_BALANCE_NOT_FOUND`                                                                       | 404       | -                                                                                                    | শুরুর হিসাবের সারি নেই বা অন্য ব্যবসার                                                                                                                             |
| `OPENING_BALANCE_DUPLICATE`                                                                       | 409       | -                                                                                                    | ওই অর্থবছর+মাসে এই ব্যবসার সারি আগেই আছে                                                                                                                         |
| **বছরের হিসাব** (`dashboard/monthly-series`, `dashboard/commission-series`, `commission-summary`) |           |                                                                                                      |                                                                                                                                                                |
| `FISCAL_YEAR_NOT_ALLOWED`                                                                         | 400       | `fiscalYear`                                                                                         | `year` আর `fiscalYear` একসাথে পাঠানো; একটাই চলে                                                                                                                |

429-এর আসল উত্তর (`Retry-After` header আগের মতোই):

```
HTTP/1.1 429 Too Many Requests
Retry-After: 60

{"statusCode":429,"message":"ThrottlerException: Too Many Requests","code":"RATE_LIMITED"}
```

---

## ১৬. রোল ও অনুমতি

### রোল

| `key`        | `nameEn`   | `nameBn`  | কী পায়                                  |
| ------------ | ---------- | --------- | --------------------------------------- |
| `owner`      | Owner      | মালিক     | owner-only ছাড়া সব অনুমতি; বদলানো যায় না |
| `manager`    | Manager    | ম্যানেজার  | ডিফল্ট নিচের টেবিলে; মালিক বদলাতে পারেন  |
| `accountant` | Accountant | হিসাবরক্ষক | ডিফল্ট নিচের টেবিলে; মালিক বদলাতে পারেন  |
| `salesman`   | Salesman   | বিক্রয়কর্মী | ডিফল্ট নিচের টেবিলে; মালিক বদলাতে পারেন  |

**platform owner** (`user.isPlatformOwner: true`) কোনো রোল নয়, ইউজারের বৈশিষ্ট্য: সব ব্যবসা, সব অনুমতি, owner-only সহ। ব্যবসা-স্তরের `owner` রোল (যেমন কোনো অংশীদার) owner-only অনুমতি **পায় না**।

রোল ব্যবসাভেদে আলাদা হতে পারে: একজন Akij-এ ম্যানেজার আর BSRM-এ হিসাবরক্ষক হতে পারেন। অনুমতিও ব্যবসাভেদে আলাদা হতে পারে (মালিক প্রতিটা ব্যবসার ছক আলাদা বদলান)।

### অনুমতির তালিকা

✓ = ডিফল্টে পায়। owner-only অনুমতি শুধু platform owner পান; কাউকে দেওয়া যায় না।

| অনুমতি                         | module     | owner-only | manager | accountant | salesman | মানে                                                                                                                          |
| ----------------------------- | ---------- | ---------- | ------- | ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `settings.view`               | core       |            | ✓       | ✓          |          | ব্যবসার Settings দেখা                                                                                                          |
| `settings.manage`             | core       | **হ্যাঁ**    |         |            |          | Settings বদলানো                                                                                                               |
| `users.view`                  | core       |            | ✓       |            |          | ইউজারের তালিকা দেখা                                                                                                           |
| `users.manage`                | core       | **হ্যাঁ**    |         |            |          | ইউজার তৈরি, রোল বদল, নিষ্ক্রিয়, রিসেট                                                                                           |
| `roles.manage`                | core       | **হ্যাঁ**    |         |            |          | রোলের অনুমতি দেখা ও বদলানো                                                                                                     |
| `audit.view`                  | core       | **হ্যাঁ**    |         |            |          | audit log দেখা (API পরে)                                                                                                      |
| `capital.view`                | dealership | **হ্যাঁ**    |         |            |          | পুঁজি, ব্যবসাগুলোর মধ্যে টাকা সরানো ও ফান্ডের অবস্থান দেখা                                                                           |
| `capital.manage`              | dealership | **হ্যাঁ**    |         |            |          | পুঁজি যোগ/তোলা, টাকা সরানো, বাতিল, ফান্ড-নিয়ন্ত্রণ চালু/বন্ধ                                                                         |
| `change.request`              | core       |            | ✓       | ✓          | ✓        | সংশোধন/বাতিলের অনুরোধ পাঠানো                                                                                                   |
| `change.view.own`             | core       |            | ✓       | ✓          | ✓        | নিজের অনুরোধ দেখা ও তুলে নেওয়া                                                                                                  |
| `change.view.all`             | core       |            |         |            |          | সবার অনুরোধ দেখা, ব্যাজ                                                                                                         |
| `change.approve`              | core       |            |         |            |          | অনুরোধ অনুমোদন ও প্রত্যাখ্যান (+ সংশ্লিষ্ট সরাসরি-অনুমতি)                                                                             |
| `product.view`                | dealership |            | ✓       |            | ✓        | পণ্য ও category দেখা                                                                                                           |
| `product.manage`              | dealership |            | ✓       |            |          | পণ্য ও category বানানো, বদলানো                                                                                                 |
| `product.cost.view`           | dealership |            | ✓       |            |          | কেনা-দাম দেখা, যেখানেই থাকুক (পণ্যের শেষ কেনা-দাম, পরে কেনার লাইন ও স্টকের মূল্য)                                                  |
| `product.deactivate`          | dealership |            |         |            |          | পণ্য ও ক্যাটাগরি নিষ্ক্রিয়/সক্রিয় (কারণসহ)                                                                                         |
| `customer.view`               | dealership |            | ✓       | ✓          | ✓        | গ্রাহক ও গ্রাহক-area-র তালিকা                                                                                                   |
| `customer.manage`             | dealership |            | ✓       |            | ✓        | গ্রাহক ও গ্রাহক-area যোগ ও বদল                                                                                                  |
| `customer.due.view`           | dealership |            | ✓       | ✓          |          | গ্রাহকের বাকি ও ক্রেডিট সীমা দেখা                                                                                               |
| `customer.balance.edit`       | dealership |            |         |            |          | তৈরির পরে শুরুর বাকি ও ক্রেডিট সীমা বদল (কারণসহ)                                                                                 |
| `customer.deactivate`         | dealership |            |         |            |          | গ্রাহক ও গ্রাহক-area নিষ্ক্রিয়/সক্রিয় (কারণসহ)                                                                                     |
| `collection.create`           | dealership |            | ✓       | ✓          |          | টাকা আদায়ের এন্ট্রি                                                                                                             |
| `collection.view`             | dealership |            | ✓       | ✓          |          | আদায় দেখা                                                                                                                     |
| `collection.edit`             | dealership |            |         |            |          | আদায় সংশোধন সরাসরি বা অনুমোদন                                                                                                  |
| `collection.void`             | dealership |            |         |            |          | আদায় বাতিল সরাসরি বা অনুমোদন                                                                                                   |
| `supplier.view`               | dealership |            | ✓       |            |          | সরবরাহকারী দেখা                                                                                                               |
| `purchase.view`               | dealership |            | ✓       |            |          | কেনা দেখা (দাম শুধু `product.cost.view`-এ)                                                                                      |
| `purchase.create`             | dealership |            | ✓       |            |          | কেনার এন্ট্রি, নোট ও রেফারেন্স সংশোধন                                                                                            |
| `purchase.edit`               | dealership |            |         |            |          | কেনার তারিখ, বস্তা, দাম সংশোধন সরাসরি বা অনুমোদন; ৭ দিনের বেশি পুরনো তারিখে কেনা                                                 |
| `purchase.void`               | dealership |            |         |            |          | কেনা বাতিল সরাসরি বা অনুমোদন                                                                                                   |
| `stock.view`                  | dealership |            | ✓       |            | ✓        | স্টকের পরিমাণ ও ইতিহাস (দাম নয়)                                                                                                |
| `stock.adjust`                | dealership |            | ✓       |            |          | দৈনিক সীমার মধ্যে স্টক সমন্বয়                                                                                                    |
| `stock.adjust.large`          | dealership |            |         |            |          | সীমা ছাড়া সমন্বয়, বড় সমন্বয়ের অনুমোদন                                                                                            |
| `sale.create`                 | dealership |            | ✓       |            | ✓        | গ্রাহকের অর্ডার তৈরি                                                                                                            |
| `sale.view.all`               | dealership |            | ✓       |            |          | সব অর্ডার দেখা                                                                                                                 |
| `sale.view.own`               | dealership |            |         |            | ✓        | শুধু নিজের অর্ডার দেখা                                                                                                           |
| `sale.edit`                   | dealership |            |         |            |          | অর্ডার সংশোধন (দাম, বস্তা, তারিখ, সময়সীমা) সরাসরি বা অনুমোদন                                                                     |
| `sale.void`                   | dealership |            |         |            |          | অর্ডার বাতিল সরাসরি বা অনুমোদন                                                                                                  |
| `delivery.view`               | dealership |            | ✓       |            |          | ডেলিভারি দেখা                                                                                                                 |
| `delivery.create`             | dealership |            | ✓       |            |          | ডেলিভারি দেওয়া                                                                                                                |
| `delivery.edit`               | dealership |            |         |            |          | ডেলিভারি সংশোধন সরাসরি বা অনুমোদন                                                                                              |
| `delivery.void`               | dealership |            |         |            |          | ডেলিভারি বাতিল সরাসরি বা অনুমোদন                                                                                               |
| `delivery.credit.override`    | dealership |            |         |            |          | block মোডে ক্রেডিট সীমা পার হয়েও ডেলিভারি                                                                                      |
| `ledger.view`                 | dealership |            |         | ✓          |          | খাতা দেখা                                                                                                                     |
| `ledger.entry.create`         | dealership |            |         | ✓          |          | খাতায় এন্ট্রি                                                                                                                   |
| `payment.create`              | dealership |            |         | ✓          |          | পেমেন্ট এন্ট্রি                                                                                                                  |
| `expense.view`                | dealership |            | ✓       | ✓          |          | খরচ দেখা                                                                                                                      |
| `expense.create`              | dealership |            | ✓       | ✓          |          | খরচ এন্ট্রি                                                                                                                     |
| `expense.edit`                | dealership |            |         |            |          | খরচ সংশোধন সরাসরি বা অনুমোদন                                                                                                   |
| `expense.void`                | dealership |            |         |            |          | খরচ বাতিল সরাসরি বা অনুমোদন                                                                                                    |
| `expense.category.manage`     | dealership |            | ✓       |            |          | খরচের ধরন তৈরি, বদল, নিষ্ক্রিয়/সক্রিয়                                                                                            |
| `cashbook.view`               | dealership |            | ✓       | ✓          |          | দৈনিক ক্যাশ বই দেখা                                                                                                            |
| `report.view`                 | dealership |            | ✓       | ✓          |          | বিক্রয়/আদায়/বাকি/স্টক/খরচ/দৈনিক সারাংশ/সম্মিলিত রিপোর্ট দেখা; কেনার রিপোর্টে সঙ্গে `purchase.view`, কমিশন রিপোর্টে `commission.view` |
| `summary.finance.view`        | dealership |            |         |            |          | মোট আয়ের সারাংশ (ভবিষ্যতের ধাপ)                                                                                                |
| `reports.finance.view`        | dealership |            |         |            |          | লাভ ও কমিশনের আর্থিক রিপোর্ট (ভবিষ্যতের ধাপ)                                                                                     |
| `commission.view`             | dealership | **হ্যাঁ**    |         |            |          | কমিশনে পাওয়া টাকার তালিকা ও সারাংশ দেখা                                                                                       |
| `commission.manage`           | dealership | **হ্যাঁ**    |         |            |          | কমিশনে পাওয়া টাকা (পরিমাণ, তারিখ, কারণ) যোগ ও সংশোধন                                                                          |
| `profit.view`                 | dealership | **হ্যাঁ**    |         |            |          | লাভ দেখা                                                                                                                      |
| `dashboard.settings.manage`   | dealership | **হ্যাঁ**    |         |            |          | ড্যাশবোর্ডের মালিক-স্তরের পছন্দ বদল (এখন: মাসিক কেনার লক্ষ্যমাত্রা)                                                                  |
| `opening.balance.view`        | dealership |            |         |            |          | প্ল্যাটফর্মে আসার আগের মাসগুলোর হিসাব দেখা                                                                                        |
| `opening.balance.manage`      | dealership |            |         |            |          | সেই মাসের হিসাব লেখা ও সংশোধন (কারণসহ)                                                                                        |
| `employee.view`               | dealership |            | ✓       | ✓          |          | কর্মচারী ও পদবির তালিকা দেখা (বেতন ছাড়া)                                                                                       |
| `employee.manage`             | dealership |            | ✓       |            |          | কর্মচারী যোগ ও তথ্য বদল (বেতন ছাড়া)                                                                                             |
| `employee.salary.view`        | dealership |            | ✓       | ✓          |          | ধার্য বেতন, বেতনের ইতিহাস ও মাসিক বেতনের মোট দেখা                                                                              |
| `employee.salary.edit`        | dealership |            |         |            |          | ধার্য বেতন বসানো সরাসরি বা অনুমোদন (কারণসহ)                                                                                     |
| `employee.deactivate`         | dealership |            |         |            |          | কর্মচারী ও পদবি নিষ্ক্রিয়/সক্রিয় (কারণসহ)                                                                                         |
| `employee.designation.manage` | dealership |            | ✓       |            |          | পদবি তৈরি ও বদল                                                                                                               |
| `salary.payment.view`         | dealership |            | ✓       | ✓          |          | দেওয়া বেতনের তালিকা, সারাংশ, মাস ও চার্ট দেখা                                                                                    |
| `salary.payment.create`       | dealership |            |         | ✓          |          | বেতন পরিশোধ করা (একক বা মাসের পুরো run)                                                                                         |
| `salary.payment.edit`         | dealership |            |         |            |          | পরিশোধ সংশোধন সরাসরি বা অনুমোদন (কারণসহ)                                                                                        |
| `salary.payment.void`         | dealership |            |         |            |          | পরিশোধ বাতিল সরাসরি বা অনুমোদন (কারণসহ)                                                                                         |
| `sales.return.view`           | dealership |            | ✓       | ✓          |          | বিক্রয় রিটার্নের তালিকা ও বিস্তারিত দেখা                                                                                        |
| `sales.return.create`         | dealership |            |         |            |          | বিক্রয় রিটার্ন তৈরি                                                                                                            |
| `sales.return.void`           | dealership |            |         |            |          | বিক্রয় রিটার্ন বাতিল সরাসরি বা অনুমোদন (কারণসহ)                                                                                 |
| `purchase.return.view`        | dealership |            | ✓       | ✓          |          | ক্রয় রিটার্নের তালিকা ও বিস্তারিত দেখা                                                                                          |
| `purchase.return.create`      | dealership |            |         |            |          | ক্রয় রিটার্ন তৈরি                                                                                                              |
| `purchase.return.void`        | dealership |            |         |            |          | ক্রয় রিটার্ন বাতিল সরাসরি বা অনুমোদন (কারণসহ)                                                                                   |

`dealership` module-এর অনুমতি শুধু `type: "dealership"` ব্যবসায় প্রযোজ্য; ভবিষ্যতের অন্য ধরনের ব্যবসা (যেমন manufacturing) নিজের অনুমতি আনবে। এখন পর্যন্ত মাস্টার ডেটা, কেনা ও স্টক (অংশ ১০), অর্ডার, ডেলিভারি ও আদায় (অংশ ১১), খরচ, ক্যাশ বই ও রিপোর্ট (অংশ ১৩), আর Akij কমিশনে পাওয়া টাকা ও কারণ (অংশ ১০-এর শেষে) তৈরি হয়েছে; `summary.finance.view` ও `reports.finance.view` ভবিষ্যতের লাভের ধাপের জন্য আগে থেকে ঘোষণা করা আছে, এখনো কোনো endpoint নেই।

তৈরির পরে বাকি বা সীমা বদল আর নিষ্ক্রিয় করার তিনটা অনুমতি (`customer.balance.edit`, `product.deactivate`, `customer.deactivate`), কেনার সংশোধন ও বাতিল (`purchase.edit`, `purchase.void`), বড় স্টক সমন্বয় (`stock.adjust.large`), অর্ডার, ডেলিভারি ও আদায়ের সংশোধন ও বাতিল (`sale.edit`, `sale.void`, `delivery.edit`, `delivery.void`, `collection.edit`, `collection.void`), খরচের সংশোধন ও বাতিল (`expense.edit`, `expense.void`), ধার্য বেতন বসানো ও কর্মচারী নিষ্ক্রিয় করা (`employee.salary.edit`, `employee.deactivate`), বেতন পরিশোধের সংশোধন ও বাতিল (`salary.payment.edit`, `salary.payment.void`), ক্রেডিট সীমা পারের অনুমতি (`delivery.credit.override`), আর `change.view.all` ও `change.approve`, কোনো স্টাফ রোলের ডিফল্টে নেই; ব্যবসা-স্তরের `owner` রোল ও platform owner এগুলো পান (owner-only নয়, তাই মালিক চাইলে কাউকে দিতে পারেন)। স্টাফ এসব বদল অনুরোধের মাধ্যমে করেন (অংশ ১২)।

### frontend-এ কীভাবে ব্যবহার করবেন

- ব্যবসার কার্ড ও switcher: `me.businesses`।
- বর্তমান ব্যবসার অনুমতি: `me.businesses.find(b => b.slug === slug).permissions`। sidebar-এর মেনু, বাটন ও কলাম দেখানো বা লুকানো এখান থেকে, যেমন `permissions.includes('sale.create')`।
- এটা শুধু দেখানোর সুবিধার জন্য। **আসল যাচাই সার্ভারে**: অনুমতি না থাকলে API 403 দেয়, আর টাকার সংবেদনশীল ফিল্ড (কমিশন, লাভ, কেনা-দাম) response-এ পাঠায়ই না।
- অনুমতি বা রোল বদলালে সার্ভারে সঙ্গে সঙ্গে কার্যকর হয়; frontend-এ হালনাগাদ দেখতে `me` আবার আনুন (যেমন ব্যবসা বদলানোর সময় বা Settings-এ সেভের পর)।

## প্রিন্টের জন্য সব সারি (`?all=true`, নতুন ২০২৬-১২-২৪)

তালিকা ও স্টেটমেন্টের এই endpoint-গুলো `all=true` পেলে ফিল্টারের **সব সারি** এক পাতায় দেয় (`page` = 1, `pageSize` = ২০০০)। ২০০০-এর বেশি হলে 400 `REPORT_TOO_LARGE` (`details.limit`, `details.total`)। অনুমতি ও বাকি ফিল্টার আগের মতোই; `all` না দিলে কিছুই বদলায় না। `all`-এর মান শুধু `true`/`false`।

| Endpoint                                                    | `all=true`-তে বাড়তি ঘর                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `collections`, `deliveries`, `expenses`, `method-transfers` | `totalAmount`                                                                                                    |
| `purchases`                                                 | `totalAmount`, `paidAmount` (দুটোই শুধু `product.cost.view`)                                                        |
| `capital`                                                   | `totalInvested`, `totalWithdrawn`                                                                                |
| `fund-transfers`                                            | `totalIn`, `totalOut`                                                                                            |
| `customers/:id/ledger`, `suppliers/:id/ledger`              | `periodOpeningBalance`, `periodClosingBalance`; প্রতি সারিতে `balanceAfter` ও `lines` (পণ্য, পরিমাণ, দর, লাইন-মোট) |
| `payment-accounts/:id/statement`                            | প্রতি সারিতে `balanceAfter`                                                                                       |
| `cash-book`                                                 | সব দিনের সারি                                                                                                    |
| `balance-sheet/transactions`                                | নেই (`totalAmount` সবসময় আসে); প্রতিটা `list` আলাদা করে                                                           |

- মোট শুধু **সক্রিয়** সারির (বাতিল সারি তালিকায় থাকলেও মোটে নয়)।
- স্টেটমেন্টের সারি পুরনো থেকে নতুন (পর্দার পাতা আগের মতো নতুন থেকে পুরনো)।
- `periodOpeningBalance` = এখনকার ব্যালেন্স − `from` ও তার পরের সব সারি; `periodClosingBalance` = এখনকার ব্যালেন্স − `to`-র পরের সব সারি।
- `lines` শুধু ডেলিভারি (গ্রাহক) বা কেনা (সরবরাহকারী) সারিতে; সরবরাহকারীর দর ও লাইন-মোট `product.cost.view` ছাড়া আসে না।

## বিনিয়োগ রিপোর্ট ও কম্বাইন্ড রিপোর্টের টাকার লাইন (নতুন ২০২৬-১২-২৪)

`GET reports/investment?from=&to=` (অনুমতি `capital.view`; তারিখ না দিলে সব সময়):

```json
{
  "from": null,
  "to": null,
  "totals": { "invested": "150000.00", "withdrawn": "20000.00", "net": "130000.00" },
  "investors": [
    {
      "id": "…",
      "code": "INV-001",
      "name": "…",
      "timesInvested": 2,
      "invested": "150000.00",
      "timesWithdrawn": 1,
      "withdrawn": "20000.00",
      "net": "130000.00"
    }
  ],
  "businesses": [
    {
      "business": { "slug": "…", "nameEn": "…", "nameBn": "…" },
      "kind": "capital",
      "side": "in",
      "count": 1,
      "amount": "1000.00"
    }
  ],
  "loans": { "count": 1, "taken": "30000.00", "repaid": "0.00", "outstanding": "30000.00" }
}
```

শুধু সক্রিয় সারি। `loans`: সময়কালে নেওয়া ঋণ, সেই ঋণগুলোর আজ পর্যন্ত শোধ ও বাকি।

`reports/combined`-এ নতুন `totals.money` (খাতা থেকে, সময়কালের যোগফল): `capitalIn`, `capitalOut`, `transferIn`, `transferOut`, `loanTaken`, `loanRepaid`, `methodMoved` (সব `capital.view`), `supplierPaid` (`supplier.payment.view`), `accounts[{ account, balance }]` (`cashbook.view`; `to` পর্যন্ত প্রতি ব্যাংক/মোবাইল অ্যাকাউন্টের ব্যালেন্স)। অনুমতি না থাকলে ঘরটি থাকে না। ছোট সময়কালে (`detail=transaction`) `transactions.money[{ id, date, type, direction, method, account, amount, note }]`, একই অনুমতিতে।

## একজন গ্রাহক বা সরবরাহকারীর পুরো হিসাব (নতুন ২০২৬-১২-২৩)

`GET reports/customers/:id` (অনুমতি `customer.due.view`) ও `GET reports/suppliers/:id` (অনুমতি `supplier.due.view`)। শুধু পড়া। বাতিল রেকর্ড ধরা হয় না। অন্য ব্যবসার বা না-থাকা id: 404 `CUSTOMER_NOT_FOUND` / `SUPPLIER_NOT_FOUND`।

Query: `from`, `to` (`YYYY-MM-DD`; না দিলে সব সময়), প্রতি অংশের পাতা (`orderPage`, `deliveryPage`, `purchasePage`, `moneyPage`; ১০ সারি), `all=true` (প্রিন্ট: সব সারি, সর্বোচ্চ ২০০০, বেশি হলে 400 `REPORT_TOO_LARGE`)।

গ্রাহকের উত্তর:

- `totals`: `orders`, `orderedQuantity`, `orderedAmount` · `deliveries`, `deliveredQuantity`, `deliveredAmount` · `collections`, `collectedAmount`, `methods[{method,count,amount}]`।
- `products[{product{id,code,nameEn,nameBn,unitKey}, orderedQuantity, orderedAmount, deliveredQuantity, deliveredAmount}]`।
- `pendingOrders[]`: ডেলিভারি বাকি সব অর্ডার (সময়কাল ধরা হয় না)।
- `orders{items,page,pageSize,total}`: `code`, `date`, `deliveryStatus`, মোট, `items[{product, quantity, deliveredQuantity, remainingQuantity, unitPrice, lineTotal}]`।
- `deliveries{...}`: `code`, `date`, `orderCode`, মোট, `items[{product, quantity, unitPrice, lineTotal}]`।
- `collections{...}`: `code`, `date`, `method`, `account`, `amount`, `freightAmount`, `reference`, `note`।

অনুমতি না থাকলে অংশটা ও তার মোট আসেই না: অর্ডার `sale.view.all`, ডেলিভারি `delivery.view`, আদায় `collection.view`।

সরবরাহকারীর উত্তর: `totals` (`purchases`, `purchasedQuantity`, `purchasedAmount`, `paidAtPurchase`, `payments`, `paymentAmount`, `methods`), `products[{product, purchasedQuantity, purchasedAmount}]`, `purchases{...}` (`code`, `date`, `supplierReference`, `totalQuantity`, `totalAmount`, `paidAmount`, `paymentMethod`, `items[{product,quantity,unitPrice,lineTotal}]`), `payments{...}`। কেনা `purchase.view`, পরিশোধ `supplier.payment.view`; `product.cost.view` না থাকলে দর ও কেনার টাকার ঘর আসে না।
