# DECISIONS.md

সিদ্ধান্ত ও ভার্সনের খাতা। নতুন সিদ্ধান্ত নিচে যোগ হবে, তারিখসহ।

## ২০২৬-১১-১৬: শুরুর কাঠামো

### Node.js: 22 LTS (প্রপোজালের 26 LTS নয়)

- প্রপোজাল (সেকশন ৪) Node 26 LTS চেয়েছিল। কিন্তু ডেভেলপারের Mac macOS 12.7.6-এ আটকে আছে (ওই Mac-এর শেষ সংস্করণ, আপডেট করা যায় না), তাই **Node 22 LTS** নেওয়া হয়েছে। লোকাল: v22.23.5, ক্লাউড: v22.23.4, npm 10.9.9।
- `.nvmrc` = `22`, `package.json` engines = `node >=22.12` (Vitest 5 চায় `^22.12.0`, ESLint 10 চায় `^22.13.0`)।
- Mac বদলালে বা সার্ভারে deploy-এর সময় Node 24/26-এ যাওয়া হবে। `@types/node` সেজন্য 22.x-এ রাখা, তখন একসাথে বাড়বে।

### TypeScript: 6.0.3 (সর্বশেষ 7.0.2 নয়)

- `typescript-eslint@8.72.2`-এর peer `typescript >=4.8.4 <6.1.0`, আর `@nestjs/cli@12.0.13` নিজে `typescript ~6.0.2` ব্যবহার করে। TS 7 নিলে `--force` লাগত, যা নীতিতে নিষেধ।
- typescript-eslint ও Nest CLI TS 7 সাপোর্ট দিলে আপগ্রেড।

### Prisma (এখন install হয়নি, শুধু নোট)

- npm-এ `prisma`-র `latest` ট্যাগ = `8.0.0-rc.33` (**RC, নেওয়া যাবে না**)। Stable = **7.10.1** (`prisma`-র `prev` ট্যাগ; `@prisma/client`-এর `latest` = 7.10.1)।
- install-এর সময়: `npm install prisma@7 @prisma/client@7`। Prisma 8 GA হলে তবেই আপগ্রেড।

### টেস্ট: Vitest 5 + SWC (Jest/ts-jest নয়)

- প্রপোজাল অনুযায়ী। NestJS-এর DI-র জন্য decorator metadata লাগে, Vitest-এর ডিফল্ট transformer তা দেয় না, তাই `unplugin-swc` + `@swc/core`।

### অন্যান্য

- Env ভ্যালিডেশন `@nestjs/config`-এর `validate` + class-validator দিয়ে (DTO-র একই লাইব্রেরি, বাড়তি dependency নয়)। ভুল মানে অ্যাপ চালু হয় না।
- API path: global prefix `api` + URI versioning, ডিফল্ট `v1` → `/api/v1/...`।
- `CORS_ORIGIN` কমা দিয়ে একাধিক origin নিতে পারে।
- Health endpoint `src/core/health`-এ (ব্যবসা-নিরপেক্ষ), কোনো I/O করে না।
- `package.json`-এ ভার্সন exact pin (caret ছাড়া), যাতে লোকাল ও ক্লাউড হুবহু এক থাকে। আপগ্রেড হবে সচেতনভাবে, `npm outdated` দেখে।
- Build: `nest build` (tsc)। `module`/`moduleResolution` = `nodenext` (TS 6-এ পুরনো `node` resolution deprecated)।

### ভার্সন তালিকা (npm registry-র `latest` ট্যাগ থেকে যাচাই, কোনো RC/beta নেই)

| প্যাকেজ                                          | ভার্সন                     | নোট                                               |
| ----------------------------------------------- | ------------------------- | ------------------------------------------------- |
| @nestjs/core, common, platform-express, testing | 12.5.0                    |                                                   |
| @nestjs/config                                  | 12.1.1                    |                                                   |
| @nestjs/cli, @nestjs/schematics                 | 12.0.13                   |                                                   |
| typescript                                      | 6.0.3                     | latest 7.0.2, উপরের কারণ                          |
| class-validator / class-transformer             | 0.15.1 / 0.5.1            |                                                   |
| reflect-metadata / rxjs                         | 0.2.2 / 7.8.2             |                                                   |
| vitest                                          | 5.1.0                     |                                                   |
| unplugin-swc / @swc/core                        | 2.0.0 / 1.16.22           |                                                   |
| supertest / @types/supertest                    | 7.3.2 / 7.2.1             |                                                   |
| eslint / @eslint/js / typescript-eslint         | 10.15.0 / 10.0.1 / 8.72.2 |                                                   |
| eslint-config-prettier / prettier / globals     | 10.1.8 / 3.10.1 / 17.14.0 |                                                   |
| @types/node / @types/express                    | 22.20.5 / 5.0.6           | @types/node latest 26.6.6, Node 22-এর সাথে মেলানো |

### macOS 12.7.6-এ নেটিভ বাইনারি: যাচাই সম্পন্ন (২০২৬-১১-১৬)

নিচের প্যাকেজগুলো আগে থেকে compile করা নেটিভ বাইনারি আনে (শুধু dev/test tool, production runtime-এ নয়)। ডেভেলপারের Mac-এ (macOS 12.7.6, Node v22.23.5, npm 10.9.9) যাচাই হয়েছে: `npm install` সফল, `npm test`-এ ১১টা টেস্ট পাস, `npm run start:dev` চালু এবং watch mode কাজ করছে।

| প্যাকেজ                                | কোন কমান্ডে লাগে                     | অবস্থা                      |
| ------------------------------------- | ----------------------------------- | -------------------------- |
| `@swc/core` 1.16.22                   | `npm test`                          | macOS 12.7.6-এ যাচাই সম্পন্ন |
| `rolldown` (Vite 8 → Vitest-এর ভেতরে) | `npm test`                          | macOS 12.7.6-এ যাচাই সম্পন্ন |
| `fsevents` (macOS-only, optional)     | `npm run start:dev`, `vitest` watch | macOS 12.7.6-এ যাচাই সম্পন্ন |

`lightningcss` Vite 8-এর dependency হিসেবে install হয় (Mac-এ install সফল), কিন্তু এই repository-তে CSS প্রসেসিং নেই বলে কখনো চলে না। এর আসল যাচাই হবে frontend (`jesan-web`)-এ।

### জানা সমস্যা

- `npm audit`: ৭টা moderate, সবই dev-only (`typescript-eslint` → `minimatch`)। সর্বশেষ typescript-eslint-এও ঠিক হয়নি; প্রস্তাবিত "fix" হলো পুরনো ভার্সনে নামা, তাই করা হয়নি। `npm audit --omit=dev` = ০। পরের রিলিজে আবার দেখা হবে।

## ২০২৬-১১-১৬: CI ও কাজের ধরন

- GitHub Actions (`.github/workflows/ci.yml`): প্রতিটা PR ও `main`-এ push-এ lint, type-check, test, build। Node ভার্সন `.nvmrc` থেকে পড়া হয়, যাতে লোকাল, ক্লাউড ও CI এক থাকে। `actions/checkout@v7`, `actions/setup-node@v7` (সর্বশেষ major)। Workflow-এর অনুমতি শুধু `contents: read`।
- Merge পদ্ধতি: চেক সবুজ হলে `main`-এ squash merge, তারপর branch মুছে ফেলা (মালিকের নির্দেশ, `CLAUDE.md`-র "কাজের ধরন")।

## ২০২৬-১১-১৬: Git branch নিয়ম

- প্রতিটা কাজে `main` থেকে নতুন নামের branch (`claude/<কাজের-নাম>`); পুরনো branch পুনরায় ব্যবহার নয়, force push নয়, `main`-এ সরাসরি push নয়। কারণ: squash merge-এর পর পুরনো branch-এর ইতিহাস `main`-এর সাথে মেলে না, তাই পুনরায় ব্যবহার করতে গেলে force push বা অগোছালো merge লাগে; নতুন branch-এ সেই ঝুঁকি নেই এবং প্রতিটা PR ছোট ও পরিষ্কার থাকে।
- ক্লাউড সেশনের অনুমতিতে remote branch মোছা আটকাতে পারে (প্রথম PR-এ 403 এসেছিল), তাই মোছা না গেলে রিপোর্টে জানানো হবে।

## ২০২৬-১১-১৬: ডাটাবেস ও core টেবিল (Step 2)

### ভার্সন (exact pin, কোনো RC নয়)

| প্যাকেজ                              | ভার্সন           | নোট                                                                                                                 |
| ----------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------- |
| prisma                              | 7.10.1          | `latest` ট্যাগ = `8.0.0-rc.34` (RC), তাই `prev` ট্যাগের stable                                                        |
| @prisma/client / @prisma/adapter-pg | 7.10.1 / 7.10.1 |                                                                                                                     |
| pg / @types/pg                      | 8.23.1 / 8.23.1 |                                                                                                                     |
| PostgreSQL                          | 18 (CI ও Neon)  | 19-এর GA ১৯ নভেম্বর ২০২৬; GA ও Neon সাপোর্ট এলে বিবেচনা। ক্লাউড ডেভ কন্টেইনারে 16.15, migration-এ ভার্সন-নির্দিষ্ট কিছু নেই |

### Prisma 7-এর সাজানো (নিজে চালিয়ে যাচাই করা)

- Connection URL `schema.prisma`-তে নয়, `prisma.config.ts`-এ। এতে `directUrl` নেই, তাই ভাগটা এমন: CLI/migration পড়ে `DIRECT_URL` (না থাকলে `DATABASE_URL`), আর অ্যাপ runtime-এ `PrismaPg` driver adapter পড়ে `DATABASE_URL` (pooled)।
- Generator `prisma-client`, `moduleFormat = "cjs"`, আউটপুট `src/generated/prisma` (gitignore; `postinstall`-এ `prisma generate`, কারণ Prisma 7-এ `migrate dev` আর নিজে generate করে না)।
- `.env` লোড হয় Node-এর নিজস্ব `process.loadEnvFile` দিয়ে; `dotenv` dependency যোগ করা হয়নি।
- Pool: সর্বোচ্চ ১০ connection, connection timeout ৫ সেকেন্ড। Neon-এর সীমা দেখে deploy ধাপে ঠিক করা হবে।

### টেবিলের সিদ্ধান্ত (মালিকের অনুমোদিত)

- এখন ৪টা টেবিল: `businesses`, `users`, `roles`, `user_business_access`। `permissions`, `settings`, `audit_logs`, `document_counters` নিজ নিজ ধাপে, কারণ ব্যবহার ছাড়া কাঠামো আন্দাজ করতে হতো।
- ID: UUID v7 (অনুমান করা যায় না, সময়ক্রমে সাজানো বলে index-এ দ্রুত)। Prisma অ্যাপে তৈরি করে, তাই PostgreSQL 16-এও চলে।
- `users`: `email` ও `phone` দুটোই nullable ও unique; CHECK `users_email_or_phone_check` অন্তত একটা বাধ্য করে। লগইন পরে দুটোর যেকোনোটা দিয়ে।
- `users_email_lowercase_check`: email ছোট হাতের অক্ষরে রাখতে বাধ্য করে, যাতে `A@x.com` ও `a@x.com` দুটো আলাদা অ্যাকাউন্ট না হয় (নিজের ছোট সিদ্ধান্ত)। লগইন/ইউজার তৈরির কোডে email lowercase করে পাঠাতে হবে।
- CHECK constraint Prisma schema-তে লেখা যায় না, তাই migration SQL-এ হাতে যোগ করা। `db:check` এগুলো তুলনা করে না; টেস্ট এগুলো আসল ডাটাবেসে যাচাই করে।
- রোলের সংজ্ঞা সব ব্যবসায় এক; একজনের প্রতি ব্যবসায় একটাই রোল (`unique(user_id, business_id)`), ব্যবসাভেদে আলাদা হতে পারে।
- `organizations` টেবিল নেই: প্ল্যাটফর্ম শুধু Jesan Enterprise-এর। প্রতিষ্ঠানের নাম পরে Settings-এ।
- `businesses.type` varchar (enum নয়), যাতে নতুন template-এ migration না লাগে; মান module manifest-এর সাথে মিলিয়ে অ্যাপে যাচাই হবে।
- সব foreign key `ON DELETE RESTRICT`: কোনো cascade delete নেই। নিষ্ক্রিয় করতে `is_active`।
- সময়: `timestamptz(3)`। নাম: টেবিল ও কলাম snake_case, কোডে camelCase।
- `Decimal(14,3)`: এই চার টেবিলে পরিমাণ বা টাকার কলাম নেই। প্রথম পরিমাণের কলামে (Product/Stock) প্রয়োগ হবে; টাকায় Decimal, float নয়।

### businessId দিয়ে ডেটা আলাদা রাখার নকশা (পরের ধাপে বাস্তবায়ন)

- এই চারটা প্ল্যাটফর্ম-স্তরের টেবিল। পরের প্রতিটা ব্যবসা-ডেটার টেবিলে `business_id` not null FK, এবং প্রতিটা composite index `business_id` দিয়ে শুরু।
- Prisma Client extension প্রতিটা query-তে `businessId` বসাবে ও যাচাই করবে, না থাকলে error। `businessId` আসবে `BusinessAccessGuard` থেকে request context-এ।
- extension ও guard এখন বানানো হয়নি, কারণ এখনো ব্যবসা-ডেটার টেবিল বা লগইন নেই।

### Health

- `GET /api/v1/health`: liveness, কোনো I/O নয়, সবসময় 200, যাতে হোস্টিং ডাটাবেসের সমস্যায় অ্যাপ রিস্টার্ট না করে।
- `GET /api/v1/health/ready`: ডাটাবেস `up` → 200, `down` → 503, URL না থাকলে `not_configured` → 200। চেক: ২ সেকেন্ড timeout-সহ `SELECT 1`।
- `NODE_ENV=production`-এ `DATABASE_URL` বাধ্যতামূলক; ডেভ ও টেস্টে ঐচ্ছিক।

### Seed ও টেস্ট

- Seed `prisma/seed.mjs`: খাঁটি JavaScript + `pg` (`ON CONFLICT DO NOTHING`), যাতে TypeScript runner বা বাড়তি নেটিভ বাইনারি না লাগে। `src/core`-এ নয়, কারণ core-এ ব্যবসার নাম নিষেধ। `businesses.config`-এর গঠন (একক, প্রিন্সিপাল সাপ্লায়ার) সাময়িক; dealership module বানানোর সময় চূড়ান্ত হবে।
- ডাটাবেস-টেস্ট `DATABASE_URL` থাকলে চলে; না থাকলে লোকালে বাদ পড়ে, কিন্তু CI-তে (`CI` সেট) ব্যর্থ হয়, যাতে চুপচাপ বাদ পড়ে সবুজ না হয়।
- CI: `postgres:18` service; `db:deploy` (খালি ডাটাবেসে) → `db:check` → lint → type-check → test → build।

### macOS 12.7.6-এ যাচাই সম্পন্ন (২০২৬-১১-১৬)

| প্যাকেজ                            | কোন কমান্ডে লাগে                                            | অবস্থা                      |
| --------------------------------- | ---------------------------------------------------------- | -------------------------- |
| `@prisma/engines` (schema engine) | `npm run db:deploy`, `db:migrate`, `db:status`, `db:check` | macOS 12.7.6-এ যাচাই সম্পন্ন |

ডেভেলপারের Mac-এ (macOS 12.7.6) সব ধাপ সফল: `npm install` (শেষে `prisma generate`), Neon dev branch-এ `npm run db:deploy`, `npm run db:seed`, `npm run start:dev`, এবং `/api/v1/health/ready` → `database: up`। README-র "macOS 12-এ `npm run db:deploy` ব্যর্থ হলে" অংশের বিকল্প পথ দরকার পড়েনি; ভবিষ্যতে সমস্যা হলে কাজে লাগবে বলে রাখা হয়েছে।

## ২০২৬-১১-১৬: লগইন, রোল ও অনুমতি (Step 3a)

### ভার্সন (exact pin, npm `latest` ট্যাগ, কোনো RC নয়)

| প্যাকেজ                               | ভার্সন          | নোট                                              |
| ------------------------------------ | -------------- | ------------------------------------------------ |
| @node-rs/argon2                      | 2.2.2          | পাসওয়ার্ড hashing; নিচের "পাসওয়ার্ড লাইব্রেরি" দেখুন |
| @nestjs/jwt                          | 12.0.5         | access token                                     |
| @nestjs/throttler                    | 6.8.0          | লগইনে rate limit (NestJS 12 সাপোর্ট করে)          |
| cookie-parser / @types/cookie-parser | 1.4.7 / 1.4.10 |                                                  |
| helmet                               | 8.3.0          | নিরাপত্তা header                                  |

Passport নেওয়া হয়নি: গার্ড নিজে লেখা, কম dependency।

### পাসওয়ার্ড লাইব্রেরি: `@node-rs/argon2` (প্ল্যানের `argon2` প্যাকেজ নয়)

- প্ল্যানে `argon2` 0.45.2 ছিল, সাথে শর্ত ছিল "macOS 12-এ না চললে বিকল্প"। প্যাকেজ পরীক্ষা করে দেখা গেল `argon2`-র সাথে আসা আগে-থেকে-তৈরি বাইনারি আছে শুধু `darwin-arm64`, linux, windows ও freebsd-এর; **`darwin-x64` (Intel Mac) নেই**। macOS 12.7.6 যে Mac-এর শেষ সংস্করণ, সেটা Intel Mac হওয়ার সম্ভাবনাই বেশি; তাহলে `npm install` C++ compiler দিয়ে compile করতে যেত, আর ব্যর্থ হলে পুরো `npm install` ভেঙে যেত।
- `@node-rs/argon2` 2.2.2-র macOS Intel বাইনারি আগে থেকে তৈরি; বাইনারি পরীক্ষা করে দেখা গেছে সেটা macOS 10.13 বা নতুনে চলে (`LC_VERSION_MIN_MACOSX` = 10.13, x86_64)। compile লাগে না, Node ভার্সনের সাথে বাঁধা নয় (Node-API), আর `argon2`-র মতোই থ্রেড-পুলে চলে বলে অনুরোধ আটকায় না।
- algorithm একই (argon2id), প্যারামিটার একই (OWASP নূন্যতম: 19 MiB, 2 pass, 1 lane), hash-এর ফরম্যাট একই (`$argon2id$v=19$m=19456,t=2,p=1$...`)। তাই ভবিষ্যতে অন্য লাইব্রেরিতে গেলেও আগের পাসওয়ার্ড কাজ করবে।
- **macOS 12.7.6-এ যাচাই সম্পন্ন** (২০২৬-১১-১৭; নিচের তালিকা)। নিচের বিকল্প দরকার পড়েনি, ভবিষ্যতে সমস্যা হলে কাজে লাগবে বলে রাখা: বিশুদ্ধ WebAssembly argon2id (`hash-wasm`)। তাতে কোনো নেটিভ বাইনারি লাগে না, কিন্তু hash চলার সময় event loop আটকে থাকে (প্রতি লগইনে প্রায় ১০০ ms), তাই লগইনের rate limit থাকা অবস্থায় গ্রহণযোগ্য।

### মালিক-স্তর: platform owner বনাম ব্যবসা-স্তরের `owner` রোল (মালিকের নির্দেশ)

- **owner-only অনুমতি পায় শুধু `users.is_platform_owner = true` ইউজার।** তালিকা: `commission.view`, `commission.manage`, `profit.view`, `settings.manage`, `users.manage`, `roles.manage`, `audit.view`। `commission.` ও `profit.` দিয়ে শুরু যেকোনো অনুমতি `ownerOnly` না হলে অ্যাপ চালুই হয় না।
- platform owner সব ব্যবসায় ঢুকতে পারেন (access-এর সারি লাগে না, তাই নতুন ব্যবসা যোগ করলেও নিজে থেকে পান) এবং সব অনুমতির মালিক।
- **ব্যবসা-স্তরের `owner` রোল** (যেমন কোনো অংশীদার, এক ব্যবসায়) পায় সব **owner-only-বহির্ভূত** অনুমতি; কমিশন, লাভ ও ব্যবস্থাপনার অনুমতি নয়। তাই ইউজার তৈরি, রোলের অনুমতি বদল ও Settings শুধু platform owner করতে পারেন।
- `owner` রোলের অনুমতি রানটাইমে হিসাব করা ("সব সক্রিয় ও owner-only নয়"), `role_permissions`-এ এর সারি থাকে না। ফলে নতুন অনুমতি যোগ হলে আলাদা সিঙ্ক লাগে না, আর এই রোলের অনুমতি বদলানো যায় না (API 400 দেয়)। এটা আমার ছোট সিদ্ধান্ত।
- **তিন স্তরে বাধ্যতা:** (১) নিবন্ধনে (অ্যাপ চালুর সময় ভুল ঘোষণা ধরা পড়ে), (২) API-তে (owner-only অনুমতি রোলকে দিতে গেলে 400), (৩) ডাটাবেসে: `role_permissions`-এর composite foreign key `(permission_key, permission_owner_only)` → `permissions(key, owner_only)` এবং CHECK `permission_owner_only = false`। সরাসরি SQL-এও owner-only সারি ঢোকে না। টেস্টে দুটো দিকই যাচাই হয়।
- টেস্ট (`test/permissions.e2e-spec.ts`): platform owner সব পায়; `owner` রোল owner-only সাতটা পায় না কিন্তু বাকি সব পায়; ম্যানেজার, হিসাবরক্ষক ও বিক্রয়কর্মী কোনোটাই পায় না।

### ডিফল্ট অনুমতি (মালিক Settings থেকে বদলাতে পারবেন)

| রোল        | ডিফল্ট                                                                                                                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| manager    | `settings.view`, `users.view`, `product.view/manage`, `product.cost.view`, `customer.view/manage`, `customer.due.view`, `collection.create`, `supplier.view`, `purchase.view/create`, `stock.view/adjust`, `sale.create`, `sale.view.all` |
| accountant | `settings.view`, `customer.view`, `customer.due.view`, `collection.create`, `ledger.view`, `ledger.entry.create`, `payment.create`, `expense.create`                                                                                      |
| salesman   | `product.view`, `customer.view/manage`, `stock.view`, `sale.create`, `sale.view.own`                                                                                                                                                      |
| কেউ না     | `sale.void`, `purchase.void`, `summary.finance.view`, `reports.finance.view` (মালিক চাইলে দেবেন)                                                                                                                                          |

- বিক্রয়কর্মী `stock.view` পায় (শুধু পরিমাণ); কেনা-দাম (`product.cost.view`), টাকার সারাংশ, কমিশন বা লাভ নয়। এই তালিকা প্রাথমিক; প্রতিটা ফিচারের ধাপে চূড়ান্ত হবে।
- ডিফল্ট বসে অ্যাপ চালুর সময়: নতুন অনুমতির জন্য, আর যে ব্যবসার কোনো grant-ই নেই তার জন্য (নতুন ব্যবসা)। মালিকের আগের বদল কখনো ওভাররাইট হয় না। ব্যবসা তৈরির কোডে `PermissionSyncService.applyDefaultsToBusiness(id)` ডাকতে হবে। সীমা: কোনো ব্যবসার _সব_ রোল থেকে _সব_ অনুমতি মালিক নিজে সরিয়ে দিলে পরের চালুতে ডিফল্ট ফিরে আসবে (বাস্তবে ঘটার কথা নয়)।
- ব্যবসার route `b/:businessSlug/...`; কোনো অনুমতি বা `@AnyBusinessMember()` না লিখলে সবার জন্য 403 (ভুলে খুলে যাওয়া আটকাতে)।

### Token, cookie ও সেশন

- Access token JWT (HS256), ১৫ মিনিট, ভেতরে শুধু ইউজার id ও সেশন id; অনুমতি টোকেনে নেই, তাই অনুমতি বদলালে সঙ্গে সঙ্গে কার্যকর। Refresh token এলোমেলো ২৫৬-বিট, ৩০ দিন, ডাটাবেসে শুধু SHA-256।
- দুটোই httpOnly cookie (`SameSite=Lax`; production-এ `Secure`; refresh cookie শুধু `/api/v1/auth` পথে)। কারণ: পাতার JavaScript (XSS) token চুরি করতে পারে না, আর Next.js সার্ভার থেকেও যায়। `Authorization: Bearer` গ্রহণযোগ্য, তবে token response body-তে দেওয়া হয় না; মোবাইল অ্যাপের ধাপে আলাদা পথ যোগ হবে।
- **ডিপ্লয়ের শর্ত:** cookie কাজ করতে web ও API একই সাইটে থাকতে হবে: কাস্টম ডোমেইনের সাবডোমেইন (`app.` ও `api.`, `COOKIE_DOMAIN` সহ) অথবা Next.js proxy। `vercel.app` + `railway.app`-এর মতো আলাদা সাইটে cookie যায় না; `SameSite=None` দিয়ে এটা ঘোরানো হবে না (CSRF সুরক্ষা দুর্বল হয়)। লোকালে `localhost:3000` ও `localhost:4000` একই সাইট (পোর্ট ধরা হয় না), তাই কাজ করে। ধাপগুলো README-তে।
- CSRF: cookie দিয়ে লগইন করা অবস্থায় বদলানোর অনুরোধে `Origin` header `CORS_ORIGIN`-এর তালিকায় না থাকলে 403; `Origin` না থাকলে (curl) চলে।
- Refresh rotation: প্রতিবার নতুন token; পুরনো token ১০ সেকেন্ডের মধ্যে ফিরলে (দুই ট্যাব) শুধু প্রত্যাখ্যান, তার পরে ফিরলে চুরি ধরে পুরো সেশন বাতিল ও audit-এ লেখা। দুই অনুরোধ একসাথে একই token ঘোরাতে গেলে শর্তযুক্ত UPDATE-এ একটাই জেতে।
- Logout, পাসওয়ার্ড বদল বা রিসেট, ইউজার নিষ্ক্রিয় করা: সেশন DB-তে বাতিল এবং সেশন id মেমোরির revoke-তালিকায় (১৬ মিনিট), তাই access token-ও সঙ্গে সঙ্গে অকেজো। চালুর সময় গত ১৬ মিনিটে বাতিল সেশন DB থেকে তালিকায় তোলা হয়।
- অনুমতি যাচাইয়ে প্রতি অনুরোধে ডাটাবেস query নেই: (ইউজার, ব্যবসা) অনুযায়ী ৬০ সেকেন্ডের মেমোরি cache, রোল/অনুমতি/অ্যাক্সেস/নিষ্ক্রিয় করলে সঙ্গে সঙ্গে মোছে। **ধরে নেওয়া হয়েছে API একটাই instance-এ চলে;** একাধিক হলে cache ও revoke-তালিকা Redis-এ নিতে হবে (কোডে বদলের জায়গা একটাই: `AccessResolver` ও `RevocationList`)।

### লগইনের নিরাপত্তা

- একটাই `identifier` ফিল্ড (email বা phone)। email ছোট হাতের অক্ষরে; phone E.164-এ (`01XXXXXXXXX` → `+8801XXXXXXXXX`)।
- সব ব্যর্থতায় (অজানা ইউজার, ভুল পাসওয়ার্ড, নিষ্ক্রিয়, লক) একই 401 ও বার্তা; অজানা ইউজারেও একটা নকল hash যাচাই চলে, যাতে সময় দেখে বোঝা না যায়।
- পরপর ৫ বার ভুলে ১৫ মিনিট লক (audit-এ লেখা)। ঝুঁকি: কেউ ইচ্ছা করে ভুল দিয়ে অন্যের অ্যাকাউন্ট ১৫ মিনিট আটকাতে পারে (লক স্থায়ী নয়, মালিক `reset-password` দিয়ে খুলতে পারেন, platform owner নিজেও ১৫ মিনিট পরে ঢুকতে পারেন)। লক হওয়া ইউজার কারণ জানবে না।
- এক IP থেকে প্রতি মিনিটে `LOGIN_RATE_LIMIT` (ডিফল্ট ১০) লগইন; তারপর 429। (`TRUST_PROXY` ঠিক না দিলে proxy-র পেছনে সব ইউজার এক IP ধরা হবে।)
- পাসওয়ার্ড ১০–১২৮ অক্ষর; নিজের email বা phone হওয়া চলবে না; চিহ্ন বা বড় হাতের অক্ষর জোর করা হয় না (NIST-এর পরামর্শ)।
- `forgot-password` এই ধাপে নেই: মালিক `reset-password` দিয়ে খুলে দেবেন।

### Settings API ও audit

- `GET users` লাগে `users.view` (ম্যানেজারের ডিফল্টে আছে); সব পরিবর্তন `users.manage` (owner-only)। রোলের অনুমতির ছক ও বদল `roles.manage` (owner-only)।
- ইউজার নিষ্ক্রিয় করা সব ব্যবসায় প্রযোজ্য (`users.is_active` সবার জন্য এক)। platform owner অ্যাকাউন্ট এই API দিয়ে বদলানো যায় না (কমান্ড-লাইনে `admin:create`); নিজেকে নিষ্ক্রিয় করা যায় না। `reset-password` সব সেশন শেষ করে ও লক খোলে।
- `audit_logs` এই ধাপেই (অনুমতি ও রোলের বদল সবচেয়ে জরুরি লগ)। লেখা হয় বদলের একই transaction-এ: রোলের অনুমতি, ইউজার তৈরি, অ্যাক্সেস দেওয়া/সরানো/রোল বদল, নিষ্ক্রিয়/সক্রিয়, পাসওয়ার্ড রিসেট; এবং `auth.account_locked`, `auth.session_reuse_detected`, `user.password_changed`। কোথাও পাসওয়ার্ড বা hash নেই (টেস্টে যাচাই)। বদলানোর বা মোছার API নেই; ডাটাবেস-স্তরের trigger দিয়ে অপরিবর্তনীয় করা এখনো হয়নি। লগ দেখার API (`audit.view`) পরে।

### প্রথম মালিক অ্যাকাউন্ট

`npm run admin:create` (`prisma/admin-create.mjs`): `ADMIN_EMAIL` বা `ADMIN_PHONE`, `ADMIN_PASSWORD`, `ADMIN_NAME` env থেকে পড়ে `is_platform_owner` ইউজার বানায়। পাসওয়ার্ড কোডে, seed-এ বা লগে কোথাও নেই। ইউজার আগে থেকে থাকলে কিছু বদলায় না। অস্থায়ী ডেভ-ইউজার ব্যবস্থা নেই: লগইন এড়ানোর যেকোনো পথ ঝুঁকি।

### এই ধাপে করা হয়নি

- Prisma Client-এর স্বয়ংক্রিয় `businessId` extension: প্রথম ব্যবসা-ডেটার টেবিলের (Product/Customer) ধাপে, তখন ঠিকমতো পরীক্ষা করা যাবে।
- forgot-password, token-কে response body-তে দেওয়া (মোবাইল), Redis, audit দেখার API।

### macOS 12.7.6-এ যাচাই সম্পন্ন (২০২৬-১১-১৭), Step 3a

| প্যাকেজ                                                         | কোন কমান্ডে লাগে                             | অবস্থা                      |
| -------------------------------------------------------------- | ------------------------------------------- | -------------------------- |
| `@node-rs/argon2` (আগে-থেকে-তৈরি Intel বাইনারি, macOS ≥ 10.13) | `npm install`, `npm run admin:create`, লগইন | macOS 12.7.6-এ যাচাই সম্পন্ন |

ডেভেলপারের Mac-এ (macOS 12.7.6, Node 22) সব ধাপ সফল: `npm ci`, `npm run db:deploy`, `npm run db:seed`, `npm run admin:create`, `npm run start:dev`, এবং README-র "লগইন যাচাই (curl)" ধাপগুলো।

## ২০২৬-১১-১৭: ব্যবসা-ডেটার ভিত্তি ও dealership মাস্টার ডেটা (Step 4a)

### ব্যবসা-ডেটা আলাদা রাখা (businessId)

- `PrismaService.forBusiness(businessId)`: Prisma Client extension, যা ব্যবসা-ডেটার মডেলে প্রতিটা query-র `where`-এ ও প্রতিটা নতুন সারির `data`-তে `businessId` বসায়, আর অন্য ব্যবসার id দেখলে ত্রুটি দেয়। ফলে `update({ where: { id } })` দিয়েও অন্য ব্যবসার সারি পাওয়া যায় না (404)।
- নিরাপত্তা-জাল: সাধারণ `prisma.client` ব্যবসা-ডেটার মডেলে `businessId` (একটাই, স্ট্রিং) ছাড়া query করলে ত্রুটি দেয়, তাই ভুলে বাদ পড়া ফিল্টার সঙ্গে সঙ্গে ধরা পড়ে।
- `businessId` স্পষ্টভাবে পাঠানো হয় (`@CurrentAccess()` → service → `forBusiness`), AsyncLocalStorage-এর লুকানো প্রসঙ্গ নয়: পড়ে বোঝা সহজ, background কাজেও একই।
- কোন মডেল ব্যবসা-ডেটা, module নিজে ঘোষণা করে (`registerTenantModels`); core মডেলের নাম জানে না।
- সীমা: raw SQL, nested write আর অন্য টেবিলের `include` দিয়ে পড়া এই জালের বাইরে; `CLAUDE.md`-তে নিষেধ লেখা। ক্যাটাগরি অন্য ব্যবসার হতে পারে না, তা ডাটাবেসও composite foreign key `(business_id, category_id)` দিয়ে আটকায়।

### টেবিল ও টাইপ

- টাকা `Decimal(14,2)`, পরিমাণ `Decimal(14,3)` (এখনো পরিমাণের কলাম নেই)। API-তে টাকা আসা-যাওয়া করে **স্ট্রিং** হিসেবে (`"570.00"`), float-এর ভুল এড়াতে; সংখ্যা পাঠালে 400।
- কোড `document_counters`-এর এক atomic `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` থেকে, তৈরির একই transaction-এ: পণ্য `P-0001`, গ্রাহক `C-00001`, সরবরাহকারী `S-001`, prefix ব্যবসার config-এ। count বা max কখনো নয়। টেস্টে ২০টা একসাথে তৈরিতে কোনো ডুপ্লিকেট নেই। কোড বদলানো যায় না।
- পণ্যের নাম ও ক্যাটাগরির নাম ব্যবসার ভেতরে unique (বড়-ছোট হাতের অক্ষর নির্বিশেষে, `lower(name_en)` index)। গ্রাহকের ফোন বাধ্যতামূলক, E.164-এ, ব্যবসার ভেতরে unique (মালিকের সিদ্ধান্ত)। শুরুর বাকি ঋণাত্মক হতে পারে = অগ্রিম (মালিকের সিদ্ধান্ত)। `credit_limit` null = সীমা নেই।
- `current_balance` আলাদা কলাম; শুরুর বাকি বদলালে atomic `increment`-এ একই পরিমাণ সরে। পরের ধাপে বিক্রি ও আদায় একই transaction-এ এটা বদলাবে।
- প্রতি ব্যবসায় একটাই প্রিন্সিপাল সরবরাহকারী (partial unique index); তৈরি হয় সাধারণ seed-এ, ব্যবসার config থেকে। সরবরাহকারীর যোগ/বদলের API এখন নেই।
- কিছুই মোছা যায় না, শুধু নিষ্ক্রিয়।

### ব্যবসার config-এর নতুন রূপ

`units` (তালিকা: `key`, `nameEn`, `nameBn`, `decimals`), `defaultUnit`, `codePrefixes`, `principalSupplier`। পুরনো `{ unit: {...} }` রূপও পড়া যায়, তাই Neon-এর বিদ্যমান Akij সারি না বদলালেও চলে। Akij: শুধু বস্তা, পূর্ণ সংখ্যা (মালিকের সিদ্ধান্ত)। BSRM-এর মতো নতুন ডিলারশিপে অন্য একক ও prefix শুধু config দিয়ে (টেস্টে যাচাই, core বা module কোড না বদলে)।

### অনুমতি ও সংবেদনশীল সংশোধন

- নতুন চারটা অনুমতি, কোনো স্টাফ রোলের ডিফল্টে নেই, owner-only নয় (ব্যবসা-স্তরের `owner` রোল ও platform owner পান): `product.price.edit`, `product.deactivate`, `customer.balance.edit`, `customer.deactivate`।
- তৈরির সময় ম্যানেজার দাম, শুরুর বাকি ও সীমা দিতে পারেন (কেনা-দামে `product.cost.view`, বাকি/সীমায় `customer.due.view` লাগে)। তৈরির পরে এগুলো বদল আর নিষ্ক্রিয় করা শুধু ওই চার অনুমতিতে, `reason` বাধ্যতামূলক, audit-এ আগের ও পরের মান। Step 4b-তে ম্যানেজার এগুলোর জন্য সংশোধনের অনুরোধ পাঠাবেন।
- নাম, বানান, ঠিকানা, এলাকা, ফোন, ক্যাটাগরি, একক: আর্থিক প্রভাব নেই, `product.manage` / `customer.manage` দিয়ে সরাসরি (মালিকের ঝোঁক অনুযায়ী অনুমোদন লাগে না), audit-এ লেখা হয়।
- একই মান আবার পাঠালে বদল ধরা হয় না, তাই frontend পুরো ফর্ম পাঠালেও অপ্রয়োজনীয় 403 হয় না।
- কেনা-দাম `product.cost.view` ছাড়া, আর গ্রাহকের বাকি ও সীমা `customer.due.view` ছাড়া response-এ থাকে না (`@VisibleWith`)।

### অনুসন্ধান ও তালিকা

- `pg_trgm` (migration নিজে `CREATE EXTENSION IF NOT EXISTS`; Neon-এ আছে); নাম (ইংরেজি, বাংলা), ফোন ও কোডে GIN trigram index; query `ILIKE '%...%'`। ফোন `01712...` লিখলেও `+8801712...`-তে মেলে।
- তালিকা পাতার নম্বর দিয়ে (offset) + `total`, কারণ মাস্টার ডেটার টেবিল ছোট-মাঝারি আর UI-তে পাতার নম্বর লাগে। list-এর ক্রম (`name_en`, `id`) মেলানো index `(business_id, is_active, name_en, id)`। invoice-এর মতো বড় তালিকায় পরে keyset।

### পারফরম্যান্স মাপ (ক্লাউড কন্টেইনার, PostgreSQL 16, ২০,০০৫ গ্রাহক ও ৩০৪ পণ্য)

| অনুরোধ                           | median       | সর্বোচ্চ       |
| ------------------------------- | ------------ | ------------ |
| গ্রাহক, পাতা ১                   | 8.2 ms       | 9.3 ms       |
| গ্রাহক, পাতা ১৫০০ (offset 14990) | 9.2 ms       | 10.3 ms      |
| অনুসন্ধান "traders" (৪০০০ মিল)    | 28.8 ms      | 34.5 ms      |
| অনুসন্ধান পুরো নাম                 | 32.4 ms      | 47.4 ms      |
| অনুসন্ধান বাংলা নাম               | 39.9 ms      | 58.3 ms      |
| অনুসন্ধান ফোন                     | 36.6 ms      | 38.3 ms      |
| পণ্য, পাতা ১ / অনুসন্ধান           | 4.7 / 5.6 ms | 5.1 / 7.4 ms |

সবই লক্ষ্যের (সাধারণ API ২০০ ms, অনুসন্ধান ৩০০ ms) অনেক নিচে। `EXPLAIN (ANALYZE, BUFFERS)`: প্রথম পাতা list-এর index দিয়ে পড়ে। বহু-ফিল্ডের অনুসন্ধানে ২০ হাজার সারিতে planner sequential scan বেছে নেয় (~২৫-৩০ ms), কারণ চারটা trigram index-এর BitmapOr তখন বেশি খরচের; প্রতিটা trigram index আলাদাভাবে কাজ করে (১.৮-৫.৮ ms) এবং সারি বাড়লে planner সেগুলো নেবে। প্রতি Phase-এ বড় ডেটায় আবার মাপা হবে।

### ঝুঁকি ও যাচাই বাকি

- Neon-এ বাংলা নামের trigram index ব্যবহার হয় কি না (locale-নির্ভর): Neon-এ `EXPLAIN` দিয়ে যাচাই বাকি। না হলেও অনুসন্ধানের ফল ঠিক থাকে, শুধু ধীর।
- সাধারণ `Idempotency-Key` ব্যবস্থা এখনো নেই; মাস্টার ডেটায় ফোন ও নামের unique নিয়ম দুবার তৈরি আটকায়। কেনা-বিক্রির ধাপে লাগবে।
- `npm run db:seed:dev`-এর নমুনা পণ্য ও দাম আসল নয়; গ্রাহকের ফোন `+88010000000xx` (কোনো অপারেটরের নয়)।

## ২০২৬-১১-১৭: Settings API: ইউজার তালিকা ও খোঁজা

- `GET users`-এর প্রতিটা item-এ `isPlatformOwner` (একই query, বাড়তি query নয়)। platform owner তালিকায় আসেন না, কারণ তালিকা ব্যবসার সদস্যপদ থেকে আর platform owner-এর সদস্যপদ লাগে না।
- `POST users/lookup` (শুধু `users.manage`, অর্থাৎ platform owner): ইমেইল বা ফোন দিয়ে বিদ্যমান ইউজার খোঁজা। POST, যাতে ইমেইল/ফোন URL ও লগে না আসে। উত্তরে শুধু id, নাম, অবস্থা, platform owner কি না, এই ব্যবসায় অ্যাক্সেস ও রোল; ইমেইল, ফোন বা অন্য ব্যবসার তথ্য নয়। না মিললে 404।
- অস্তিত্ব আন্দাজের অপব্যবহার ঠেকাতে: rate limit প্রতি **ইউজার** (IP নয়) প্রতি মিনিটে ২০টা (`UserThrottlerGuard`), আর প্রতিটা খোঁজ audit-এ (`user.lookup`: ইমেইল নাকি ফোন, পাওয়া গেল কি না, পাওয়া ইউজারের id; খোঁজার মানটা নয়)।
- ডুপ্লিকেট ইউজার তৈরিতে 409-এর উত্তরে বিদ্যমান ইউজারের id দেওয়া হয় না (টেস্টে নিশ্চিত); id পেতে lookup।
- ইউজারকে ব্যবসা-স্তরের `owner` রোল দেওয়া যায়; owner-only অনুমতি পান না। platform owner বানানো শুধু `admin:create` দিয়ে।

## ২০২৬-১১-১৮: সংশোধন ও বাতিলের অনুমোদন ব্যবস্থা (Step 4b)

### কাঠামো

- একটাই সাধারণ টেবিল `change_requests` (`src/core/approvals`), আলাদা ইতিহাসের টেবিল নয়; প্রতিটা ধাপ `audit_logs`-এ (`change_request.created/approved/applied/rejected/cancelled/stale`)। core কোনো module বা ব্যবসার নাম জানে না: module নিজের `ChangeHandler` (`load`, `validateEdit`, `validateVoid`, `preview`, `applyEdit`, `applyVoid`) `ChangeHandlerRegistry`-তে নিবন্ধন করে। টেস্টে একটা in-memory নকল handler কাঠামো না বদলে নতুন ধরন ও তার void-reversal দেখায়।
- core সামলায় লক, version যাচাই, অবস্থা, audit আর transaction; handler শুধু নিজের টেবিল, একই `tx`-এ।
- stale ধরা হয় রেকর্ডের নতুন `version` কলাম দিয়ে (`updatedAt`-এর মিলিসেকেন্ডে নির্ভর না করে); মাস্টার ডেটার চার টেবিলে `version` ও `updated_by` যোগ, প্রতিটা বদলে `version` বাড়ে।
- `summary` কলাম রাখা হয়নি (প্ল্যান থেকে ছোট বিচ্যুতি): সারাংশ দর্শকের অনুমতি অনুযায়ী পড়ার সময় তৈরি হয়, কারণ সংরক্ষিত এক লাইনের সারাংশে লুকানো মান (যেমন কেনা-দাম) চলে যেত। snapshot ছোট (শুধু প্রস্তাবিত ফিল্ড), তাই খরচ নেই।
- একটা রেকর্ডে একসাথে একটাই pending: partial unique index `(business_id, entity_type, entity_id) WHERE status = 'pending'`। Idempotency: partial unique `(business_id, requested_by, idempotency_key)`; একই key আবার এলে আগের অনুরোধ 200-এ।
- অনুমোদন: অনুরোধ ও রেকর্ড দুটোই `SELECT … FOR UPDATE` (raw SQL-এ নিজে `business_id`); দুজন একসাথে অনুমোদনে একজনই সফল (টেস্টে ৩ জন একসাথে: 200, 409, 409)। version না মিললে অনুরোধ `stale` হয়ে commit, তারপর 409। প্রয়োগে ত্রুটিতে পুরো rollback, অনুরোধ `pending` থাকে।
- অনুমোদনকারীর `change.approve` ছাড়াও প্রতিটা ফিল্ডের সরাসরি-অনুমতি লাগে (বাতিলে `*.void`)। ফলে owner-only অনুমতির পেছনের কোনো ভবিষ্যৎ বদল শুধু platform owner অনুমোদন করতে পারবেন। নিজের অনুরোধে সিদ্ধান্ত নিষিদ্ধ, মালিক হলেও।
- অনুরোধকারী যে ফিল্ড দেখতে পারেন না, তার অনুরোধও পারেন না (403); snapshot, proposed, impact ও summary দর্শকের অনুমতি অনুযায়ী ছাঁটা। `isStale` pending-এ এখনকার version থেকে, আর `stale` অবস্থায় সবসময় `true`।
- অনুমতি: `change.request`, `change.view.own` (ডিফল্ট manager, accountant, salesman), `change.view.all`, `change.approve` (ডিফল্ট কেউ না; ব্যবসা-স্তরের owner রোল ও platform owner পান)। কোনোটাই owner-only নয়, যাতে অংশীদার-owner অনুমোদন দিতে পারেন এবং মালিক চাইলে বিশ্বস্ত কাউকে দিতে পারেন। মোট অনুমতি এখন ৪০টা।
- মাস্টার ডেটায় void নেই; নিষ্ক্রিয় করাই তার জায়গা (`isActive: false` দিয়ে edit)।

### Step 5-এর জন্য ঠিক করা নিয়ম (মালিকের উত্তর)

- কেনা বাতিলে স্টক ঋণাত্মক হলে বাতিল আটকাবে (409); স্টক কখনো ঋণাত্মক নয়।
- বাতিলের উল্টো এন্ট্রি বাতিলের তারিখে; মূল এন্ট্রি অপরিবর্তিত, বাতিল চিহ্নসহ।
- সংশোধন পার্থক্য (delta) হিসেবে atomic `increment`/`decrement`-এ (মোট, বাকি, স্টক, counter), পুরো ফেরত-নতুন নয়।
- অনুমোদনকারী প্রস্তাবিত মান বদলাতে পারেন না; অন্য মান চাইলে প্রত্যাখ্যান করে নিজে সরাসরি সংশোধন (কারণসহ)।
- হিসাবরক্ষকও `change.view.own` পান।

### পারফরম্যান্স

- তালিকা ১০টা করে, `(business_id, status, requested_at)` ও `(business_id, requested_by, requested_at)` index-এ; `pending-count` একই index থেকে। তালিকায় snapshot বা preview নয়, শুধু বিস্তারিততে।
- impact শুধু pending-এর বিস্তারিততে, এক transaction-এ handler-এর `load` + `preview` (মাস্টার ডেটায় এক-দুটো query)।

## ২০২৬-১১-১৮: পণ্য থেকে বিক্রয়মূল্য সরানো ও ত্রুটির code

### বিক্রয়মূল্য

- পণ্যের `default_sale_price` সরানো হলো (নতুন migration; পুরনো migration অপরিবর্তিত), কারণ মালিক প্রতি গ্রাহকের কাছে আলাদা দামে বেচেন; দাম বসবে বিক্রির সময় ইনভয়েসে। পুরনো `products_prices_check` বাদ, নতুন `products_purchase_price_check` (`purchase_price >= 0`)।
- কলামের মান মুছে গেছে (শুধু dev/নমুনা ডেটা, production নেই; মালিকের অনুমোদনে)। এই ঘরের অপেক্ষমাণ সংশোধন-অনুরোধ migration-এ `cancelled` (কারণ `decision_note`-এ); সিদ্ধান্ত হয়ে যাওয়া পুরনো অনুরোধ ইতিহাসে থাকে, সারাংশে "defaultSalePrice changed" (মান দেখায় না)।
- handler-এ নেই এমন ঘরের অনুরোধ অনুমোদনে 409 `CHANGE_FIELD_UNSUPPORTED` (crash নয়)। `product.price.edit` এখন শুধু কেনা-দাম।

### কেনা-দাম (মালিকের সিদ্ধান্ত, Step 5a-তে করা হবে; এই PR-এ বদল নেই)

- বিকল্প গ: কেনার লাইনই আসল দাম। Step 5a-তে পণ্যের `purchasePrice` হবে শুধু-পড়া `lastPurchasePrice` ও `lastPurchasedAt`, যা কেনা নিশ্চিত হলে একই transaction-এ বসবে; পণ্য তৈরির সময় দাম নেওয়া হবে না, হাতে বদলানো যাবে না।
- `product.price.edit` অনুমতি সরবে। কেনার ভুল দাম ঠিক হবে কেনার রেকর্ডের সংশোধনে (`purchase.edit`, সংশোধন-অনুরোধ দিয়ে)।
- `product.cost.view`-এর অর্থ একই: কেনা-দাম যেখানেই থাকুক (পণ্যের শেষ দাম, কেনার লাইন, স্টকের মূল্য), দেখার অনুমতি।
- লাভের হিসাব পণ্যের দাম থেকে নয়, কেনার লাইন থেকে (গড় বা FIFO খরচ); সেটা আলাদা সিদ্ধান্ত।
- বাতিল বিকল্প: ক (হাতে বসানো দাম পণ্যে, কেনার আসল দামের সঙ্গে অমিল হয়), খ (পণ্য থেকে পুরো সরানো, শেষ দাম প্রতিবার query)।

### ত্রুটির code

- উত্তরের আকার শুধু যোগ: `statusCode`, `error`, `message` আগের মতো (validation-এর `message`-তালিকাও হুবহু, টেস্টে Nest-এর নিজের pipe-এর সঙ্গে মেলানো), সাথে সব ত্রুটিতে `code`, ঘরের ত্রুটিতে `field` আর `errors[]`। ফলে আগের frontend ভাঙে না।
- নতুন প্যাকেজ নয়। `src/core/errors`: সাহায্যকারী (Nest-এর নিজের exception class ফেরত দেয়, তাই `instanceof` আগের মতো), `AppValidationPipe` (Nest-এর `flattenValidationErrors` দিয়েই `message`), আর global `AppExceptionFilter`, যা code-হীন ত্রুটিতে status থেকে সাধারণ code বসায় (guard, throttler, Nest-এর route 404)। অজানা ত্রুটিতে 500 `INTERNAL_ERROR`, ভেতরের কোনো বিবরণ নয়।
- validation code স্বয়ংক্রিয়: `<ঘর>_<সমস্যা>`, constraint থেকে সমস্যা (`isNotEmpty` → `REQUIRED`, `maxLength` → `TOO_LONG`, অজানা → `INVALID`)। প্রতি ঘরে একটাই: `REQUIRED`, তারপর `INVALID`, তারপর বাকি (ধরন ভুল হলে দৈর্ঘ্যের বার্তা অর্থহীন)।
- পাসওয়ার্ডের নিয়মের code `PASSWORD_*`, যে ঘরেই আসুক (`password` বা `newPassword`; `field` আলাদা)।
- path-এর ভুল id: `ParseIdPipe`, code `ID_INVALID`।
- 403 গুলো সাধারণ `ACCESS_DENIED` রাখা হলো (কোন অনুমতি নেই তা বলা হয় না)। লগইনের সব ব্যর্থতায় একই `INVALID_CREDENTIALS`।

## ২০২৬-১১-১৮: শুধু-পড়া শেষ কেনা-দাম ও pending অনুরোধের id

### শেষ কেনা-দাম

- `products.purchase_price` বাদ, তার জায়গায় `last_purchase_price` (`Decimal(14,2)`, খালি হতে পারে) ও `last_purchased_at` (`timestamptz(3)`, খালি হতে পারে)। CHECK: দাম `>= 0`, আর দুটো একসাথে খালি বা একসাথে ভরা।
- এখনকার হাতে বসানো দামগুলো মুছে সব পণ্যে `null` (মালিকের অনুমোদনে; শুধু নমুনা ডেটা)। কারণ: কোনো কেনা ছাড়া এগুলোকে "শেষ কেনা-দাম" বলা মিথ্যা হতো, আর প্রথম কেনা বাতিলের পুনর্গণনাতেই মুছে যেত।
- পণ্য তৈরি বা সম্পাদনায় কেনা-দাম নেওয়া হয় না (`PURCHASE_PRICE_NOT_ALLOWED`, `LAST_PURCHASE_PRICE_NOT_ALLOWED`)। পণ্যের সংশোধন-অনুরোধে শুধু `isActive`। কেনা-দাম নিয়ে অপেক্ষমাণ অনুরোধ migration-এ `cancelled`।
- Step 5a-র নিয়ম: কেনা নিশ্চিত হলে একই transaction-এ পণ্যের সারি `FOR UPDATE`, তারপর দাম ও সময় বসে, `version` বাড়ে। কেনা বাতিল বা সংশোধনে শেষ বৈধ কেনার লাইন থেকে পুনর্গণনা (index `(business_id, product_id, purchased_at DESC)` লাগবে), কেনা না থাকলে `null`। কেনার ভুল দাম বা সংখ্যা ঠিক হবে `purchase.edit` অনুরোধে (4b-র edit handler)।
- `product.price.edit` সরানো: registry থেকে বাদ; migration `role_permissions`-এর সারি মুছেছে এবং প্রতিটা প্রভাবিত ব্যবসায় `audit_logs`-এ `permission.retired` (কোন রোল থেকে) লিখেছে; `permissions` টেবিলের সারি চালুর সময় sync নিষ্ক্রিয় করে (অনির্ঘোষিত সব অনুমতির মতো)। মোট অনুমতি ৩৯। `product.cost.view` থাকল: কেনা-দাম যেখানেই থাকুক, দেখার অনুমতি; `lastPurchasedAt`-ও এর পেছনে লুকানো (কবে কেনা হলো সেটাও কেনার তথ্য)।
- change-request-এর টেস্টগুলো কেনা-দামের বদলে গ্রাহকের ক্রেডিট সীমা দিয়ে চলে।

### pending অনুরোধের id

- 409 `CHANGE_REQUEST_PENDING_EXISTS`-এ `changeRequestId` থাকে শুধু যদি অনুরোধকারী সেটা খুলতে পারেন (নিজের অনুরোধ আর `change.view.own`, অথবা `change.view.all`), `GET :id`-এর একই নিয়মে। না হলে id নেই, যাতে অন্যের অনুরোধের অস্তিত্বের বাইরে কিছু জানা না যায়। id আনার query শুধু এই ত্রুটির পথে চলে।

### docs

- `docs/API.md` অংশ ১০-এর শেষে PR #11-এ ভুল করে রয়ে যাওয়া পুরনো (বার্তা-ভিত্তিক) ত্রুটির সারিগুলো সরানো হলো; এখন শুধু code-ভিত্তিক টেবিল, অংশ ১১-র সঙ্গে মেলানো।

## ২০২৬-১১-১৮: Akij থেকে কেনা, স্টক ও মাসিক কেনার কাউন্টার (Step 5a)

প্ল্যান ও মালিকের সিদ্ধান্ত: `docs/plans/step-5a.md`।

### টেবিল

- `purchases`, `purchase_items`, `stock_movements`, `monthly_purchase_counters`; `products.current_stock`। কেনার লাইন, movement ও কেনা composite FK `(business_id, …)`-এ নিজের ব্যবসার পণ্য/কেনা/সরবরাহকারীতেই পড়ে (এ জন্য `products`, `suppliers`-এ `@@unique([businessId, id])` যোগ)।
- `purchase_items`-এ কেনার `purchase_date` ও `status` নকল (একই transaction-এ মেলানো), যাতে "শেষ বৈধ কেনা" একটা index থেকে পড়া যায়: `(business_id, product_id, purchase_date DESC, created_at DESC)`। প্ল্যানে partial index (`WHERE status='active'`) ছিল; Prisma partial index ঘোষণা করে না, তাই পূর্ণ index (পণ্য দিয়ে কেনা-ফিল্টারেও কাজে লাগে), query-তে `status = 'active'`।
- `stock_movements` শুধু-যোগ-হয়: trigger `UPDATE`/`DELETE` আটকায়; শুধু transaction-এর ভেতরে `SET LOCAL jesan.allow_purge = 'on'` থাকলে মোছা যায়, যা কেবল টেস্টের cleanup ব্যবহার করে। movement-এ চিহ্নসহ পরিমাণ, `balance_after` (লকের ভেতরে হিসাব), ব্যবসার তারিখ (`movement_date`), উৎস (`purchase` + id, বা `adjustment`)। সমন্বয়ের নিজের id দরকার নেই, তাই `adjustment`-এ `source_id` খালি (CHECK), প্ল্যানে ছিল "নিজের id"।
- CHECK: স্টক `>= 0`, `balance_after >= 0`, `line_total = round(quantity * unit_price, 2)`, void-এর তিনটা ঘর একসাথে, `payment_method IN ('cash')`, সংশোধন/বাতিল/সমন্বয়ের movement-এ কারণ বাধ্যতামূলক।
- config-এ নতুন (সব ঐচ্ছিক, পুরনো config চলে): `codePrefixes.purchase` (`PUR`), `timezone` (`Asia/Dhaka`), `backdateLimitDays` (৭), `stockAdjustmentLimit` (১০)।

### হিসাবের নিয়ম

- লাইন-মোট `Decimal.ROUND_HALF_UP`-এ দুই দশমিক; PostgreSQL-এর numeric `round()` অর্ধেককে শূন্য থেকে দূরে নেয়, অঋণাত্মকে যা half-up, তাই দুটো মেলে (টেস্ট: `0.005` → `0.01`, `0.1235` → `0.12`, `0.075` → `0.08`)।
- মাস ধরা হয় কেনার তারিখ থেকে; তারিখ ব্যবসার সময়-অঞ্চলের ক্যালেন্ডার দিন (`src/core/common/business-time.ts`, Intl দিয়ে, নতুন প্যাকেজ নয়)। ৩০ নভেম্বর রাত ১১:৫৯ ও ১ ডিসেম্বর ০০:০০ Dhaka-র টেস্ট আছে।
- কাউন্টার: বাতিল ও সংশোধনে **কেনার মাসে** কমে বা বাড়ে (মালিকের সিদ্ধান্ত ১); তারিখের মাস বদলালে পুরনো মাস থেকে নতুন মাসে। শুধু মোট বস্তা (সিদ্ধান্ত ২)।
- কাউন্টার বাড়ানো একটা atomic upsert (`PeriodCounterService`)। কমানো সাধারণ `UPDATE`, কারণ PostgreSQL upsert-এর প্রস্তাবিত insert-সারিতে আগে CHECK চালায়, তাই ঋণাত্মক মানের upsert ব্যর্থ হয় (টেস্টে ধরা পড়েছিল)।
- শেষ কেনা-দাম: প্রতিটা কেনা, বাতিল ও সংশোধনে প্রভাবিত পণ্যগুলোর জন্য শেষ বৈধ লাইন (কেনার তারিখ, তারপর লেখার সময়) থেকে আবার হিসাব; পুরনো তারিখের কেনা পরে লিখলে শেষ দাম বদলায় না। `lastPurchasedAt` = কেনার দিনের শুরু, Asia/Dhaka (সিদ্ধান্ত ৮)।
- পেছনের তারিখ: ভবিষ্যৎ আটকানো; `purchase.edit` ছাড়া শুধু `backdateLimitDays` দিন (সিদ্ধান্ত ৪)।
- সমন্বয়ের সীমা: প্রতি পণ্য, প্রতি ইউজার, প্রতিদিন (Dhaka) সমন্বয়ের পরম মানের যোগফল ≤ ১০, পণ্যের সারি লক করে গোনা, তাই সমান্তরাল অনুরোধেও এড়ানো যায় না (সিদ্ধান্ত ৫)। বেশি হলে 403 `ADJUSTMENT_APPROVAL_REQUIRED`, তারপর `product_stock` অনুরোধ (`adjustBy` চিহ্নসহ পরিমাণ, লক্ষ্য-সংখ্যা নয়, তাই কেনায় stale হয় না; handler-এর version তাই স্থির)। অনুমোদনে `stock.adjust.large`।

### বাতিল ও সংশোধন (4b-র কাঠামোয়)

- `purchase` handler (`PurchaseChangeHandler`, DI-সহ class) আর `product_stock` handler। core-এ ছোট সাধারণ সংযোজন:
  - handler-এর `fieldRule(key)`: লাইনের ঘর (`items.<id>.quantity`) pattern দিয়ে।
  - `ChangeContext.reason` আর `fieldPrefix`: অনুরোধে `proposedChange.`, সরাসরি পথে ফাঁকা।
  - `ChangeRequestsService.applyDirect`: মালিক-স্তরের সরাসরি `PATCH`/`void` একই handler, লক, version, audit ও প্রতি-ঘরের সরাসরি-অনুমতিতে চলে।
  - পুরনো handler বদলায়নি।
- বাতিলে উল্টো movement বাতিলের দিনের তারিখে; স্টক কম থাকলে 409 `STOCK_INSUFFICIENT`, কিছুই বদলায় না। সংশোধনে শুধু পার্থক্য, `purchase_edit` movement সংশোধনের দিনের তারিখে।
- লাইন যোগ বা বাদ, বা পণ্য বদল সংশোধনে নয় (সিদ্ধান্ত ৩); বাতিল + নতুন কেনা।
- একটা bug নমুনা সংগ্রহের সময় ধরা পড়ে: বহু-লাইনের কেনায় এক লাইনের সংশোধনের preview অন্য লাইনকে শূন্য দেখাত (প্রয়োগ ঠিক ছিল)। ঠিক করা হয়েছে, দুই লাইনের টেস্ট যোগ হয়েছে।

### লক ও সমান্তরাল কাজ

- পণ্য সবসময় id-ক্রমে `FOR UPDATE` (`lockRows`, core-এ; raw SQL-এ নিজে `business_id`)। ক্রম: অনুরোধ, তারপর কেনা, তারপর পণ্য, তারপর কাউন্টার। সব পথে একই ক্রম, তাই deadlock হয় না।
- টেস্ট: একই পণ্যে ১০টা সমান্তরাল কেনা (স্টক, নম্বর, কাউন্টার ঠিক), একই `Idempotency-Key`-এ দুটো সমান্তরাল অনুরোধ (একটা 201, একটা 200, একটাই কেনা)।

### অনুমতি

- নতুন: `purchase.edit`, `stock.adjust.large` (দুটোরই ডিফল্টে কোনো স্টাফ রোল নেই; owner-only নয়, যাতে ব্যবসা-স্তরের `owner` রোল অনুমোদন দিতে পারেন)। মোট ৪১টা।
- owner-only শুধু `commission.view`-এর পেছনে মাসিক কাউন্টার ও preview-এর কাউন্টার-লাইন।
- কেনা-দামের জন্য আলাদা অনুমতি নয়: `product.cost.view` (#12-র অর্থে)। কেনা তৈরিতেও লাগে, কারণ দাম লিখতে দাম দেখতে হয়।
- ম্যানেজার কেনার বস্তা দেখেন, কাউন্টার ও কমিশনের অঙ্ক নয় (সিদ্ধান্ত ৭)।

### ত্রুটির code

- নতুন: `PURCHASE_NOT_FOUND`, `PRODUCT_DUPLICATE`, `PRODUCT_NOT_FOUND_OR_INACTIVE`, `QUANTITY_INVALID`, `UNIT_PRICE_INVALID`, `SUPPLIER_NOT_FOUND_OR_INACTIVE`, `PURCHASE_DATE_INVALID`, `PURCHASE_DATE_IN_FUTURE`, `PURCHASE_DATE_TOO_OLD`, `PURCHASE_ALREADY_VOID`, `STOCK_INSUFFICIENT`, `ADJUSTMENT_APPROVAL_REQUIRED`, `ADJUST_BY_INVALID`, `NOTE_INVALID`, `SUPPLIER_REFERENCE_INVALID`।
- CLAUDE.md-র সমস্যা-শব্দের তালিকায় যোগ হয়েছে `TOO_OLD`, `IN_FUTURE`, `INSUFFICIENT`, আর `details` রাখার নিয়ম।
- প্ল্যানের `ADJUSTMENT_NEEDS_APPROVAL` নাম বদলে `ADJUSTMENT_APPROVAL_REQUIRED` (তালিকার `REQUIRED` শব্দে)।
- `Idempotency-Key`-এর যাচাই এখন core-এ (`idempotencyKeyOf`), change-requests ও কেনা দুটোই এটা ব্যবহার করে।

### Step 5b ও লোকেশন

- 5b-র অর্ডার, ডেলিভারি আর লোকেশন কীভাবে বসবে: `docs/plans/step-5a.md`-এর অংশ ৬–৭।
- ডেলিভারির movement একই `StockLedger` দিয়ে যাবে। শুধু `kind`-এর CHECK তালিকা বাড়বে।

### পারফরম্যান্স মাপ (ক্লাউড কন্টেইনার, PostgreSQL 16, `npm run db:seed:perf`)

ডেটা: ৩০০ পণ্য, ১,০০,০০০ কেনা (২,০০,০০০ লাইন), ১০,০০,০০০ stock movement। চালু API-তে (HTTP, লগইন-সহ) প্রতিটা অনুরোধ ৩ বার গরম করে ৭ বার মাপা।

| অনুরোধ                                   | median  | সর্বোচ্চ  |
| --------------------------------------- | ------- | ------- |
| কেনার তালিকা, পাতা ১                    | 9.8 ms  | 10.7 ms |
| কেনার তালিকা, পাতা ৫০০০ (offset 49,990) | 17.4 ms | 24.8 ms |
| কেনা, পণ্য দিয়ে ফিল্টার                   | 6.0 ms  | 7.4 ms  |
| কেনা, সরবরাহকারী + এক মাস               | 5.2 ms  | 5.4 ms  |
| কেনার বিস্তারিত                          | 4.2 ms  | 5.3 ms  |
| স্টকের তালিকা, পাতা ১                    | 3.9 ms  | 4.6 ms  |
| স্টক অনুসন্ধান                             | 5.5 ms  | 5.9 ms  |
| পণ্যের ইতিহাস, পাতা ১                    | 5.2 ms  | 6.5 ms  |
| পণ্যের ইতিহাস, পাতা ৩০০                  | 4.7 ms  | 5.0 ms  |
| পণ্যের ইতিহাস, এক মাস                    | 5.0 ms  | 7.9 ms  |
| মাসিক কাউন্টার                           | 2.4 ms  | 2.7 ms  |
| কেনা সেভ                                | 31.2 ms | 46.3 ms |
| কেনা বাতিল                              | 23.4 ms | 31.9 ms |

- সবই লক্ষ্যের (পড়া ২০০ ms, সেভ ৫০০ ms, অনুসন্ধান ৩০০ ms) অনেক নিচে।
- প্রথম মাপে কেনার তালিকার পাতা ১ ছিল ১৮৯ ms। কারণ: Prisma-র `_count` লাইনের সংখ্যা গুনতে ব্যবসার **সব** কেনার লাইন group করে, তারপর পাতা কাটে (একাই ~১০০ ms)। সমাধান: পাতার ১০টা id ধরে একটা `groupBy`। ফলে পাতা ১ নামল ১০ ms-এ। নিয়ম: তালিকায় relation-এর `_count` নয়।
- `EXPLAIN (ANALYZE, BUFFERS)`: তালিকা `(business_id, purchase_date DESC, id DESC)` index থেকে সরাসরি পড়ে (০.১ ms)। ১ লাখ সারির `count(*)` ~১৬ ms, যা এখন তালিকার সময়ের বড় অংশ।
- গভীর পাতা (offset) এখনো দ্রুত। কেনা কয়েক লাখ ছাড়ালে তালিকা keyset-এ নেওয়ার প্রস্তাব থাকল।

## ২০২৬-১১-১৮: অনিয়মিত টেস্ট ঠিক করা

- PR #13 merge-এর পরে `main`-এর CI একবার ব্যর্থ হয়েছিল। `master-data.e2e-spec.ts` পুরো উত্তরে `"545"` লেখা নেই যাচাই করত। এলোমেলো id বা সময়ে সংখ্যাটা কাকতালীয়ভাবে থাকায় টেস্ট ভুল করে ব্যর্থ হয়; কোডে কোনো ভুল ছিল না।
- পাঁচটা টেস্টে একই ধরন ছিল। এখন সবাই টাকার পূর্ণ রূপ খোঁজে (`"545.50"`)। uuid-এ দশমিক বিন্দু থাকে না, ISO সময়ের মিলিসেকেন্ড `Z`-এ শেষ হয়, তাই এই রূপ শুধু দাম থেকেই আসতে পারে।
- নিয়ম: লুকানো মানের টেস্টে টাকা পূর্ণ রূপে খোঁজো, শুধু অঙ্ক নয়; আর ঘরটা নেই সেটাও যাচাই করো (`not.toHaveProperty`)।

## ২০২৬-১১-১৯: গ্রাহকের অর্ডার, ডেলিভারি ও টাকা আদায় (Step 5b, স্বয়ংক্রিয় মোড)

প্ল্যান, মালিকের আগে-অনুমোদিত সিদ্ধান্ত ১–৮ আর আমার স্বয়ংক্রিয় সিদ্ধান্তের তালিকা: `docs/plans/step-5b.md`। কাজের অগ্রগতির লগ: `docs/plans/step-5b-progress.md`।

### টেবিল ও নিয়ম

- নতুন টেবিল:
  - `sales_orders` ও `sales_order_items`
  - `deliveries` ও `delivery_items`
  - `collections`
  - শুধু-যোগ-হয় `customer_ledger_entries` (trigger, স্টক খাতার মতো)
- `customers`-এ নতুন ঘর: `pending_delivery_quantity`, `delivered_amount`, `collected_amount`।
- সব composite FK `(business_id, …)`; CHECK আর idempotency index; `stock_movements`-এ `delivery`, `delivery_edit`, `delivery_void`।
- **সংগতি:** `current_balance = opening + delivered − collected`, আর খাতার যোগফল = `delivered − collected`। টেস্টে (প্রতিটা ফাইলের শেষে) আর `npm run consistency:check`-এ যাচাই হয়।
- `consistency:check` হলো Step 5a-র `stock:check` script-এরই বড় রূপ। দুই নামেই চলে, CI-তে নয়।
- **`sales_orders.delivery_status`** (pending/partial/delivered): প্ল্যানে ছিল না।
  - কারণ: Prisma দুই কলাম তুলনা করে ফিল্টার করতে পারে না।
  - সমাধান: CHECK এই কলামকে পরিমাণের সঙ্গে মেলায়, আর তালিকার "খোলা" ফিল্টার index থেকে পড়া যায়।
  - এই branch-এর নিজের migration-এ যোগ হয়েছে, যা এখনো merge হয়নি।
- **গ্রাহকের ব্যালেন্স বদলায় শুধু `CustomerAccounts.move`-এ।** গ্রাহকের সারি লক করে, atomic increment-এ, সাথে খাতার লাইন। গ্রাহকের `version` বাড়ে না, যাতে ক্রেডিট সীমার অপেক্ষমাণ অনুরোধ অকারণে stale না হয়।
- **লকের ক্রম (চূড়ান্ত):** অনুরোধ → অর্ডার → ডেলিভারি/আদায় → গ্রাহক → পণ্য।
  - ডেলিভারির সংশোধন বা বাতিলেও আগে অর্ডার লক হয়, তারপর ডেলিভারি।
  - কারণ: অর্ডারের দাম-সংশোধন ডেলিভারির সারিও বদলায়; এই ক্রম না মানলে deadlock হতে পারত।
  - ডেলিভারিতে ক্রেডিট-সীমা দেখতে গ্রাহক আগে লক হয়, পণ্য পরে। প্ল্যানে ক্রম ছিল পণ্য, তারপর গ্রাহক; বদলেছি, আর সব পথে একই রেখেছি।
- **ক্রেডিট সীমা** (সিদ্ধান্ত ১):
  - শুধু নতুন ডেলিভারিতে; নিয়ম "পরের ব্যালেন্স > সীমা"।
  - `warn` মোডে পতাকা `creditLimitExceeded` (ডেলিভারিতে সংরক্ষিত, শুধু `customer.due.view`-এ দেখা যায়)।
  - `block` মোডে 409 `CREDIT_LIMIT_EXCEEDED` (field `items`)।
  - পার করার অনুমতি `delivery.credit.override`।
- **আদায়** (সিদ্ধান্ত ২):
  - পদ্ধতি config-এ (`collectionMethods`)।
  - অর্ডার শুধু রেফারেন্স, বরাদ্দ নয়।
  - পাওনার বেশি দিলে অগ্রিম (ঋণাত্মক ব্যালেন্স)।
- **অর্ডারের দাম সংশোধন** (সিদ্ধান্ত ৬): আগে ডেলিভারি-হওয়া লাইনগুলো নতুন দামে হিসাব হয়। প্রতিটা ডেলিভারির জন্য একটা `delivery_edit` খাতা-লাইন, সংশোধনের দিনে।
- **অনুমতি:** নতুন ৯টা, মোট ৫০টা।
  - অর্ডারের জন্য নতুন `order.*` না বানিয়ে আগের `sale.*` ব্যবহার, সাথে `sale.edit` যোগ।
  - বাকি নতুন: `delivery.view/create/edit/void/credit.override`, `collection.view/edit/void`।
  - কোনোটাই owner-only নয়; কমিশন বা লাভের কিছু নেই।
- **ত্রুটির code:** `docs/API.md` অংশ ১১ ও ১৩-তে পুরো তালিকা।

### ধরা পড়া সমস্যা

- **Step 5a-র তিনটা টেস্ট ফাইল** (`purchases`, `purchase-changes`, `stock`) ব্যবসা বানাত প্রথম `runSeed()`-এর আগে।
  - নতুন ডাটাবেসে তখন রোল থাকে না, তাই ম্যানেজার ডিফল্ট অনুমতি পেত না।
  - CI সবুজ ছিল শুধু কারণ অন্য ফাইল আগে চলত। নতুন টেস্ট ফাইল যোগ হওয়ায় ক্রম বদলে এটা প্রকাশ পায়।
  - এখন প্রতিটা ফাইল শুরুতে seed করে।
- **টেস্টের সাহায্যকারী ফাংশন** একটা spec ফাইল থেকে import করলে সেই পুরো suite আবার চলে যাচ্ছিল। তাই সাহায্যকারী আলাদা ফাইলে (`test/sales-helpers.ts`)।

### স্বয়ংক্রিয় সিদ্ধান্ত: মালিকের পর্যালোচনা দরকার

`docs/plans/step-5b.md`-এর অংশ ৭-এ ১৪টা সিদ্ধান্ত, কারণসহ। সবচেয়ে গুরুত্বপূর্ণ:

- অর্ডার বাতিলে আদায় আপনা থেকে ফেরত যায় না; অগ্রিম গ্রাহকের জমা হিসেবে থাকে, ফেরত দিলে আদায় বাতিল করতে হয়।
- নিষ্ক্রিয় গ্রাহকের পুরনো অর্ডারে ডেলিভারি আর আদায় চলে।
- বিক্রয়কর্মী ডেলিভারির তালিকা দেখেন না, শুধু নিজের অর্ডারের ভেতরে।

### পারফরম্যান্স মাপ (ক্লাউড কন্টেইনার, PostgreSQL 16, `npm run db:seed:perf:sales`)

ডেটা: ২,০০০ গ্রাহক, ১,০০,০০০ অর্ডার, ১,০০,০০০ ডেলিভারি, ১,০০,০০০ আদায়, ২,০০,০০০ খাতার লাইন, ১ লাখ stock movement। চালু API-তে, ৩ বার গরম করে ৭ বার মাপা।

| অনুরোধ                    | median  | সর্বোচ্চ  |
| ------------------------ | ------- | ------- |
| অর্ডারের তালিকা, পাতা ১   | 26.8 ms | 32.4 ms |
| অর্ডার, পাতা ৫০০০         | 27.0 ms | 37.7 ms |
| অর্ডার, খোলা (open)       | 3.2 ms  | 7.6 ms  |
| অর্ডার, গ্রাহক ধরে         | 4.0 ms  | 7.3 ms  |
| অর্ডারের বিস্তারিত         | 4.8 ms  | 5.3 ms  |
| ডেলিভারির তালিকা, পাতা ১ | 21.2 ms | 30.9 ms |
| ডেলিভারি, গ্রাহক + মাস    | 3.9 ms  | 4.3 ms  |
| ডেলিভারির বিস্তারিত       | 4.1 ms  | 8.6 ms  |
| আদায়ের তালিকা, পাতা ১    | 24.9 ms | 40.7 ms |
| আদায়, পদ্ধতি ধরে          | 25.4 ms | 28.5 ms |
| গ্রাহকের খাতা, পাতা ১     | 5.1 ms  | 7.7 ms  |
| গ্রাহকের তালিকা           | 3.5 ms  | 3.7 ms  |
| অর্ডার সেভ                | 17.0 ms | 27.2 ms |
| ডেলিভারি সেভ             | 29.3 ms | 40.9 ms |
| আদায় সেভ                 | 14.6 ms | 56.1 ms |
| ডেলিভারি বাতিল           | 23.4 ms | 30.6 ms |

- সবই লক্ষ্যের (পড়া ২০০ ms, সেভ ৫০০ ms) অনেক নিচে।
- পুরো তালিকায় সময়ের বড় অংশ ১ লাখ সারির `count(*)` (~২০ ms)। ফিল্টার করা তালিকা index থেকে ৫ ms-এর নিচে।
- মাপার পরে `npm run consistency:check` আবার পাস করেছে।

## ২০২৬-১১-১৯: খরচ, ক্যাশ বই ও মূল রিপোর্ট (Step 6, স্বয়ংক্রিয় মোড)

Branch `claude/step-6-expenses-cashbook-reports`; প্ল্যান `docs/plans/step-6.md`।

### টেবিল ও নিয়ম

- **`expense_categories`**: ব্যবসা-ভিত্তিক, নাম অদ্বিতীয়, মোছা নয় শুধু নিষ্ক্রিয় (কারণ বাধ্যতামূলক)। ডিফল্ট তালিকা `businesses.config.defaultExpenseCategories`, না থাকলে `seed-helpers.mjs`-এর নিরপেক্ষ fallback (বেতন/ভাড়া/বিদ্যুৎ/যানবাহন ও জ্বালানি/আপ্যায়ন/অন্যান্য)।
- **`expenses`**: টাকা `Decimal(14,2)` CHECK `> 0`, কোড `DocumentCounterService` থেকে (`EXP-0001`), `status` active|void। কর্মী নিজে সম্পাদনা/বাতিল করতে পারে না — `ExpenseChangeHandler` দিয়ে মালিকের সরাসরি বদল বা কর্মীর অনুরোধ→অনুমোদন। বাতিলে উল্টো এন্ট্রি লাগে না, কারণ ক্যাশ বই derived বলে `status='active'` ফিল্টারই reversal।
- **ক্যাশ বই কোনো টেবিল নয়**: `GET cash-book` আসল `collections`/`expenses`/`purchases` সারি থেকে `groupBy`/`aggregate`-এ গোনা (active সারি মাত্র, কেনার টাকা শুধু `config.cashMethodKeys`-এর পদ্ধতিতে)। `consistency:check`-এ প্রতি ব্যবসার মোট সরাসরি যোগফল বনাম দিনভিত্তিক যোগফলে মেলানো।
- ছয়টা রিপোর্ট (`reports/sales`, `collections`, `dues`, `stock`, `stock-movements`, `expenses`, `daily-summary`) সব শুধু-পড়া, `report.view`; কোনোটায় কেনা-দাম/লাভ/কমিশন নেই।

### অনুমতি

নতুন: `expense.view`, `expense.edit`, `expense.void`, `expense.category.manage`, `cashbook.view`, `report.view`। `expense.create`-এ manager যোগ (আগে accountant-ই ছিল)। পুরনো ব্যবসায় `PermissionSyncService.grantDefaults` নতুন key-তেই ডিফল্ট বসায়, manager-কে `expense.create` আগে থেকে না থাকা ব্যবসায় মালিককে Settings থেকে নিজে দিতে হবে — আপনাআপনি যাবে না।

### স্বয়ংক্রিয় সিদ্ধান্ত (মালিকের অনুপস্থিতিতে, `docs/plans/step-6.md` অংশ ১১-এ কারণসহ)

সবচেয়ে গুরুত্বপূর্ণ: ক্যাশ বই derived (দ্বিতীয় সত্য নয়); খরচের ধরন আসল টেবিল (FK ও নিষ্ক্রিয়করণের জন্য); বাকির বয়স-ভাগ FIFO, শুধু পাতার ১০ গ্রাহকে; রিপোর্টে সর্বোচ্চ ৪০০ দিনের তারিখ-সীমা; `report.view` নতুন key, `reports.finance.view` (Step 7-এর জন্য সংরক্ষিত) ছোঁয়া হয়নি।

### পারফরম্যান্স মাপ (ক্লাউড কন্টেইনার, PostgreSQL 16, `npm run db:seed:perf:sales` + `db:seed:perf:expenses`)

ডেটা: `perf-sales` ব্যবসা — ২,০০০ গ্রাহক, ১,০০,০০০ অর্ডার/ডেলিভারি/আদায়, ৫০,০০০ খরচ, ~৪০০ দিনের তারিখ-সীমা (সর্বোচ্চ অনুমোদিত)। চালু API-তে, ৩ বার গরম করে ৭ বার মাপা।

| অনুরোধ                                   | median | সর্বোচ্চ |
| --------------------------------------- | ------ | ------ |
| ক্যাশ বই, ৪০০ দিন                        | 42 ms  | 49 ms  |
| বিক্রয় রিপোর্ট, তারিখ ধরে                 | 41 ms  | 47 ms  |
| বিক্রয় রিপোর্ট, গ্রাহক ধরে                 | 47 ms  | 59 ms  |
| বিক্রয় রিপোর্ট, পণ্য ধরে                   | 76 ms  | 81 ms  |
| বিক্রয় রিপোর্ট, ক্যাটাগরি ধরে              | 56 ms  | 101 ms |
| আদায় রিপোর্ট, তারিখ ধরে                  | 32 ms  | 42 ms  |
| আদায় রিপোর্ট, পদ্ধতি ধরে                  | 33 ms  | 48 ms  |
| স্টক-চলন রিপোর্ট, ৪০০ দিন                 | 22 ms  | 28 ms  |
| খরচ রিপোর্ট, ধরন ধরে                     | 19 ms  | 21 ms  |
| খরচ রিপোর্ট, মাস ধরে                     | 17 ms  | 18 ms  |
| বাকির তালিকা (২০০০ গ্রাহক, বয়স-ভাগ FIFO) | 21 ms  | 23 ms  |
| স্টক রিপোর্ট                              | 10 ms  | 12 ms  |
| খরচের তালিকা, পাতা ১                    | 17 ms  | 19 ms  |
| দৈনিক সারাংশ                            | 39 ms  | 51 ms  |
| খরচ সেভ                                 | 19 ms  | 22 ms  |

- সবই লক্ষ্যের (পড়া ২০০ ms, সেভ ৫০০ ms) অনেক নিচে; summary টেবিলের দরকার হয়নি।
- `EXPLAIN (ANALYZE, BUFFERS)`-এ আদায়ের groupBy ক্যাশ-বই covering index থেকে **Index Only Scan**, ০.৬ ms execution — ডিজাইন অনুযায়ী কাজ করছে।
- বিক্রয়-পণ্য/ক্যাটাগরি রিপোর্ট তুলনামূলক ধীর (৭৬-১০১ ms) কারণ `delivery_items` থেকে প্রথমে productId ধরে `groupBy`, তারপর products/categories আলাদা `findMany`; তবু লক্ষ্যের অনেক নিচে, আর তালিকায় `_count` ব্যবহার করা হয়নি।
- `npm run consistency:check` perf ডাটাবেসে সবুজ (ক্যাশ-বইয়ের নতুন পরীক্ষাসহ)।

## ২০২৬-১১-২০: Akij কমিশন scheme, entry ও receipt (Step 7, স্বয়ংক্রিয় মোড) **[আংশিক বাতিল ২০২৬-১১-২৭: scheme, calculatedAmount, আলাদা receipts ও `receivable` আর নেই; নিচের "কমিশন সরল" দেখো।]**

`commission.view`/`commission.manage` আগে থেকেই registry-তে ঘোষিত ছিল (উভয়ই `ownerOnly`); এই step-এ শুধু তার টাকার হিসাব আর CRUD বানানো হলো। BSRM-এর জন্য commission module আলাদা থাকবে; এটা শুধু Akij Cement।

- **কোনো `commission.module.ts` নেই।** `DealershipModule` flat — প্রতিটা sub-folder-এর controller/service সরাসরি `dealership.module.ts`-এর `controllers`/`providers` array-তে, আলাদা `@Module` wrapper নেই কোথাও (purchases, sales, expenses সব একই রকম)। তাই commission-ও একই প্যাটার্নে — নতুন module wrapper বানানো হয়নি।
- **কেন্দ্রীয় `error-codes.ts` রেপোতে নেই।** কোড inline string literal হিসেবে প্রতিটা `badRequest`/`notFoundError` call-এ, convention অনুযায়ী।
- **তারিখ কলাম `DateTime @db.Date`**, `String` নয় — `Purchase.purchaseDate`-এর মতোই, `toDbDate`/`fromDbDate` দিয়ে রূপান্তর।
- **`calculateCommission()`-এ 2-দশমিক রাউন্ডিং যোগ করা হলো** (`toDecimalPlaces(2, ROUND_HALF_UP)`), যদিও uploaded spec-এ উল্লেখ ছিল না — `Decimal(14,2)` কলামের সাথে মেলাতে, আর `purchases.service.ts`-এর `lineTotalOf`-এর মতো একই রাউন্ডিং নিয়ম। সব উদাহরণের মান ঠিক থাকায় কোনো টেস্ট বদলায়নি।
- **তারিখ ভ্যালিডেশনে ব্যবসার timezone** (`DealershipContext.config().timezone`) ব্যবহার হলো, হার্ডকোড `Asia/Dhaka` নয় — CLAUDE.md-এর "ব্যবসার তারিখ সবসময় ব্যবসার সময়-অঞ্চলে" নিয়ম মানতে।
- **suggestion endpoint** `Purchase.totalQuantity` সরাসরি aggregate করে (`status: 'active'`, `purchaseDate` range) — `PurchaseItem` জয়েনের দরকার নেই; এই schema-এ voiding `status` ফিল্ডে (isVoid বুলিয়ান নয়)।
- **Approval workflow (change-requests) ব্যবহার হয়নি** — `commission.manage` নিজেই owner-only, তাই সরাসরি PATCH নিরাপদ, `purchase.edit`-এর মতো staff-reachable পারমিশন নয়।
- **টেস্ট split**: pure function-এর জন্য `commission.helpers.spec.ts` (vitest unit, `src/` এর ভেতরে, `business-time.spec.ts`-এর প্যাটার্নে); service/API behavior-এর জন্য `test/commission.e2e-spec.ts` (`createTestApp`/`TestData` দিয়ে), আলাদা `commission.service.spec.ts` নয় — এই repo-তে dealership service-এর জন্য কোনো isolated unit test নেই, সব e2e।
- `test/helpers.ts`-এর `TestData.cleanup()`-এ `commission_receipts`/`commission_entries`/`commission_schemes` টেবিল যোগ করা হলো (FK অনুসারে receipts আগে, schemes পরে), যেহেতু এটা সব dealership e2e টেস্টের জন্য শেয়ার্ড helper।

## ২০২৬-১১-২০: Accounts module — business-level general ledger

নতুন `BusinessLedgerEntry` টেবিল ও `BusinessLedgerService` (একমাত্র create/void পথ, `CustomerAccounts`-এর প্যাটার্নে) যোগ হলো। Collection/Expense/Purchase/CommissionReceipt-এর create ও void একই transaction-এ এখন এই ledger-এও লেখে।

- **`status` কলাম দিয়ে void, trigger-ভিত্তিক append-only নয়।** `CustomerLedgerEntry`/`StockMovement`-এর মতো true append-only trigger (শুধু INSERT, কোনো UPDATE না) নেয়নি, কারণ task-এর schema স্পেসিফিকেশনেই `status: 'active'|'void'` কলাম চাওয়া হয়েছিল (Expense/Collection/Purchase-এর প্যাটার্নে, যেখানে void = status flip, নতুন উল্টো এন্ট্রি নয়)। `voidByReference()` তাই `updateMany` করে, নতুন row লেখে না।
- **`totalDue`/`totalAdvance` নেট নয়, পৃথক sum।** `ReportsService.dues()`-এর মতো সব গ্রাহকের `currentBalance` নেট করে তারপর ভাগ করলে ভুল হয় (এক গ্রাহকের advance আরেকজনের due-কে চাপা দিয়ে ফেলে) — task-স্পেক অনুযায়ী `totalDue` = `currentBalance > 0`-দের sum, `totalAdvance` = `currentBalance < 0`-দের sum, আলাদা `aggregate` কলে। e2e টেস্টেই এই বাগ ধরা পড়েছিল (প্রথমে ভুলে নেট-ভিত্তিক কোড লেখা হয়েছিল)।
- **`Idempotency-Key` বাধ্যতামূলক** (`accounts/entries`, `accounts/payments`) — বাকি সব POST-এ এটা ঐচ্ছিক। নতুন `requiredIdempotencyKeyOf()` যোগ হলো `src/core/common/idempotency.ts`-এ (code: `IDEMPOTENCY_KEY_REQUIRED`), যেহেতু বিদ্যমান `idempotencyKeyOf()` optional-ই থাকে এবং অন্য কোথাও পুনর্ব্যবহারযোগ্য।
- **Purchase-এর `method`**: DTO-তে `paymentMethod` নেই (schema default সবসময় `'cash'`), তাই purchase-এর auto-entry সেই row-এর আসল `paymentMethod` কলাম থেকে পড়ে, DTO থেকে নয়।
- **CommissionReceipt-এর auto-entry**-এর জন্য `createReceipt()`-কে এখন `db.$transaction`-এ ঢোকানো হলো (আগে ছিল না) আর কন্ট্রোলারে `@CurrentAuth()` যুক্ত হলো (`createdBy`-র জন্য actor প্রয়োজন ছিল, আগে কোনো actor parameter-ই ছিল না)। `method` সবসময় `null` (এই মডেলে কোনো payment-method কলাম নেই)।
- **হাতে দেওয়া entry-র `method` ভ্যালিডেশন** `config.collectionMethods`-এর বিপরীতে (কোনো আলাদা "ledger methods" তালিকা নেই, এক্সপেন্স-এর মতো `collectionMethods` fallback নিয়ম অনুসরণ করা হলো)।
- **docs/API.md পুনঃক্রমায়ন**: নতুন `## ১৪. হিসাব (Accounts)` আগের `১৪` (ত্রুটির রূপ ও কোড) আর `১৫` (রোল ও অনুমতি)-কে `১৫`/`১৬`-এ ঠেলে দিয়েছে; সূচি ও ভেতরের cross-reference ("অংশ ১৪/১৬") হালনাগাদ হয়েছে।

## ২০২৬-১১-২১: Render production স্টার্ট-আপ স্ক্রিপ্ট

Neon-এ কোনো table না থাকার মূল কারণ: Render-এর Start Command-এ migration চালানোর কোনো ধাপই যুক্ত ছিল না (এটা মালিকের বর্তমান Render dashboard-এর সেটিং, রেপোর কোনো ফাইলে ছিল না) — `prisma migrate deploy` স্থানীয়ভাবে খালি ডাটাবেসে পরীক্षা করে দেখা গেছে সব ১১টা migration ঠিকমতো চলে।

- **`prisma/setup.mjs`** যোগ হলো: `prisma migrate deploy` → (ADMIN_EMAIL/ADMIN_PHONE + ADMIN_PASSWORD সেট থাকলে) `admin-create.mjs` চালায় (আগে থেকে থাকলে নিজেই skip করে) → `node dist/main.js`। migration ব্যর্থ হলে প্রসেস বন্ধ হয়ে যায়; admin env ভ্যারিয়েবল না থাকলে বা admin তৈরিতে সমস্যা হলে শুধু লগ করে server তবু চালু হয় (health check যেন বন্ধ না হয়)।
- `package.json`-এ `start:render` script (`node prisma/setup.mjs`) যোগ হলো — মালিক Render dashboard-এ Start Command `node prisma/setup.mjs` বসাবেন।
- Server-কে `child_process.spawn` দিয়ে চালানো হলো (exec নয়, কারণ ESM-এ `exec*` নেই) আর SIGTERM/SIGINT forward করা হয় যাতে Render-এর graceful shutdown ঠিকমতো কাজ করে।

## ২০২৬-১১-২১ (২): Render-এ এখনও table তৈরি না হওয়া — `prisma` ভুল dependency গ্রুপে ছিল

আগের `prisma/setup.mjs`-এ migration ধাপ থাকলেও Render-এ এখনও কোনো table তৈরি হচ্ছিল না। কারণ: `prisma` CLI প্যাকেজটা `devDependencies`-এ ছিল, আর Render-এর production install (`NODE_ENV=production`) devDependencies বাদ দেয়। ফলে `npx prisma migrate deploy` চালানোর সময় local prisma না পেয়ে npx নিজে থেকে নেটওয়ার্ক থেকে অন্য (সম্ভবত ভিন্ন/RC) ভার্সন নামানোর চেষ্টা করত বা ব্যর্থ হতো — কোনোভাবেই নির্ভরযোগ্যভাবে migration চলছিল না, অথচ server তারপরও চালু হয়ে যাচ্ছিল (health check সবুজ দেখাচ্ছিল, কিন্তু table ছাড়া)।

- **`prisma`-কে `devDependencies` থেকে `dependencies`-এ সরানো হলো** (version অপরিবর্তিত, `7.10.1`) — এখন production install-এও এটা থাকবে।
- **`setup.mjs`-এ শুরুতেই verbose logging** যোগ হলো: node version, cwd, `NODE_ENV`, `DATABASE_URL`/`DIRECT_URL` সেট আছে কিনা (মাস্কড হোস্ট+পাথ, কখনো পুরো connection string নয়), local prisma CLI (`node_modules/.bin/prisma`) ও `dist/main.js` আছে কিনা — Render log-এ ঠিক কোন ধাপে সমস্যা তা সহজে বোঝা যাবে।
- **`DATABASE_URL`/`DIRECT_URL` দুটোই না থাকলে** বা **local prisma CLI না পাওয়া গেলে** migration চালানোর আগেই স্পষ্ট error দিয়ে `exit(1)` — আগে এই checkগুলো ছিল না, ব্যর্থতা prisma-র নিজের (কম স্পষ্ট) error-এর উপর নির্ভর করত।
- **`npx prisma` → `npx --no-install prisma`**: local prisma না থাকলে npx যেন কখনো নেটওয়ার্ক থেকে অন্য ভার্সন না নামায় (উপরের dependency-গ্রুপ পরিবর্তনের পরেও একটা নিরাপত্তা-জাল হিসেবে)।

## ২০২৬-১১-২১ (৩): `roles` টেবিল খালি থাকলে login ভেঙে যাওয়া — `setup.mjs`-এ seed ধাপ যোগ

ডাটাবেস `TRUNCATE` হওয়ার পর `roles`, `permissions`, `role_permissions` খালি হয়ে গিয়েছিল। `admin:create` শুধু `users` টেবিল দেখে, তাই admin ইউজার থাকায় skip করেছিল — কিন্তু `roles` খালি থাকায় `AccessResolverService`-এর `role.findUniqueOrThrow({ key: 'owner' })` প্রতিটা access check-এ ব্যর্থ হচ্ছিল। মূল কারণ: `prisma/setup.mjs` (production boot) কখনো `prisma/seed.mjs` চালাত না, যেটাই একমাত্র জায়গা যেখানে default role সারি (`owner`/`manager`/`accountant`/`salesman`) বসে।

- **`prisma/setup.mjs`-এ নতুন ধাপ**: `prisma migrate deploy`-এর পরে, admin তৈরির আগে `node prisma/seed.mjs` চালানো হয় (migration-এর মতোই ব্যর্থ হলে `exit(1)`)। `seed.mjs` সম্পূর্ণ idempotent (`ON CONFLICT ... DO NOTHING`), তাই প্রতিটা deploy-এ চালানো নিরাপদ, আগের ডেটা অক্ষত থাকে।
- আলাদা `seed-roles.mjs` বা `permissions`/`role_permissions`-এ হাতে insert করা হয়নি: `PermissionSyncService` (`OnApplicationBootstrap`) ইতিমধ্যে অ্যাপ চালুর প্রতিবার in-code permission registry থেকে `permissions` সিঙ্ক করে আর default role-permission grant করে — কিন্তু তা `Role` সারি আগে থেকে থাকলেই কাজ করে। `roles` সিডেড হলে এই সার্ভিস নিজেই `permissions` ও `role_permissions` সঠিকভাবে পুনর্গঠন করে; আলাদাভাবে এই দুটো টেবিলে ডেটা বসালে কোডের registry-র বাইরে দ্বিতীয় উৎস তৈরি হতো, যা architecture-এর নিয়মের বিরুদ্ধে।
- স্থানীয়ভাবে যাচাই: `roles, permissions, role_permissions` truncate করে `node prisma/seed.mjs` চালিয়ে `roles` ফিরে আসা, তারপর অ্যাপ চালু করে `permissions` (৫৬) ও `role_permissions` (৪৮) স্বয়ংক্রিয়ভাবে ফিরে আসা, আর `/api/v1/health` ঠিকমতো 200 দেওয়া নিশ্চিত হয়েছে।

## ২০২৬-১১-২২: `reports/*`, `accounts/summary`, `accounts/ledger`, `cash-book`-এর ৪০০ দিনের range cap সরানো — lifetime total

মালিকের অভিযোগ: frontend-এ Sales/Collections/Expenses-এর "Total" KPI কার্ড lifetime total না দেখিয়ে শুধু গত ৩৯৯ দিনের হিসাব দেখাত, আর Accounts Ledger/Cash Book পেজে lifetime range চাইলে `RANGE_TOO_LARGE` দিয়ে আটকে যেত। কারণ `resolveDateRange()` (`src/modules/dealership/business-dates.ts`) প্রতি request-এ সর্বোচ্চ `MAX_RANGE_DAYS = 400` দিনের span অনুমোদন করত (`RANGE_TOO_LARGE`)।

- **`MAX_RANGE_DAYS` আর এর cap-চেক সম্পূর্ণ সরানো হলো** `resolveDateRange()` থেকে; এখন caller lifetime পর্যন্ত কোনো প্রস্থের `from`/`to` চাইতে পারে। `FROM_INVALID`/`TO_INVALID` validation (আসল date, `to >= from`) অপরিবর্তিত।
- নতুন কোনো সীমিত `/totals` endpoint বানানো হয়নি — সরাসরি cap সরানোই যথেষ্ট হয়েছে, কারণ প্রতিটা consumer-এর list/group-by আগে থেকেই `PAGE_SIZE`-এ paginate হয় (তাই প্রতি পাতার খরচ range-এর প্রস্থের উপর নির্ভর করে না)।
- **tradeoff**: `cash-book.service.ts`-এর `read()` আগে থেকেই `from`-এর আগের সব row sum করে opening balance বানায় (প্রতি request-এ lifetime-cost ছিলই, cap সত্ত্বেও) — তাই cap সরানোয় এই endpoint-এর জটিলতার শ্রেণি বদলায়নি। `reports/*`-এর groupBy-ভিত্তিক query-গুলো range-এর প্রতিটা সক্রিয় দিনে একটা করে group রিটার্ন করে (বছরে সর্বোচ্চ ~365টা), lifetime-এও এটা নিরাপদ মাত্রায় থাকে।
- `RANGE_TOO_LARGE` error code বাতিল (`docs/API.md`, তিনটা e2e spec) — এটা শুধু এই cap থেকেই ছোঁড়া হতো।
- `entryDate`/`collectionDate`/`expenseDate`/`purchaseDate`/`deliveryDate`-এ `businessId`-সহ composite index আগে থেকেই আছে (`prisma/schema.prisma`-এ `@@index([businessId, ...Date(sort: Desc), ...])`), তাই lifetime-wide scan-ও index-ব্যাকড থাকে — নতুন migration লাগেনি।
- **`GET purchases/summary?from=&to=` যোগ হলো** (frontend-এর KPI কার্ডের জন্য) `purchases` controller-এ, `reports/*`-এ নয় — `reports/*`-এর কোনো endpoint কখনো কেনা-দাম বহন করে না (ডকুমেন্টেড invariant, অংশ ৯), আর KPI কার্ডের "Total Purchase Amount" সরাসরি কেনা-দামের যোগফল। তাই `purchases` module-এর নিজের অনুমতি-মডেল পুনর্ব্যবহার করা হয়েছে: `purchase.view` দিয়ে endpoint, আর `totalAmount` ঘর `@VisibleWith('product.cost.view')` দিয়ে field-level gated — ঠিক যেমন `PurchaseListItemResponse.totalAmount` আগে থেকেই।

## ২০২৬-১১-২৩: `reports/sales?groupBy=customer` এ `sort=` যোগ — "কোন গ্রাহক সবচেয়ে বেশি বস্তা কিনেছে"

Frontend dashboard-এর "Top 5 Customers" widget-এর জন্য গ্রাহক-ভিত্তিক বিক্রয় র‍্যাঙ্কিং লাগে, বস্তার পরিমাণ (টাকার অঙ্ক নয়) অনুযায়ী সাজানো, এবং মিশ্র-একক ডেলিভারিতে একক না মিলিয়ে ভুল যোগফল না হয়ে।

- **নতুন `sort` query param** (`amount` ডিফল্ট, `quantity` নতুন), শুধু `groupBy=customer`-এ পড়া হয়। `sort=amount` (ডিফল্ট) **অপরিবর্তিত**: আগের মতো delivery-header level (`delivery.totalQuantity`/`totalAmount`, সব একক একসাথে) — বিদ্যমান e2e assertion (`byCustomer.totalAmount === byDate.totalAmount`) অক্ষত।
- **`sort=quantity`** একটা আলাদা কোড-পথ: `deliveryItem`-ভিত্তিক, ব্যবসার নিজের `config.defaultUnitKey`-এর (`GET product-units`-এর `defaultUnitKey`, Akij-এ `"bag"`) লাইন-আইটেমে ফিল্টার করে, তারপর delivery→customer ম্যাপিং করে গ্রাহক-ভিত্তিক যোগফল বানায়। **কোড-এ `'bag'` স্ট্রিং হার্ডকোড করা হয়নি** — `defaultUnitKey` ব্যবহার করা হয়েছে, যাতে অন্য একক-ভিত্তিক dealership ব্যবসাতেও (যেমন `ton`) এটা সঠিকভাবে কাজ করে (architecture rule: `src/modules/dealership` কোনো নির্দিষ্ট ব্যবসার নাম/একক-এ বাঁধা থাকবে না)।
- `sort=quantity`-তে `totalQuantity`/`totalAmount`-ও একই ফিল্টার করা deliveryItem-যোগফল থেকে (যাতে `items[]`-এর যোগফল আর ঘোষিত total মিলে যায়), `sort=amount`-এর মতো `totalsOfDeliveries()` (সব একক) থেকে নয়।
- `status: 'active'` ফিল্টার (বাতিল/void ডেলিভারি ও লাইন বাদ) দুই পথেই অক্ষত — নতুন কিছু যোগ করা হয়নি, শুধু বিদ্যমান ফিল্টার নতুন কোড-পথে বজায় রাখা হয়েছে।
- নতুন e2e test (`test/reports.e2e-spec.ts`): দুই-একক ব্যবসা (bag + ton) বানিয়ে প্রমাণ করা হয়েছে যে ton-লাইন `sort=quantity`-র quantity ও amount দুটো থেকেই বাদ পড়ে, অথচ `sort=amount`-এ (ডিফল্ট) সেটা গোনা হয়।

## ২০২৬-১১-২৬ — Dashboard read endpoints (cashbook, monthly series, commission series)

- `GET dashboard/cashbook`: খাতা (`business_ledger_entries`) থেকে সরাসরি; নগদ/ব্যাংক/পদ্ধতিহীন তিনটা আলাদা বালতি, যাতে তিনটার যোগফল পুরো খাতার সমান থাকে। পদ্ধতিহীন সারি (কমিশন রসিদ) কখনো নগদ বা ব্যাংকে যোগ হয় না। বিদ্যমান `cash-book` endpoint অপরিবর্তিত (সেটা শুধু আদায়/খরচ/নগদ কেনা গোনে)।
- `GET dashboard/monthly-series`: বছরের প্রতিটা তারিখের জন্য একটা `GROUP BY` (সর্বোচ্চ ৩৬৬ সারি), মাসে ভাগ JavaScript-এ `Decimal`-এ। কেনার টাকা `@VisibleWith('product.cost.view')` দিয়ে সার্ভারে লুকানো।
- `GET dashboard/commission-series`: owner-only (`commission.view`)। হিসাব হওয়া কমিশন এন্ট্রির `fromDate`-এর মাসে, পাওয়া কমিশন রসিদের `receivedDate`-এর মাসে; আলাদা রাখা, মেশানো হয় না। `receivable` = সব সময়ের হিসাব হওয়া − পাওয়া। **[আংশিক বাতিল ২০২৬-১১-২৭: scheme, calculatedAmount, আলাদা receipts ও `receivable` আর নেই; নিচের "কমিশন সরল" দেখো।]**
- স্কিমা বা বিদ্যমান কোনো হিসাব বদলানো হয়নি; অনুমতি নতুন নেই (বিদ্যমান `cashbook.view`, `report.view`, `commission.view` ব্যবহৃত)।
- স্থানীয় যাচাই PostgreSQL 16 দিয়ে (CI-তে 18); সব migration প্রয়োগ, `db:check` কোনো পার্থক্য দেখায়নি।

## ২০২৬-১১-২৭ — কেনা সংশোধনে general ledger হালনাগাদ (বাগ সংশোধন)

- **বাগ**: `PurchaseChangeHandler.applyEdit` কখনো `business_ledger_entries` ছুঁত না, আর `BusinessLedgerService`-এ কোনো update পথও ছিল না (শুধু `append` ও `voidByReference`)। ফলে ৫৭,০০০ টাকার কেনা সংশোধন করে ৫০,৮৫০ করলেও Accounts-এ ৫৭,০০০-ই থাকত। ক্যাশ বই ঠিক ছিল (সে কেনার সারি সরাসরি গোনে), তাই দুটোর মধ্যে অমিল হতো — এই অমিলই ছিল লক্ষণ।
- **সমাধান**: `BusinessLedgerService.restateByReference()` — সক্রিয় সারিটার `amount` (এবং তারিখ বদলালে `entryDate`) একই জায়গায় হালনাগাদ করে। নতুন সারি নয়, কারণ এন্ট্রিটা একটা দলিলেরই প্রতিচ্ছবি; সংশোধন নতুন টাকার চলাচল নয়। সক্রিয় সারি না থাকলে (ledger চালুর আগের কেনা) একটা append হয়।
- **`entryDate`-ও বদলায়** কেনার তারিখ বদলালে, যাতে মাস-ভিত্তিক হিসাব (`accounts/summary?from=&to=`) কেনার নিজের মাসেই গোনে। এটা `monthly_purchase_counters`-এর বিদ্যমান আচরণের সাথে মেলে, যা বাতিলেও কেনার মূল মাস থেকেই বাদ দেয়।
- **বাতিল অপরিবর্তিত**: `applyVoid` আগের মতোই `voidByReference` ডাকে — সেটা ঠিকই ছিল; টেস্ট দিয়ে পিন করা হয়েছে যাতে ভবিষ্যতে ভাঙলে ধরা পড়ে।
- `State`-এ `paymentMethod` যোগ হয়েছে শুধু এই কারণে: সক্রিয় সারি না থাকলে append করতে `method` লাগে (create-এর মতোই `purchase.paymentMethod`)।
- টেস্টে আগে ব্যর্থ হওয়া যাচাই করা হয়েছে: fix ছাড়া তিনটাই ফেল করে (৫৭,০০০ ≠ ৫০,৮৫০; তারিখ পুরনো; ১০,০০০ ≠ ৯,০০০), fix-সহ পাস।

## ২০২৬-১১-২৭ — মজুদের চলমান গড় ক্রয়মূল্য (moving weighted average) ও নিট লাভ

- **দুটো আলাদা ভাগ**: `products.costed_quantity`/`costed_value` (দাম জানা) আর `uncosted_quantity` (দাম ছাড়া ঢোকা, যেমন স্টক সমন্বয়ে পাওয়া বস্তা)। পরের কেনা কখনো আগের দাম-ছাড়া বস্তার দাম বসায় না — মালিকের স্পষ্ট নির্দেশ। গড় কখনো **জমা রাখা হয় না**, সবসময় `costed_value ÷ costed_quantity` — তাই গোল করা গড় আসল টাকা থেকে সরতে পারে না।
- **বের হওয়ার ক্রম: আগে দামসহ, পরে দাম ছাড়া।** এতে স্বাভাবিক বেচাকেনার খরচ সবসময় সঠিক থাকে আর অজানাটা লেজে আটকে থাকে; উল্টোটা করলে প্রতিটা আগের ডেলিভারির খরচে একটা অজানা-দামের বস্তা মিশে যেত। দাম ছাড়া অংশ ডেলিভারি লাইনে `uncosted_quantity`-তে আলাদা লেখা থাকে, `cost_amount`-এ শূন্য ধরে নয় (কোনো দাম বানানো হয় না)।
- **হিসাবের ক্রম = ব্যবসার তারিখ, তারপর `stock_movements.seq`** (নতুন BIGSERIAL কলাম, পুরনো সারি `(created_at, id)` ক্রমে ভরা)। `purchase`/`delivery` movement-এর তারিখ তার **মূল দলিল থেকে** পড়া হয়, movement-এর নিজের `movement_date` থেকে নয় — তারিখ সংশোধন হলে movement-এর তারিখ পুরনো থেকে যায় আর append-only trigger-এর কারণে কখনো ঠিক করা যায় না। এতে rev-4-এর entry-order সমস্যাও মিটে গেছে: ১ জানুয়ারির কেনা ১০ জানুয়ারি টাইপ করলেও ৫ জানুয়ারির ডেলিভারির আগেই গোনা হয়।
- **ব্যবসার তারিখের ক্রমে স্টক ঋণাত্মক হলে কাজ আটকে যায়** (409 `BACKDATED_STOCK_NEGATIVE`, `details`-এ তারিখ ও ঘাটতি)। entry-order-এ লুকিয়ে থাকা এই অসঙ্গতি চুপচাপ মেনে না নিয়ে জানানো হয়। পুরনো ডেটায় এমন থাকলে backfill-এর dry-run তালিকা দেয়।
- **কেনা বাতিল বা পরিমাণ কমা = রসিদ উল্টানো**, গড়ে নয় — বস্তা যে দামে ঢুকেছিল সেই দামেই বের হয় (`applyReceiptReversal`)। টেস্টে ধরা পড়েছিল: গড়ে বের করলে ১০০@৫০০ + ১০০@৭০০ থেকে দ্বিতীয়টা বাতিলের পর গড় ৫০০ না হয়ে ৬০০ থেকে যাচ্ছিল।
- **ডেলিভারি বাতিল/কমায় ফেরত** লাইনের জমা `unit_cost`-এ, আজকের গড়ে নয় — তাই যা বেরিয়েছিল ঠিক তা-ই ফেরে, গড় অটুট থাকে।
- **সংশোধন**: পুরনো ডেলিভারির জমা খরচ কখনো আবার লেখা হয় না। পুরো ইতিহাস replay করে পার্থক্য `inventory_cost_corrections`-এ আজকের তারিখে বসে (`effective_date`-ও রাখা হয়, ভবিষ্যতে চাইলে restated রিপোর্ট বানানোর জন্য)। ফলে বন্ধ মাসের রিপোর্ট বদলায় না। বাস্তবে সংশোধন তৈরি হয় **দাম বদল** আর **তারিখ বদলে** — ঠিক সেই দুই ক্ষেত্রে যেখানে ledger-এ কোনো চিহ্ন পড়ে না। আজকের তারিখে বসা বাতিল আগের ডেলিভারির খরচ বদলায় না, তাই সেখানে কোনো সংশোধন সারি লেখা হয় না (শূন্য সারি CHECK-এও নিষেধ)।
- **নির্ভুলতা**: ভেতরে `Decimal(20,6)`/`(18,6)`, কোনো ধাপে ২ দশমিকে গোল করা হয় না — শুধু API-তে। `costAmount = value × qty ÷ quantity` একটাই ভাগ; দামসহ ভাগ শূন্য হলে অবশিষ্ট মূল্য শূন্য করে `rounding_residual` হিসেবে লেখা হয়, যাতে drift লুকিয়ে না থাকে।
- **নিট লাভ = বিক্রয় − বিক্রিত পণ্যের ক্রয়মূল্য − খরচ + পাওয়া কমিশন** (মালিকের অনুমোদিত সূত্র)। কেনার পুরো টাকা বাদ যায় না — অবিক্রীত স্টক সম্পদ। আদায় ও বাকি শুধু দেখানোর জন্য, সূত্রে নেই।
- **`profit.view` (owner-only)** দিয়ে `cogs`, `netProfit`, `totalPurchase`, `currentStockValue` ও `uncosted*` লুকানো — ম্যানেজার বাকি সারসংক্ষেপ দেখেন।
- **backfill আলাদা কমান্ড**, migration-এ নয়: `npm run inventory:cost-backfill -- --dry-run | --commit`। migration শুধু খালি ঘর যোগ করে, তাই deploy কখনো অর্ধেক-হিসাব করা বই রেখে যেতে পারে না। কমান্ডটা Nest-এর app context দিয়ে **একই `InventoryCostingService`** ব্যবহার করে, তাই backfill আর live হিসাবের মধ্যে পার্থক্য হওয়া অসম্ভব — যাচাই করা হয়েছে: live-হিসাব করা মান মুছে backfill চালানোর পর হুবহু একই মান ফিরে এসেছে (৪৮,০৬১.৫৩৮৪৬২ ও ৬০০.৭৬৯২৩১/৩০,০৩৮.৪৬১৫৩৮)।
- `consistency-check.mjs`-এ নতুন যাচাই: দামসহ + দাম-ছাড়া = `current_stock`, আর পরিমাণ ও মূল্য একসাথে শূন্য।
- **কমিশন সরল (২০২৬-১১-২৭, মালিকের ক্লায়েন্টের চাওয়ায়):** scheme (`rateBase`, `targetQty`, `bonusRate`), target, `calculatedAmount`/pending ও আলাদা receipts বাতিল। এখন `commission-entries` = পাওয়া টাকা + তারিখ + কারণ (বাধ্যতামূলক free-text `note`); কোনো হিসাব নেই। `commission_receipts` টেবিলই নতুন entry টেবিল (id বদলায়নি, তাই খাতার `reference_id` অক্ষত); migration `20261127120000_commission_simple` `commission_entries`/`commission_schemes` মোছে, `entry_id`/`reference` ঘর বাদ দেয়, আর যেসব receipt-এ note ছিল না তাতে পুরনো entry-র note (বা reference) বসায়। **পাওয়া টাকার কোনো সারি মোছা হয়নি**; শুধু "অর্জিত/হিসাব করা" সংখ্যা (যা কোনো টাকার লেনদেন ছিল না) বাদ গেল। PATCH-এ খাতার সারিও `restateByReference` দিয়ে ঠিক হয়, নইলে নিট মুনাফা পুরনো সংখ্যায় থেকে যেত। নিট মুনাফার সূত্র অপরিবর্তিত।
- **`purchase-counters` রাখা হলো (২০২৬-১১-২৭):** frontend আর ব্যবহার করে না, কিন্তু endpoint ও `PeriodCounterService`-এর কেনার কাউন্টার কেনার transaction-এর ভেতরে; সরালে কেনার কোড ও টেস্ট ছুঁতে হয়, লাভ নেই। পরে আলাদা কাজে সরানো যাবে।
- `GET dashboard/kpis`: ড্যাশবোর্ড KPI কার্ডের চার সংখ্যা (আদায়, বিক্রয়, বিক্রির বস্তা, কেনার বস্তা) এক কলে, চলতি ও তুলনার সময় একসাথে (`prevFrom`/`prevTo`), যাতে ফ্রন্টএন্ডের ১২টা রিপোর্ট কল ২টায় নামে। প্রতিটা সংখ্যা একটা indexed aggregate (আগের রিপোর্টের মতোই), কোনো নতুন টেবিল বা হিসাবের নিয়ম নেই; `purchaseQuantity` `purchase.view` ছাড়া লুকানো।

## ২০২৬-১১-২৭ — মজুদের খরচ: চলমান গড় থেকে FIFO ক্রয়-ব্যাচ (মালিকের নির্দেশে, অনুমোদিত নকশা)

**কেন:** মালিক প্রতিটা কেনার ব্যাচ ধরে লাভ-ক্ষতি দেখতে চান (১০০ বস্তা ৫৭০ আর ১০০ বস্তা ৫৮০ আলাদা থাকবে)। চলমান গড় দাম মিশিয়ে ফেলত, তাই এই তথ্য ফেরানো যেত না। আগের সিদ্ধান্ত (চলমান গড়, ২০২৬-১১-২৭ সকাল) এই সিদ্ধান্তে বদলাল; কোনো পদ্ধতি মিশিয়ে চলে না — সব ডেলিভারি, সংশোধন ও রিপোর্ট FIFO।

- **ব্যাচ:** প্রতিটা কেনার লাইন এক `inventory_batches` সারি; দাম কখনো মেশে না। দাম-ছাড়া (পাওয়া) বস্তা `unit_cost = null` ব্যাচ — শূন্য নয়, অজানা। migration-এর আগের স্টক ব্যাচহীন (অজানা-দাম, সবচেয়ে পুরনো বলে আগে বেরোয়)।
- **ডেলিভারি** পুরনো ব্যাচ থেকে নেয়; কোন ব্যাচ থেকে কত বস্তা, কত খরচ ও বিক্রয়মূল্যের কত ভাগ `delivery_item_allocations`-এ (শুধু-যোগ-হয়)। দাম-অজানা বস্তা স্টক থাকলে ডেলিভারি হয়, কিন্তু সেই অংশ `costKnown = false`, লাইনে `uncostedQuantity`, আর সারসংক্ষেপে `costComplete = false` — কখনো শূন্য-দামে নয়।
- **রেকর্ডের শ্রেণি (এগুলো একে অপরের বিরোধী নয়):** (১) _মূল ঘটনা, অপরিবর্তনীয়:_ কেনার লাইন যেমন এন্ট্রি হয়েছিল, ব্যাচের `original_*` (trigger), ডেলিভারি লাইনের জমা খরচ (`unit_cost`/`cost_amount`/`uncosted_quantity`), `kind = original/reversal` allocation। (২) _চলতি অবস্থা, যাচাইযোগ্য:_ ব্যাচের `remaining_quantity` ও চলতি মান, পণ্যের pool — `consistency:check` প্রমাণ করে। (৩) _পরবর্তী হিসাবের সমন্বয়, শুধু-যোগ-হয়:_ `inventory_cost_corrections`, `kind = adjustment` allocation, `inventory_batch_events`, সংশোধনের দিনের তারিখে।
- **অপরিবর্তনীয় নিয়ম:** ১) লাইনের জমা খরচ = তার original ও reversal allocation-এর যোগফল (`cost_source` `live`/`backfill` লাইনে)। ২) মোট cogs = জমা খরচ + সংশোধন = পুরো ইতিহাসের FIFO-হিসাব। ৩) এক মাসের cogs = সেই মাসে ডেলিভারি হওয়া লাইনের জমা খরচ + সেই মাসে বসা সংশোধন; বন্ধ মাস বদলায় না। ৪) ব্যাচের বাকি = এসেছে − allocation (চিহ্নসহ) + অন্য বের-হওয়া ঘটনা। ৫) শুরুর মূল্য + কেনা − cogs ± সমন্বয় = শেষ মূল্য। ৬) লাইনের বিক্রয়মূল্য ব্যাচগুলোর মধ্যে বস্তার অনুপাতে ভাগ, যোগফল ঠিক লাইনের মোট; বিক্রয়মূল্য ক্রয়মূল্য থেকে নয়।
- **পুরনো কেনা সংশোধন/বাতিল, পুরনো তারিখের কেনা বা ডেলিভারি, ডেলিভারির তারিখ বদল:** কোনো মূল সারি ছোঁয়া হয় না। তারিখের ক্রমে ইতিহাস আবার FIFO-তে চলে; ব্যাচের চলতি মান ও বাকি বদলায় (মূল মান নয়, ঘটনা `inventory_batch_events`-এ), আর ডেলিভারি লাইনের আগের allocation-এর সঙ্গে পার্থক্য যোগ হওয়া `adjustment` allocation ও এক `inventory_cost_corrections` সারি হয়ে আজকের তারিখে বসে। স্টক ঋণাত্মক হলে 409 `BACKDATED_STOCK_NEGATIVE`। `stock_value_delta` = সংশোধনে cogs থেকে স্টকে (বা উল্টো) সরে যাওয়া টাকা (`cogs_delta`-এর উল্টো), রসিদের সরাসরি বদলের বাইরে।
- **আগের কোড-ত্রুটি যা এই কাজে ধরা পড়ল ও ঠিক হলো:** (ক) আগের চলমান-গড় কোডে ব্যাচ/pool-হীন পুরনো পণ্যের বেশি বস্তা ডেলিভারি দিলে `uncosted` pool ঋণাত্মক হয়ে CHECK ভেঙে 500 আসত (DB-তে পুনরুৎপাদিত)। এখন ব্যাচহীন বস্তা সরাসরি অজানা-দামের পুলে ধরা হয়। (খ) `inventory_cost_corrections.cogs_delta` "ইতিহাসের হিসাব − শুধু জমা খরচ" ধরত, তাই দ্বিতীয় সংশোধনে প্রথমটার পার্থক্য আবার বসত। এখন প্রতিবার শুধু নিজের পার্থক্য (পরীক্ষায় ২,৪০০ তারপর ৮০০)।
- **ড্যাশবোর্ড `cogs = ৳0` নিয়ে প্রমাণিত/অপ্রমাণিত:** লোকাল DB-তে নতুন কেনা → ডেলিভারির প্রবাহে খরচ ঠিক বসে (৫০ বস্তা × ৫৭০ = ২৮,৫০০; পরীক্ষিত)। তাই চলমান কোডের বিরুদ্ধে "নতুন মাল তবু ০" পুনরুৎপাদিত হয়নি। কোড বা মাইগ্রেশন-অবস্থার দিক থেকে সম্ভাব্য কারণ: ডেলিভারিগুলো খরচ-ব্যবস্থা (`20261127015133`) চালুর আগে বা তা ছাড়া হওয়া (সেই লাইনে `cost_amount` NULL, যোগফলে ০), অথবা চলমান API/DB এই কোড বা migration-এ নেই। আসল DB না দেখে নিশ্চিত করা যায়নি — মালিকের জন্য read-only SQL রিপোর্টে।
- **পুরনো ডেটার ব্যাকফিল:** `npm run inventory:fifo-backfill` ডিফল্ট dry-run; `--commit` শুধু সদ্য-পড়া রিপোর্টের `--fingerprint`-সহ; idempotent, প্রতি পণ্য আলাদা transaction, run id-সহ, `--rollback`; দাম বানানো হয় না; আগে জমা চলমান-গড় খরচ নিজে নিজে বদলানো হয় না (পার্থক্য কেবল `--book-policy-correction` দিলে `costing_policy_change` সংশোধনে)। **আসল ডেটায় কিছু চালানো হয়নি; চালাতে মালিকের আলাদা স্পষ্ট অনুমতি লাগবে।**
- **সীমা/বাকি:** (১) ব্যাচ-রিপোর্টের UI পরে (শুধু API এখন)। (২) মূল ডেলিভারি বাতিল হলে সেই লাইন বিক্রয় ও cogs থেকে বাদ যায় (আগের আচরণ), তাই আগের মাসের বিক্রয় বাতিলের পর সেই মাসের রিপোর্টে কমে — এটা বিদ্যমান আচরণ, বদলানো হয়নি, আলাদা সিদ্ধান্ত। (৩) দাম-অজানা ব্যাচে পরে দাম বসানোর (অনুমোদিত অনুরোধ + সংশোধন) ব্যবস্থা এখনো নেই। (৪) `supplierId` ফিল্টার ক্রয়ের id তালিকা নিয়ে চলে; খুব বড় তালিকায় ধীর হতে পারে। (৫) গুদাম (warehouse) ধারণা সিস্টেমে নেই, তাই ব্যাচে নেই। (৬) ডেলিভারির `allocation_date` মূল সারিতে ডেলিভারির তারিখ; পরে ডেলিভারির তারিখ বদলালে রিপোর্ট ডেলিভারির চলতি তারিখ ধরে (join), কলাম নয়।

## ২০২৬-১১-২৭ — `dashboard/kpis` থেকে তুলনার সময় বাদ (মালিকের নির্দেশে)

- KPI কার্ডে গত মাস/গতকালের সঙ্গে তুলনা আর নেই, তাই `GET dashboard/kpis` শুধু `from`/`to` নেয় ও `{ current }` দেয়; `prevFrom`/`prevTo`/`previous` গেল, দ্বিতীয় উইন্ডোর query-ও আর চলে না (প্রতি কলে ৪টা aggregate, আগে ৮টা)।
- `forbidNonWhitelisted` চালু, তাই পুরনো frontend `prevFrom` পাঠালে 400 `NOT_ALLOWED` পাবে: **ডিপ্লয়ের ক্রম আগে frontend, পরে API**। নতুন frontend পুরনো API-র সঙ্গেও চলে (`previous` উপেক্ষা করে)।
- `PREV_*` code আর আসে না, কিন্তু নিয়ম অনুযায়ী (প্রকাশিত code সরানো/পুনর্ব্যবহার নয়) `docs/API.md`-র তালিকায় "আর আসে না" চিহ্নে থাকল। Financial Summary-র Net Profit তুলনা frontend-এ আলাদা (`finance-summary`-র দুটো কল), এই endpoint-এর বিষয় নয়।

## ২০২৬-১১-৩০ — OpeningBalance: প্ল্যাটফর্মে আসার আগের মাসগুলোর হিসাব

- **নতুন `opening_balances` টেবিল** (এক ব্যবসার এক মাসে একটা সারি): কেনা, বিক্রি, কমিশন ও খরচের টাকা ও পরিমাণ মালিক নিজে লেখেন। কারণ: মাঝ-বছরে যোগ দেওয়া ব্যবসার আগের মাসগুলোর কোনো সংখ্যা সিস্টেমে ছিল না — `MonthlyPurchaseCounter`-এ শুধু বস্তা, আর `dashboard/monthly-series` চলতি টেবিল থেকে গণনা করে, তাই go-live-এর আগের মাস সব শূন্য দেখাত। **এই ধাপে কোনো রিপোর্ট এটা ব্যবহার করে না** (আলাদা সিদ্ধান্ত, ডেটা জমার পরে)।
- **কলামে `period` (`YYYYMM`), `fiscal_year`+`month` নয়** (মালিকের সিদ্ধান্ত): ডাটাবেসে সবখানের একই নিয়ম থাকে, `periodOf()` ও `PeriodCounterService` অপরিবর্তিত। অর্থবছর (জুলাই–জুন) ও মাস শুধু API-তে, `src/modules/dealership/opening-balances/fiscal-period.ts`-এর (২০২৬-১২-০৮ থেকে `src/modules/dealership/fiscal-period.ts`) তিনটা খাঁটি ফাংশনে (`periodOfFiscal`, `fiscalOf`, `fiscalRange`) — unit টেস্টে ৬/৭ মাসের সীমানা ধরা।
- **টাকা `Decimal(14,2)`, পরিমাণ `Decimal(14,3)`; API-তে স্ট্রিং** (spec-এ "String" লেখা ছিল): CLAUDE.md-র টাকার নিয়ম DB-তে Decimal চায়, আর স্ট্রিং কলামে CHECK বা যোগফল সম্ভব নয়। JavaScript-এ টাকার কোনো হিসাব হয় না।
- **FK `onDelete: Restrict`, Cascade নয়** (spec-এ Cascade ছিল; মালিক Restrict বেছেছেন): ব্যবসা-ডেটার নিয়ম, আর Cascade-এ ব্যবসা মুছলে আর্থিক ইতিহাস নিঃশব্দে চলে যেত।
- **PATCH-এ `reason` বাধ্যতামূলক + `audit_logs`-এ আগের/পরের মান** (মালিকের সিদ্ধান্ত): আর্থিক সংশোধনের নিয়ম (CLAUDE.md), `customers.service.ts`-র বাকি/সীমা বদলের মতোই। প্রতি বদলে `version` এক বাড়ে; মাস (`period`) বদলানো যায় না — ভুল মাস শূন্য করে সঠিক মাস যোগ করা হয়, কিছু মোছা হয় না। `src/core/approvals`-এর অনুরোধ-ব্যবস্থা নেওয়া হয়নি, কারণ দুটো অনুমতিই মালিক-স্তর (commission module-এর মতোই ব্যতিক্রম), স্টাফ এখানে লেখেই না।
- **`commissionAmount` `commission.view`-এর (owner-only) আর `purchaseAmount` `product.cost.view`-এর পিছনে** (`@VisibleWith`, সার্ভারেই বাদ): `dashboard/monthly-series`-এর `purchaseAmount`-এর সঙ্গে মিল, আর `commission.*` owner-only-ই থাকতে হয়। টেস্টে ঘরটা **নেই** (`null` নয়) তা যাচাই করা।
- **অনুমতির key `opening.balance.view` / `opening.balance.manage`** (spec-এ `opening-balance.manage` ছিল): registry-র `KEY_PATTERN` হাইফেন বা camelCase নেয় না, অ্যাপই চালু হতো না। দুটোই defaultRoles ছাড়া, মানে ডিফল্টে মালিক-স্তর। GET-এ `@AnyBusinessMember()` + service-এ দুই key-র OR পরীক্ষা, কারণ "manage থাকলে view-ও বোঝায়" সমতল permission set-এ decorator-এ বলা যায় না।
- **নতুন code `OPENING_BALANCE_DUPLICATE` (409) ও `OPENING_BALANCE_NOT_FOUND` (404)।** প্রকাশিত `OPENING_BALANCE_INVALID` (গ্রাহকের শুরুর বাকির ঘর) পুনর্ব্যবহার করা হয়নি — এক code দুই অর্থে নয়। Duplicate-এ `field` নেই, কারণ সংঘর্ষ `fiscalYear` ও `month` মিলে।
- `consistency:check`-এ নতুন block লাগেনি: এটা হাতে লেখা সংখ্যার স্বাধীন রেকর্ড, কোনো derived প্রতিরূপ নেই। Seed-ও বদলায়নি।

## ২০২৬-১১-৩০ — Opening balances এখন Accounts/Cashbook/Dashboard/Reports-এর totals ছুঁয়ে যায় (মালিকের নির্দেশে)

- **নতুন `due_amount` কলাম** (`opening_balances`, Decimal 14,2, default 0, >=0 CHECK একই combined constraint-এ): ওই মাস শেষে গ্রাহকের কাছে মোট বাকি কত ছিল। `FIGURES`-এর সাতটা ঘরের একটা, অন্য পাঁচটার মতোই create/update/audit/response-এ একইভাবে চলে। `@VisibleWith('customer.due.view')`।
- **মালিকের স্পষ্ট নির্দেশ**: আগে এই মাসগুলোর সংখ্যা কোনো রিপোর্টে যেত না (২০২৬-১১-৩০ সকালের সিদ্ধান্ত দ্রষ্টব্য, উপরে)। মালিক জানিয়েছেন বছরের শেষে হালনাগাদে net profit ও সব হিসাব মেলাতে এগুলো সব জায়গায় লাগবে — তাই এই পরিবর্তন।
- **ম্যাপিং** (মালিকের অনুমোদিত): `salesAmount`+`commissionAmount` = নগদ "in"; `purchaseAmount`+`expenseAmount` = নগদ "out"; `dueAmount` সবসময় lifetime (date filter ছাড়া) customer due-র সাথে যুক্ত, কারণ due একটা এখনকার স্ন্যাপশট, windowed flow নয়।
- **কোথায় যুক্ত হলো** (`[from, to]`-এর ভেতরে পড়া periods, lump হিসেবে — কোনো sales/cashbook row-এ বসে না, কারণ ওই মাসের তারিখ/গ্রাহক/পণ্য/পদ্ধতি জানা নেই): `accounts/summary` (totalIn/totalOut/net; totalDue lifetime), `cash-book` (openingBalance lump + range totals + closingBalance; day/byMethod rows-এ নয়), `dashboard/cashbook` (পদ্ধতিহীন বলে `unassigned` bucket-এ, commission receipt-এর মতোই), `dashboard/monthly-series` (ক্যালেন্ডার মাস মিললে সরাসরি সেই মাসের row-এ), `dashboard/commission-series` (একইভাবে মাসের row + yearReceived + lifetimeReceived), `dashboard/finance-summary` (sales/totalPurchase/expenses/commissionReceived + customerDue), `reports/sales` (সব groupBy-র totalAmount/totalQuantity-এ, item row-এ নয়), `reports/expenses` (`groupBy=category` শুধু totalAmount-এ; `groupBy=month` সেই মাসের own row-এও, কারণ key-টা একই YYYYMM), `reports/dues` (lifetime totalDue), `purchases/summary`, `commission-summary`।
- **`reports/collections`-এ যুক্ত হয়নি** (ইচ্ছাকৃত, মালিকের সঙ্গে নিশ্চিত করা): opening_balances-এ কোনো collection/নগদ-আদায়ের ফিগার নেই, `salesAmount` বিক্রি (বাকি তৈরি), নগদ আদায় নয়। এটা মেশালে ভুল হিসাব হতো।
- **Net profit-এর আনুমানিক ভাগ**: পুরনো মাসগুলোর কোনো delivery-line বা FIFO cost নেই, তাই তাদের gross/net profit-এর অংশ `sales − purchase` (ওই মাসের নিজের কেনার টাকাকে cost ধরে) দিয়ে আনুমানিক — আসল COGS নয়। `costComplete` flag শুধু আসল delivery-line-ভিত্তিক সম্পূর্ণতা দেখায়, এই আনুমানিক অংশকে ছোঁয় না। এটা মালিককে স্পষ্ট জানানো হয়েছে।
- **Cash book-এর day/byMethod রো-তে opening lump বসে না**: মাসভিত্তিক ডেটা, কোনো নির্দিষ্ট দিন বা পদ্ধতি জানা নেই। তাই `days[]`/`byMethod[]`-এর যোগফল mathematically `totals`-এর সাথে সবসময় না মিলতে পারে যখন range-এ opening-balances মাস পড়ে — এটা docs/API.md-এ লেখা আছে।
- নতুন helper `OpeningBalancesService.flowTotalsBefore` / `flowTotalsInRange` / `lifetimeDue` — সব consumer (Accounts, CashBook, Dashboard, Reports, Purchases, Commission) একই জায়গা থেকে পড়ে, কোনো সদৃশ হিসাব আলাদা জায়গায় লেখা হয়নি।

## ২০২৬-১২-০১ — শুরুর হিসাব মেলানো: আদায়, বাকির স্ন্যাপশট, মাস গোনার নিয়ম, বার্ষিক হালনাগাদ (মালিকের নির্দেশে)

- **সমস্যা:** মালিক জুলাই থেকে নভেম্বর পর্যন্ত মাসওয়ারি হিসাব টাইপ করে ডিসেম্বর থেকে সফটওয়্যার চালাবেন; জুলাই ২০২৭-এ পুরো অর্থবছর খাতার সঙ্গে হুবহু মিলতে হবে। অডিটে ধরা পড়ল: KPI কার্ড টাইপ করা মাস পড়ত না; "আদায়" ঘর ছিল না; বিক্রিকে নগদ-ঢোকা ধরা হতো (লাইভে বিক্রি নগদ নয়, শুধু আদায়); `dueAmount` সব মাসের যোগ করা হতো (একই বাকি বারবার, আবার গ্রাহকের নিজের `openingBalance`-এও); কোনো পাতায় অর্থবছর বাছাই ছিল না। আগের দিনের সিদ্ধান্তের (`salesAmount`+`commissionAmount` = নগদ in; `dueAmount` lifetime যোগ) এই অংশ **বাতিল**, নিচেরটা কার্যকর।
- **নতুন কলাম `collection_amount`** (Decimal 14,2, default 0, CHECK >= 0 একই combined constraint-এ; পুরনো সারিতে 0)। কোনো গোপন অনুমতি নেই, কারণ আদায় স্টাফও দেখে।
- **নতুন ম্যাপিং:** নগদ in = `collectionAmount` + `commissionAmount`; নগদ out = `purchaseAmount` + `expenseAmount`; `salesAmount` শুধু বিক্রির সংখ্যায় (KPI, `reports/sales`, মাসিক সিরিজ, Financial Summary), টাকা-ঢোকায় নয়। আদায় যায় KPI `collection`, `reports/collections` `totalAmount`, মাসিক সিরিজের `collection`, Financial Summary `collection`-এ। KPI-র `purchaseQuantity` ও Financial Summary-র `purchaseQuantity`-তেও টাইপ করা বস্তা যোগ হয় (`purchases/summary`-র সঙ্গে মেলাতে)।
- **`dueAmount` কখনো যোগ হয় না** (`lifetimeDue` সরানো হয়েছে): এটা মাস-শেষের স্ন্যাপশট। আজকের বাকি = গ্রাহকদের ব্যালেন্সের যোগফল; ডিসেম্বরে প্রতিটা গ্রাহক নিজের পুরনো বাকি (`openingBalance`) নিয়ে তৈরি হবেন (মালিকের উত্তর)। টাইপ করা বাকি শুধু বার্ষিক হালনাগাদে মাসওয়ারি দেখা যায়।
- **মাস গোনার নিয়ম:** টাইপ করা মাস একটা window-তে গোনা হয় শুধু যখন window-র ভেতরে ওই মাসের ১ তারিখ পড়ে (`firstPeriodOnOrAfter`)। আগে মাসের যেকোনো অংশ ছুঁলেই পুরো মাস গোনা হতো, ফলে "আজ" কার্ডে পুরো মাস ঢুকত। `before(from)` আর `inRange(from, to)` একসাথে প্রতিটা মাসকে ঠিক একবার ধরে।
- **স্টক:** টাইপ করা বস্তা স্টকে বসে না (আগের মতোই); চালুর দিনের আসল স্টক stock adjustment দিয়ে বসবে।
- **`GET reports/fiscal-year`** (নতুন, `report.view`): ১২ মাস জুলাই–জুন, `source` = `opening`/`live`/`missing`/`future`; `dueCheck` ও `goLiveCheck` ব্যবধান ধরায়। **`reports/*`-এ কেনা-দাম/কমিশন না রাখার আগের নিয়মের একমাত্র ব্যতিক্রম**, কিন্তু প্রতিটা ঘর নিজের অনুমতিতে সার্ভারে লুকানো (`product.cost.view`, `purchase.view`, `commission.view`, `customer.due.view`) এবং টেস্টে যাচাই করা।
- **লাইভ মাসের বাকি** = সব গ্রাহকের এখনকার ব্যালেন্সের যোগফল − ওই মাসের পরের ডেলিভারি + ওই মাসের পরের আদায় (একটা aggregate, লুপে query নেই)। সব গ্রাহকের `openingBalance` গোনা হয়, গ্রাহক তৈরির তারিখ ধরা হয় না: মালিক সব গ্রাহক চালুর সময়ই তৈরি করবেন বলে সহজ ও নিরাপদ পথ। পরে নতুন গ্রাহক শুরুর বাকি নিয়ে এলে আগের মাসের হিসাবে সামান্য ব্যবধান হতে পারে।
- নতুন error code লাগেনি: `fiscalYear` সীমার বাইরে হলে বিদ্যমান `VALIDATION_FAILED` (`FISCAL_YEAR_TOO_SMALL`/`TOO_LARGE`)।
- **পাতাভাগ:** `reports/fiscal-year` সবসময় ঠিক ১২ সারি, তাই পাতাভাগ নেই (পারফরম্যান্স চেকলিস্ট ১ — সীমিত সারি); query সংখ্যা স্থির (১৪টা aggregate/groupBy, কোনো লুপে নয়)।
- **`availableCashAndBank`-এ পদ্ধতিহীন টাকা যোগ (২০২৬-১২-০৮):** ড্যাশবোর্ডের "হাতে থাকা টাকা" আগে ছিল শুধু `cash.closing + bank.closing`। মালিকের টাইপ করা মাসের (এবং পদ্ধতি ছাড়া কমিশন রসিদের) কোনো পদ্ধতি নেই, তাই সেগুলো `unassigned`-এ থাকে এবং ড্যাশবোর্ডে একদম দেখা যেত না। এখন `cash + bank + unassigned`, অর্থাৎ ব্যবসার হাতে থাকা সব টাকা। ঘরের নাম বদলানো হয়নি (frontend নির্ভর করে), শুধু অর্থ বদলেছে — `docs/API.md`-এ নোট আছে।

## অর্থবছরের বছর-হিসাব: `?fiscalYear=` (২০২৬-১২-০৮)

- **মালিকের নিয়ম:** অ্যাপে "এই বছর" মানে অর্থবছর (১ জুলাই – ৩০ জুন)। frontend-এ কেনার "এই বছর" কার্ড, Dashboard-এর কমিশন ও বিক্রয়-আদায় চার্ট, প্রধান তথ্যের "মোট কমিশন" আর কমিশন পাতার বার্ষিক কার্ড ক্যালেন্ডার বছরে (জানু–ডিসে) চলছিল। বছরের মোট টাকা ব্রাউজারে যোগ করা নিষেধ, তাই অর্থবছরের মাসওয়ারি সারি ও মোট সার্ভার দেবে।
- **`dashboard/monthly-series`, `dashboard/commission-series`, `commission-summary`-এ ঐচ্ছিক `fiscalYear`** (২০০০–২১০০)। মাস জুলাই → জুন ক্রমে, key ক্যালেন্ডার `YYYY-MM`। উত্তরে `year`-এর জায়গায় `fiscalYear`। `?year=` আগের মতোই চলে (প্রকাশিত চুক্তি; সরানো হয়নি); কিছু না দিলে আগের মতোই চলতি ক্যালেন্ডার বছর। `commission-summary`-তে যেকোনো একটা বাধ্যতামূলক; কোনোটা না দিলে আগের code (`YEAR_INVALID`) অপরিবর্তিত।
- **নতুন code `FISCAL_YEAR_NOT_ALLOWED`** (400, `fiscalYear`): দুটো একসাথে পাঠালে। দুটো আলাদা ১২ মাস বোঝায়, তাই একটাকে চুপচাপ বেছে নেওয়ার চেয়ে স্পষ্ট ত্রুটি নিরাপদ।
- **কোড:** `fiscal-period.ts` `opening-balances/` থেকে `src/modules/dealership/`-এ সরানো হয়েছে (এখন dashboard, commission, reports সবাই ব্যবহার করে), সাথে `fiscalDateRange`, `fiscalYearOfDate`, `fiscalMonthKeys`। নতুন `year-window.ts` (`resolveYearWindow`) তিন endpoint-এর তারিখ-সীমা, period-সীমা ও মাসের ক্রম এক জায়গায় দেয়। কোনো migration, টেবিল বা টাকার নিয়ম বদলায়নি; query আগের মতোই `business_id`+তারিখের index-এ, শুধু সীমা ছয় মাস সরে।
- **টেস্ট:** `test/fiscal-year-series.e2e-spec.ts` — জুলাই→জুন ক্রম, টাইপ করা জানুয়ারি পরের ক্যালেন্ডার বছরের ঘরে, ৩০ জুন/১ জুলাইয়ের কমিশন আলাদা অর্থবছরে, summary আর series-এর মোট মেলে, অন্য ব্যবসা আলাদা, cost লুকানো, owner-only, দুটো প্যারামিটারে ত্রুটি।

## রিপোর্ট প্রিন্ট, কেনা/কমিশন/সম্মিলিত রিপোর্ট (২০২৬-১২-০৮, মালিকের অনুমোদিত প্ল্যান)

- **প্রিন্ট = `?all=true`:** পাতাভাগ-করা প্রতিটা রিপোর্টে এক পাতায় সব সারি, সর্বোচ্চ `REPORT_PRINT_LIMIT = 2000`। বেশি হলে কেটে দেওয়া নয় (কাটা প্রিন্ট ভুল মোট দেখাত), নতুন code 400 `REPORT_TOO_LARGE` (`details: {limit, total}`)। ২০০০ = A4-এ প্রায় ৫০ পাতা; অর্থবছর-ধরে-গ্রাহক এর বেশি হলে মানুষ ছোট সময় বাছবে। ফ্রন্টএন্ড পাতা ঘুরে ঘুরে আনবে না (২০০ অনুরোধ হতো)।
- **`groupBy=transaction`** (বিক্রয়, আদায়, খরচ, কেনা, কমিশন): মালিকের উত্তর অনুযায়ী দৈনিক রিপোর্টে প্রতিটা রেকর্ড আলাদা লাইনে। খরচের রিপোর্ট আগে পাতাভাগহীন ছিল (গ্রুপ কম); `transaction`-এ সারি অনেক হতে পারে, তাই শুধু সেখানে পাতাভাগ — অন্য `groupBy`-এর উত্তর অপরিবর্তিত (প্রকাশিত চুক্তি)।
- **`reports/purchases`** route চায় `report.view` + `purchase.view` (ম্যানেজারের আছে, হিসাবরক্ষকের নেই); টাকা `@VisibleWith('product.cost.view')`। সরবরাহকারী ও পণ্যের গ্রুপ বস্তার ক্রমে — টাকার ক্রমে সাজালে দাম না দেখেও ক্রম থেকে দামের আভাস যেত।
- **`reports/commission`** route চায় `report.view` + `commission.view` (owner-only)। উৎস `commission_receipts` (রসিদের তালিকা ও নোট লাগে); বাতিল নেই বলে status ফিল্টার নেই।
- **`reports/combined`:** বিস্তারিতের মাত্রা সময়ের দৈর্ঘ্যে — ১–৭ দিন প্রতিটা রেকর্ড, ৮–৯২ দিন দিনওয়ারি সারি, তার বেশি মাসওয়ারি (অর্থবছর = ১২ সারি)। সহজ, অনুমানযোগ্য, একটা constant-এ বদলানো যায়। লাভ (`profit.view`) ও নগদ (`cashbook.view`) মালিকের উত্তরে যোগ: আলাদা হিসাব না লিখে `DashboardService.financeSummary` / `cashbook` পুনর্ব্যবহার, তাই ড্যাশবোর্ডের সংখ্যার সঙ্গে হুবহু মেলে। অনুমতি না থাকলে সেই অংশ পড়াই হয় না (কম query) এবং serializer-এও বাদ।
- **`dueAtEnd`** fiscal-year রিপোর্টের লাইভ মাসের একই নিয়মে (এখনকার ব্যালেন্স − পরের ডেলিভারি + পরের আদায়); টাইপ করা মাসের বাকি এখানে ব্যবহার হয় না (মাস-শেষ ছাড়া অন্য দিনে তা অর্থহীন)।
- **বাকির রিপোর্টের aging** এখন প্রতি গ্রাহকে একটা query নয়, ২০০ গ্রাহকের খণ্ডে একটা ledger read (প্রিন্টে ২০০০ গ্রাহক = ১০ query, আগে হতো ২০০০)। হিসাব (FIFO) অপরিবর্তিত।
- কোনো migration নেই: `commission_receipts`-এ `[business_id, received_date]` index আগেই আছে; বাকি সব query বিদ্যমান তারিখ-index-এ।
- **পারফরম্যান্স (১ লাখ ডেলিভারি/আদায় ও ১ লাখ কেনার perf seed, লোকাল):** সম্মিলিত রিপোর্ট দিন ৬৮ ms, মাস ৬৪ ms, অর্থবছর ২০০–২৩০ ms (লাভ ও নগদসহ, লক্ষ্য ৩০০), পুরো জীবনকাল (৩২১ মাস) ৪১৩ ms; কেনার রিপোর্টের প্রতিটা গ্রুপ ১৭–৪৭ ms, অর্থবছরের দিনওয়ারি প্রিন্ট ২৭ ms; বিক্রয় গ্রাহক-ধরে অর্থবছরের প্রিন্ট (২০০০ সারি) ৭৯ ms। ব্যতিক্রম: বাকির রিপোর্টের প্রিন্ট ২০০০ গ্রাহকে ~১.৪ s — FIFO aging-এর জন্য সব গ্রাহকের পুরো খাতা পড়তে হয় (পাতাভাগে ১২ ms)। কদাচিৎ হওয়া পুরো-তালিকা প্রিন্ট, তাই এখন গ্রহণযোগ্য; দরকার হলে পরে aging-এর জমানো সারাংশ।

## রিপোর্ট v2: পূর্ণ টাকা ও "আগের সময়ের তুলনায়" (২০২৬-১২-০৯, মালিকের অনুমোদিত প্ল্যান)

- **পূর্ণ টাকা (মালিক, ২০২৬-১২-০৮):** পাঠানো টাকা এখন শুধু পূর্ণ টাকা — `MONEY_PATTERN` `^\d{1,12}(\.0{1,2})?$` (`"570"` ও `"570.00"` চলে, `"570.50"` 400 `VALIDATION_FAILED`)। একই বার্তা এক জায়গায় (`MONEY_MESSAGE` / `SIGNED_MONEY_MESSAGE`, `core/common/money.ts`); সাতটা DTO-র নকল constant সরানো হয়েছে। ত্রুটির code অপরিবর্তিত (প্রকাশিত চুক্তি)।
- **উত্তরের রূপ অপরিবর্তিত** (`"570.00"`): frontend বা অন্য client-এর চুক্তি ভাঙে না; নতুন মান সবই `.00`। কলাম `Decimal(14,2)`-ই থাকে — পুরনো পয়সাওয়ালা রেকর্ড যেমন আছে তেমন, কোনো ডেটা পুনর্লিখন নয় (ঝুঁকি শূন্য)। দেখানোর সময় frontend পূর্ণ টাকায় রাউন্ড করে।
- **লাইন-মোট:** পরিমাণ দশমিকে হতে পারে (কেজি), তাই `lineTotalOf` এখন পূর্ণ টাকায় half up (`2.5 × 1333 = 3332.5 → 3333`)। কেনা, অর্ডার ও ডেলিভারির লাইন এবং সংশোধনের হিসাব একই ফাংশন ব্যবহার করে। নতুন migration তিনটা CHECK (`purchase_items`, `sales_order_items`, `delivery_items`) বদলে `round(q*p, 0)` **অথবা** `round(q*p, 2)` মানে — পুরনো লাইন বৈধ থাকে, নতুন কোনোটা পয়সায় ঢোকে না। Postgres-এর `round(numeric)` ধনাত্মকে half up, তাই কোড আর ডাটাবেস মেলে।
- **গণিত-থেকে-আসা মান** (FIFO খরচ, লাভ, স্টকের মূল্য) এখনো দুই দশমিকে রাউন্ড হয় — এগুলো হিসাব, টাইপ করা টাকা নয়; পর্দায় পূর্ণ টাকায় দেখানো হয়। ফলে কলামের রাউন্ড-করা সারিগুলোর যোগ আর রাউন্ড-করা মোটে ৳১ ফারাক হতে পারে।
- **"আগের সময়ের তুলনায়" (মালিক, ২০২৬-১২-০৮: প্রতিটা রিপোর্টে % বদল ও ট্রেন্ড-লাইন):** ২০২৬-১১-২৭-এর "ড্যাশবোর্ডে তুলনা নয়" নিয়ম শুধু ড্যাশবোর্ডে থাকছে; রিপোর্টে মালিক স্পষ্ট চেয়েছেন। আগের সময়ের নিয়ম (`previousWindow`): এক দিন → আগের দিন; মাসের ১ তারিখ থেকে একই মাসে → আগের মাসের একই দিনগুলো (শেষ ছাড়িয়ে নয়, তাই চলতি মাস ১–৯ ↔ আগের মাসের ১–৯, ন্যায্য তুলনা); ১ জুলাই থেকে একই অর্থবছরে → এক বছর আগের একই তারিখ; অন্যথায় সমান দৈর্ঘ্যের ঠিক আগের সময়। শতাংশ সার্ভারে Decimal-এ, এক দশমিক half up; আগের সংখ্যা শূন্য হলে `null` (∞% দেখানোর চেয়ে "তুলনা নেই" সৎ)।
- **কোথায়:** রিপোর্টের service-গুলো অপরিবর্তিত; নতুন `ReportComparisonService` (শুধু aggregate, দুই সময় একসাথে) controller-এ রিপোর্টের পাশাপাশি চলে আর উত্তরে `totalCount` + `comparison` যোগ করে। সম্মিলিত রিপোর্ট নিজের মোট থেকেই `change` বানায় (আগের সময়ের একটা aggregate-সেট বাড়তি), `previous`/`change` গোপন ঘর `totals`-এর একই `@VisibleWith`-এ। বার্ষিক হালনাগাদে `previousTotals` + `change` (কমিশন ব্যবসার খাতা থেকে, রিপোর্টের নিজের উৎসের মতো)। `dues`, `stock`, `stock-movements`-এ তুলনা নেই।
- **সম্মিলিত রিপোর্টে ১–৭ দিনেও দিনওয়ারি `rows`** (ট্রেন্ড-লাইনের জন্য); `transactions` আগের মতোই। পুরনো client `rows` উপেক্ষা করলে কিছু ভাঙে না।
- **পারফরম্যান্স (১ লাখের perf seed, লোকাল, controller-স্তরে তুলনাসহ):** বিক্রয় গ্রাহক-ধরে অর্থবছর ৩৩ ms, আদায় ২৬ ms, কেনা ১৩ ms, বার্ষিক হালনাগাদ ৩৪ ms, সম্মিলিত দিন ৩৪ ms, মাস ২৮ ms, অর্থবছর ১৩৮–১৭২ ms (লক্ষ্য ৩০০)। নতুন index লাগেনি: সব aggregate বিদ্যমান `business_id`+তারিখ index-এ।

## রিপোর্ট: একক দাম, বকেয়ার মোট, "সব সময়" (২০২৬-১২-০৯, মালিকের অনুমোদিত প্ল্যান)

- **বকেয়া রিপোর্টের মোট আর নেট নয় (বাগ):** `dues()` সব গ্রাহকের ব্যালেন্স নেট করে চিহ্ন দেখে ভাগ করত, তাই পাওনা বেশি হলেই "মোট অগ্রিম" ০ আর "মোট পাওনা" অগ্রিম বাদ দিয়ে কম। এখন `accounts/summary`-এর মতো দুটো আলাদা aggregate (`> 0` ও `< 0`); dashboard-এর `customerDue` আর Accounts-এর `totalDue`-এর সঙ্গে মেলে।
- **বিক্রি ও কেনার `groupBy=transaction` এখন প্রতিটা পণ্য-লাইনে এক সারি**, `product` ও `unitPrice` সহ (মালিক: "প্রতি পণ্যে আলাদা লাইন")। নতুন enum না এনে একই মান, কারণ পুরনো ঘরগুলো একই থাকে, তাই আগের web-ও চলে। ডেলিভারির লাইনে তারিখ নেই, তাই relation filter/orderBy (`delivery.deliveryDate`, `(business_id, delivery_id)` FK দিয়ে) — dashboard-এর COGS query-র একই ধরন, schema বদল নয়। কেনার `unitPrice` `product.cost.view`-এ লুকানো।
- **সম্মিলিত রিপোর্টের মাসিক সারি প্রথম কাজের মাস থেকে:** web-এর "সব সময়" dashboard-এর মতো `from=2000-01-01` পাঠায়; নইলে ~৩০০ ফাঁকা মাস। শুরুর ফাঁকা মাস বাদ, শেষ মাস সবসময় থাকে, মোট অপরিবর্তিত। (অর্থবছরের শুরুর মাস ফাঁকা হলে সেগুলোও আর দেখা যায় না — গ্রহণযোগ্য।)
- **পারফরম্যান্স (১ লাখ ডেলিভারির perf seed, লোকাল HTTP):** বিক্রির "প্রতিটা" লাইন "সব সময়"-এ প্রথম পাতা ৭০–১১৫ ms, শেষ পাতা ১৩০–১৫০ ms (`deliveries_business_id_delivery_date_id_idx` + `delivery_items` FK index, নতুন index লাগেনি); বকেয়া ১০–১৫ ms; সম্মিলিত "সব সময়" (৩ বছর, ৩৬ মাস-সারি) ২৩০–৩৪০ ms — অর্থবছরের ৫০ ms-এর চেয়ে বেশি, কারণ পুরো জীবনের aggregate; প্রয়োজনে পরে মাসিক কাউন্টার থেকে পড়া যায়।

## খাতা ও রিপোর্টের অমিল সংশোধন (২০২৬-১২-০৯, মালিকের অনুমোদিত প্ল্যান)

- **আদায় ও খরচ সংশোধনে general ledger হালনাগাদ (বাগ):** `CollectionChangeHandler.applyEdit` ও `ExpenseChangeHandler.applyEdit` কখনো `business_ledger_entries` ছুঁত না, তাই সংশোধনের পর Cashbook ও আদায়/খরচ রিপোর্ট নতুন মান দেখাত কিন্তু Accounts, Dashboard-এর নগদ/ব্যাংক ও আর্থিক সারাংশ পুরনো মান। এখন টাকা, তারিখ বা পদ্ধতি বদলালে একই transaction-এ `restateByReference` (কেনার ২০২৬-১১-২৭-এর সমাধানের মতোই; অনুরোধ-অনুমোদন ও সরাসরি দুই পথেই, কারণ দুটোই `applyEdit` ডাকে)।
- **`restateByReference` এখন `method`-ও লেখে।** Dashboard-এর নগদ/ব্যাংক/পদ্ধতিহীন ভাগ প্রতিটা সারির `method` থেকে হয়, তাই আলাদা "পুরনো ঘর থেকে বিয়োগ, নতুন ঘরে যোগ" লাগে না: সারির method বদলালেই টাকা পুরনো বালতি থেকে বেরিয়ে নতুনটায় গোনা হয় (টেস্টে যাচাই: নগদ −৫০০০, ব্যাংক +৬২০০)। কেনা `paymentMethod` আর কমিশন `null` পাঠায়, তাই তাদের আচরণ বদলায়নি।
- **সরবরাহকারীর পেমেন্ট বন্ধ (মালিকের সিদ্ধান্ত):** কেনা সবসময় সাথে সাথে নগদ/ব্যাংকে পরিশোধ হয়, বাকিতে কেনার চল নেই, তাই কেনার বর্তমান নিয়ম (সেভ হলেই পুরো টাকা `out`) ঠিক। `POST accounts/payments` কোনো কেনার সঙ্গে যুক্ত ছিল না, তাই একই টাকা দুবার কাটত। Endpoint এখন কিছু না পড়ে/লিখে 403 `SUPPLIER_PAYMENT_NOT_ALLOWED` দেয়; `createPayment` ও তার DTO সরানো (git-এ আছে)। `supplier_payment` ধরন, `payment.create` অনুমতি আর `PAYMENT_DATE_*` code রাখা হয়েছে (প্রকাশিত code সরানো নিষেধ; পুরনো সারি পড়া যায়)। web-এ কোনো কোড এটা ডাকত না। আবার চালু করতে হলে আগে কেনার সঙ্গে লিংক বা "বাকিতে কেনা" নিয়ম লাগবে।
- **`npm run ledger:backfill`** (`src/modules/dealership/accounts/ledger-backfill.ts`, FIFO backfill-এর ধাঁচে): ডিফল্ট dry-run; প্রতি ধরনে (আদায়/খরচ/কেনা/কমিশন রসিদ) এন্ট্রি-ছাড়া active দলিল (২০২৬-১১-২০-এর আগে/পরে আলাদা), পুরনো মানের এন্ট্রি, শুধু-তালিকার সমস্যা (একই দলিলের একাধিক active এন্ট্রি, বাতিল দলিলের active এন্ট্রি, active `supplier_payment`) আর fingerprint দেখায়। `--commit --fingerprint` একই transaction-এ আবার মিলিয়ে `BusinessLedgerService.append` / `restateByReference` দিয়ে লেখে (live কোডের হুবহু পথ), note `ledger-backfill <runId>`, audit `business_ledger.backfilled` (হালনাগাদের আগের/পরের মানসহ); আবার চালালে কিছু করার থাকে না। `--rollback <runId>` শুধু যোগ করা সারি বাতিল করে; হালনাগাদ করা সারি ফেরায় না (সেগুলো এখন দলিলের সঙ্গে মেলে)। শুধু-তালিকার জিনিস কখনো নিজে বদলায় না।
- **প্ল্যান থেকে সরে আসা:** প্ল্যানে টাইপ করা (opening-balance) মাসে পড়া দলিল বাদ রাখার কথা ছিল। কিন্তু Cashbook ও রিপোর্ট সেই দলিলগুলো এমনিতেই গোনে, তাই বাদ দিলে Accounts/Dashboard আবার অমিল থাকত। তাই সেগুলোও যোগ হয়, dry-run-এ `(in a typed opening-balance month)` চিহ্নসহ দেখায়, যাতে মালিক দেখতে পারেন টাইপ করা মাসে একই টাকা দুবার আছে কিনা।
- **যাচাইয়ের SQL** (backfill-এর (a) অংশের সমান; production-এ শুধু-পড়া):
  `SELECT 'collection' t, count(*) FROM collections c WHERE c.status='active' AND NOT EXISTS (SELECT 1 FROM business_ledger_entries l WHERE l.business_id=c.business_id AND l.reference_type='collection' AND l.reference_id=c.id AND l.status='active')` — একইভাবে `expenses`, `purchases` (`status='active'`), `commission_receipts` (status নেই)।
- **production-এ কিছু চালানো হয়নি:** এই সেশনের production ডাটাবেসে প্রবেশাধিকার নেই, আর production-এর কাজ মালিকের। লোকাল ডাটাবেসে ও `test/ledger-backfill.e2e-spec.ts`-এ পুরো চক্র (dry-run → ভুল fingerprint প্রত্যাখ্যান → commit → Accounts ও Dashboard আগের সঠিক মানে → আবার চালালে শূন্য → rollback) যাচাই। মালিকের ধাপ: আগে Neon-এ backup (branch/restore point), তারপর dry-run, পড়ে দেখা, তারপর commit।
- **বাকি আর অগ্রিম কখনো নেট নয় (বাকি অংশ):** #39 বকেয়া রিপোর্ট ঠিক করেছিল, কিন্তু সম্মিলিত রিপোর্টের `dueAtEnd`, অর্থবছরের মাস-শেষের বাকি ও `goLiveCheck` তখনো সব গ্রাহকের ব্যালেন্স নেট করত। এখন `duesAt()` (`reports/report-helpers.ts`) প্রতিটা গ্রাহকের দিন-শেষের ব্যালেন্স আলাদা বের করে (এখনকার ব্যালেন্স − পরের ডেলিভারি + পরের আদায়, গ্রাহক ধরে `groupBy`, প্রতি দিনে দুটো query, গ্রাহক-প্রতি query নয়) ধনাত্মক ও ঋণাত্মক আলাদা যোগ করে: নতুন `advanceAtEnd` (combined, fiscal-year মাস ও মোট) ও `softwareAdvance` (goLiveCheck)। গ্রাহকের সেট আগের মতোই সবাই (নিষ্ক্রিয়ও), কারণ নিষ্ক্রিয় গ্রাহকের বাকিও পাওনা। `dueCheck` খাতার অঙ্ক বলে নিট (`due − advance`) দিয়েই মেলে।
- **শুরুর হিসাবের নিজস্ব সারি:** টাইপ করা মাস মোটে যোগ হতো কিন্তু দিন/গ্রাহক/পণ্য/পদ্ধতি/ধরনের কোনো সারিতে নয়, তাই সারির যোগফল মোটের সাথে মিলত না। কোনো সারিতে ভাগ করে বসানো সম্ভব নয় (মাসের তথ্য শুধু মোট), তাই উত্তরে আলাদা `opening` (sales, collections, expenses, purchases, commission), `openingRow` (combined, দিন/লেনদেনে), `openingFlows` (cash-book) আর `accounts/summary`-র `byType`-এ `opening_balance` লাইন। মাস ধরে দেখালে টাইপ করা মাস নিজের সারিতেই থাকে, তাই সেখানে `null`। নিয়ম, টেস্টে যাচাই করা: সব পাতার সারি + opening = মোট।
- **Cash book-এর `closingBalance` (বাগ, কাজের মধ্যে পাওয়া):** এটা পাতার শেষ দিনের চলমান ব্যালেন্স থেকে আসত, তাই ১০ দিনের বেশি পরিসরে শেষ পাতা ছাড়া অন্য পাতায় ভুল দেখাত। এখন `openingBalance + totals.in − totals.out`।
- **Cash book এখন সাধারণ খাতা থেকে পড়ে (বাগ, ২০২৬-১২-০৯):** `CashBookService.read()` ছয়টা query দিয়ে শুধু `collections`, `expenses` ও নগদ `purchases` পড়ত, কিন্তু টাইপ করা মাসের `commissionAmount` ঠিকই `totalIn`-এ যোগ করত — ফলে একই সংখ্যার ভেতরে একই জিনিসের দুই আচরণ: পুরনো মাসের কমিশন গোনা হতো, সফটওয়্যারে বসানো কমিশন রসিদ হতো না। হাতে বসানো এন্ট্রি ও সরবরাহকারী পেমেন্টও বাদ পড়ত। `accounts/summary` ও `dashboard/cashbook` শুরু থেকেই খাতা পড়ে, তাই একই তারিখে দুই "হাতে নগদ" দেখাত, আর `reports/daily-summary` (যা ক্যাশ বইকেই ডাকে) একই ঘাটতি বইত। এখন দুটো `businessLedgerEntry.groupBy` (রেঞ্জে `entryDate, type, method, direction`; আগে শুধু `direction`) — কোনো নতুন index লাগে না (`[businessId, entryDate desc, id desc]`)। নতুন ঘর: `totals.commission/supplierPayments/manualIn/manualOut`, `days[].commission/otherIn/otherOut`, আর পদ্ধতিহীন টাকার জন্য `byMethod`-এ `unassigned` সারি (শুধু কাজ হলে; `bucketOf()`-এর একই নিয়ম)। `cashIn`/`cashOut` আগের মতোই শুধু `cashMethodKeys`-এর সারি। **মালিকের পর্দায় ক্যাশ বইয়ের শেষের জমা বাড়বে** — এটাই ঠিক হওয়ার প্রমাণ।
- **`consistency:check`-এর cash-book চেক বদলানো:** আগে ক্যাশ বইয়ের "direct net" বনাম "day-by-day net" মেলাত — একই অসম্পূর্ণ উৎসের দুই রূপ, তাই কখনো fail হতে পারত না আর বাদ পড়া কমিশন ধরেনি। ক্যাশ বইয়ের নিজের derivation আর নেই, তাই চেকটা এখন **খাতা বনাম দলিল** মেলায় (active আদায়/কমিশন/খরচ/কেনা + খাতারই `manual`/`supplier_payment`); না মিললে `ledger:backfill` চালানো বাকি। কোডের অমিল (যেমন এই বাগটা) SQL চেকে ধরা যায় না, তাই সেটা টেস্টে বাঁধা হয়েছে।
- **নিট লাভ আর নিট নগদ প্রবাহ এক পর্দায় মেলানো:** মালিক একই অর্থবছরে Dashboard-এ +৩,১৩,৯৩,৬৫৫ আর Accounts-এ −৬,১১,৫৭,০৪৫ দেখে ৯.২৫ কোটির গরমিল ধরেছিলেন। তদন্তে গরমিলটা টাকায় টাকায় মিলেছে — দুটো আলাদা প্রশ্নের উত্তর, বাগ নয়। যাতে আর কখনো দুটো সংখ্যা পরস্পরবিরোধী না লাগে, `financeSummary` এখন `cashFlowNet` (= `accounts/summary.net`) আর `bridge` (`creditSales` = বিক্রি − আদায়, `stockBuildUp` = খাতার কেনা + সরবরাহকারী পেমেন্ট − cogs, `manualNet` = হাতে বসানো out − in) ফেরায়; অভেদ `netProfit − creditSales − stockBuildUp − manualNet = cashFlowNet` টেস্টে বাঁধা (`test/profit-and-cash-agree.e2e-spec.ts`, সঙ্গে "তিন পেজের নিট সমান")। কোনো টাকার নিয়ম বদলায়নি, কোনো migration নেই। `bridge` কেনা **খাতা** থেকে নেয় (Accounts-এর মতো), `totalPurchase` কার্ডের মতো `purchases` টেবিল থেকে নয়।
- **লাভের হিসাবে unbounded `findMany` সরানো:** `financeSummary` উইন্ডোর প্রতিটা ডেলিভারি লাইন মেমরিতে আনত (পারফরম্যান্স চেকলিস্টের ১ নম্বর প্রশ্নের বিপরীত); এখন `deliveryItem.aggregate({ _sum: { costAmount, uncostedQuantity } })`। SQL `SUM` null বাদ দেয়, অর্থাৎ আগের `?? ZERO`-র হুবহু সমান ফল — দাম-অজানা বস্তা এখনো `uncostedQuantityDelivered`-এ গোনা হয় আর `costComplete: false` করে, শূন্য দাম ধরা হয় না।
- **`combined` রিপোর্টের `profit` ঘর ফাঁকা হয়ে পর্দা ভেঙে যাওয়া (বাগ, ২০২৬-১২-০৯):** #41 `financeSummary`-র মতো `combined-report.service.ts`-এও `sales`/`expenses`/`commission`/`cashFlowNet`/`bridge` যোগ করেছিল আর `docs/API.md`-তে লিখেছিল, কিন্তু `reports/dto/responses.ts`-এর `CombinedProfit` ক্লাসে `@Expose()` বাদ পড়েছিল; `excludeExtraneousValues` সার্ভারে নিঃশব্দে ওই ঘরগুলো বাদ দিত, আর frontend-এর `money.bridge.creditSales` (`combined-parts.tsx`, #70) `bridge` undefined পেয়ে ভেঙে পড়ত ("Something went wrong")। ঠিক: `CombinedProfit`-এ বাকি ঘর ও নতুন `CombinedProfitBridge` ক্লাস (dashboard-এর `ProfitCashBridge`-এর ধাঁচে) `@Expose()` করা হলো। `test/reports-comparison.e2e-spec.ts`-এ নতুন assertion যুক্ত হলো যা serialize হওয়া `totals.profit`-এর পুরো আকৃতি ও সেতুর অভেদ যাচাই করে, যাতে এই ধরনের DTO-service drift আবার CI-তেই ধরা পড়ে।

## ২০২৬-১২-০৯: FIFO backfill-এর ডাবল-অ্যালোকেশন বাগ ঠিক করা (মালিকের অনুমোদিত প্ল্যান)

- **আসল কারণ (বাগ):** মালিক নিজের ডাটাবেসে `inventory:fifo-backfill --commit` চালানোর পর `consistency:check` একটা লাইনে দ্বিগুণ `revenue_amount`/পরিমাণ ধরেছিল। `fifo-backfill.service.ts`-এর `writeProduct()` প্রতিটা সক্রিয় ডেলিভারি লাইনের জন্য সবসময় নতুন `kind: 'original'` allocation লিখত, আগে থেকে allocation আছে কিনা না দেখেই। ২০২৬-১১-২৭-এ FIFO batches চালু হওয়ার পর, কোনো পণ্যের batch এখনো তৈরি না হলেও তার প্রতিটা **লাইভ ডেলিভারি** (`deliveries.service.ts`) একটা "legacy" allocation লিখে রাখে (পুরো বিক্রয়মূল্য, দাম অজানা); পরে সেই পণ্যের backfill চালালে `writeProduct()` আরেকটা পূর্ণ `'original'` লিখে দিত — একই লাইনে দুটো allocation, পরিমাণ ও বিক্রয়মূল্যের ভাগ দ্বিগুণ। মালিক সঙ্গে সঙ্গে rollback করেছিলেন (সফল); তার আসল ডাটাবেসে এই সেশনের কোনো commit/রান হয়নি, পুরোটাই লোকাল টেস্ট ডাটাবেসে।
- **ঠিক করার পদ্ধতি:** `writeProduct()` এখন প্রতিটা productId-এর জন্য আগে থেকে কোন delivery item-এর allocation আছে তা একবারে চেক করে (`deliveryItemAllocation.groupBy`)। আগে থেকে না থাকলে আগের মতোই পূর্ণ `'original'` লেখা হয়; থাকলে সে লাইন এই লুপে ছোঁয়া হয় না, বরং batch তৈরির পরে `InventoryCostingService.recompute()`-কে (kind: `backdated_entry`, sourceType: `backfill`) ডাকা হয় — এই method ইতিমধ্যে purchase edit/void-এর জন্য "আগের allocation বনাম নতুন replay-এর পার্থক্য" বের করে `adjustment` হিসেবে লেখে; backfill এখন সেই একই, আগে থেকে টেস্ট করা পথ পুনর্ব্যবহার করে, নতুন করে নকল যুক্তি লেখেনি। এই পার্থক্য-বের-করার কোরটুকু (`recompute()`-এর ভেতরের লুপ) `InventoryCostingService.diffLineAllocations()`-এ বের করা হয়েছে যাতে `recompute()` নিজে ছোট ও পরীক্ষাযোগ্য হয় (আচরণ অপরিবর্তিত, existing টেস্ট তা নিশ্চিত করে)।
- **`delivery_item_allocations_adjustment_check`:** `kind='adjustment'` হলে `correction_id` বাধ্যতামূলক (CHECK constraint, migration বদল ছাড়াই মানতে হয়েছে) — তাই নতুন `backfillRunId`-ট্যাগড নকল `adjustment` সারি লেখা যায়নি (প্ল্যানের প্রাথমিক ধারণা ভুল ছিল); `recompute()` পুনর্ব্যবহার করে এটা এমনিতেই মেনে চলা হয়েছে (সে `correctionId`-সহ লেখে)।
- **`rollback()`-এর দুটো সংশোধন (এই কারণেই লাগল):** (ক) delete-এর ক্রম বদলানো — এখন `deliveryItemAllocation` আগে, `inventoryCostCorrection` পরে (adjustment সারি correction-কে পয়েন্ট করে, তাই উল্টো ক্রমে FK `onDelete: Restrict` আটকে দিত); এই allocation delete-এ `backfillRunId = runId` অথবা `correction.sourceType='backfill' AND sourceId=runId` — দুটো শর্তই লাগে, কারণ `recompute()`-এর লেখা adjustment সারির নিজের `backfillRunId` নেই, শুধু `correctionId`। (খ) "পরে কিছু রেকর্ড হয়েছে কিনা" চেক-এ এই রানেরই `recompute()`-লেখা adjustment সারিকে (backfillRunId null কিন্তু correctionId এই রানের) ভুলভাবে "পরের অন্য কাজ" ধরে রোলব্যাক আটকে দিচ্ছিল — চেক এখন correction-এর মাধ্যমেও "এই রানেরই" বোঝে।
- **নতুন regression test** (`test/fifo-backfill.e2e-spec.ts`): `legacyHistory()`-এর পরে (batch শূন্য থাকা অবস্থাতেই) আরেকটা লাইভ ডেলিভারি করে বাগের শর্ত পুনরায় তৈরি করা হয়েছে; ফিক্সের আগে চালিয়ে দেখা গেছে এটা আসলেই দ্বিগুণ ধরে (পরিমাণ ২০ বদলে ১০ হওয়ার কথা), তারপর ফিক্স করে পাস করানো হয়েছে, আর rollback-এর পরে লাইনটা তার একমাত্র আগের allocation-এ ফিরে যায় তাও যাচাই করা হয়েছে। পুরনো সব `fifo-backfill.e2e-spec.ts` ও `recompute`-সংক্রান্ত টেস্ট অপরিবর্তিত পাস করেছে।
- **dry-run-এর সংখ্যা বদলায়নি:** `planProduct()` সম্পূর্ণ replay থেকে হিসাব করে, allocation টেবিল থেকে নয় — মালিক আগে যে রিপোর্ট দেখেছিলেন তা সঠিক ছিল, শুধু allocation-লেখার ধরনে বাগ ছিল।

## ২০২৬-১২-১০: `rollback()`-এর পরে fingerprint বদলে যাওয়া (বাগ, আগের ফিক্সের সাথেই সম্পর্কিত)

- **লক্ষণ:** উপরের ফিক্স merge হওয়ার পরে মালিক আবার dry-run চালিয়ে দেখেন fingerprint আগের চেয়ে আলাদা (`0e50864a877e9aa5` → `48f003e405ef6f8a`), যদিও নতুন কোনো কেনা/ডেলিভারি/সমন্বয় ঢোকানো হয়নি।
- **আসল কারণ:** fingerprint শুধু কেনা/ডেলিভারির ইতিহাস থেকে না, প্রতিটা লাইনের **বর্তমান** `cost_source`/`uncosted_quantity` ঘর থেকেও বানানো হয় (`planProduct()`-এর `costSourceBefore`/`costBefore` সরাসরি ডাটাবেস থেকে পড়ে, replay থেকে না)। `rollback()`-এর "filled line" রিসেট সবসময় `cost_source: null, uncosted_quantity: 0`-এ ফেরাত — এটা ঠিক আছে শুধু আসল পুরনো (pre-FIFO, কখনো costed হয়নি) লাইনের জন্য। কিন্তু উপরের ফিক্সের নিয়ে আসা লাইন (একটা লাইভ ডেলিভারি, যার দাম তখন অজানা ছিল)-এর আসল `cost_source` ছিল `'live'` আর `uncosted_quantity` ছিল পুরো পরিমাণ — rollback এটা `null`/`0`-এ ভুলভাবে বসিয়ে দিত। মালিকের আগের (এখন rolled-back) commit-run এই একই ভুলে পড়েছিল, তাই তার ডাটাবেসে একটা লাইনের `cost_source` এখনো `null` (আসলে `'live'` হওয়ার কথা)।
- **ঠিক করা:** `writeProduct()` এখন প্রতিটা "filled" লাইনের **আগের আসল** `costSource`/`uncostedQuantity` রানের summary-তে সংরক্ষণ করে (শুধু id নয়); `rollback()` এখন প্রতিটা লাইন তার নিজের আসল মানে ফেরায়, সবার জন্য একই `null`/`0` না বসিয়ে। আগে commit হওয়া পুরনো রান (যার summary-তে শুধু id ছিল) এখনো ঠিকভাবে rollback হয় (পুরনো আকৃতি দেখলে আগের মতোই `null`/`0` বসায় — backward compatible)।
- **নতুন টেস্ট:** regression test-এ rollback-এর পরের `costSource`/`uncosted` এখন `'live'`/পুরো পরিমাণ যাচাই করে (আগে ভুলভাবে `null`/`'0'` ধরে নেওয়া হয়েছিল — ফিক্সের আগে চালিয়ে দেখা গেছে এই ভুল আসলেই ছিল)।
- **মালিকের ডাটাবেসের প্রভাব:** আগের episode-এ rollback হওয়া commit-এর কারণে একটা delivery line-এর `cost_source` ভুলভাবে `null` হয়ে আছে (আসলে `'live'`)। এটা শুধু রিপোর্টিং/fingerprint-এ প্রভাব ফেলে, টাকা বা স্টকের হিসাবে না (ওই লাইনের দাম এখনো সঠিকভাবে `null`/অজানাই আছে)। মালিককে একটা ছোট read-only query দিয়ে ঠিক লাইনটা বের করে, তারপর `cost_source = 'live'` বসানোর script দেওয়া হয়েছে (চ্যাটে/রিপোর্টে), production-এ চালানো সম্পূর্ণ মালিকের নিজের সিদ্ধান্ত।

## ২০২৬-১২-১০: মাসওয়ারি `OpeningBalance.dueAmount` ম্যানুয়াল থেকে সার্ভার-হিসাবে (মালিকের অনুমোদিত প্ল্যান)

- **প্রশ্ন (মালিক):** Settings → Opening Balances-এ প্রতি মাস টাইপ করা `dueAmount` আর Customer তৈরির সময়ের `openingBalance` — দুটো "বাকি" একসাথে যোগ হয়ে হিসাব দ্বিগুণ হয়ে যাবে কিনা।
- **অনুসন্ধানে পাওয়া:** structural double-count আগেই (#41-এর ধারাবাহিকতায়, ২০২৬-১২-০৮ audit) ঠিক হয়ে গিয়েছিল — কোনো live total (`accounts/summary.totalDue`, dashboard-এর `customerDue`, `reports/dues.totalDue`) কখনো টাইপ করা `dueAmount` যোগ করে না, শুধু গ্রাহকদের `currentBalance`-এর যোগফল নেয় (যার ভেতরে প্রতিটা গ্রাহকের নিজের `openingBalance` থাকে)। বাকি থাকা আসল সমস্যা দুটো: (ক) `dueAmount` তখনো ম্যানুয়ালি টাইপ করা, সূত্রের (আগের মাসের due + sales − collection) সাথে না মিললেও ধরা পড়ত না (এটাই #41-এর বাগের মূল কারণ ছিল); (খ) go-live reconciliation (`goLiveCheck`) backend-এ থাকলেও Opening Balances পেজে দেখানো হতো না।
- **সিদ্ধান্ত (মালিকের অনুমোদন):** `dueAmount` আর ক্লায়েন্ট থেকে নেওয়া হয় না (`CreateOpeningBalanceDto`/`UpdateOpeningBalanceDto`-তে পাঠালে 400, অজানা ঘর) — সার্ভার নিজে হিসাব করে: আগের (সবচেয়ে কাছের টাইপ করা) মাসের `dueAmount` + এই মাসের `salesAmount` − `collectionAmount` (প্রথম মাসে আগের due শূন্য)। একটা মাসের `salesAmount`/`collectionAmount` বদলালে, বা period-এ আগের কোনো মাস নতুন করে ঢোকানো হলে, পরের সব টাইপ করা মাসের `dueAmount` শিকল ধরে (`cascadeForward`/`walkAndRecompute`) নতুন করে বসে — সরাসরি edit হওয়া সারির recompute একই audit/version entry-তে ভাঁজ হয়, পরের প্রতিটা সারি নিজের আলাদা `opening_balance.due_recomputed` audit entry পায়। Per-customer `Customer.openingBalance`/customer তৈরির ফর্ম বদলানো হয়নি — ওটা structurally ঠিকই ছিল; প্রকৃত গার্ড হলো `totalDue`-এ `dueAmount` কখনো যোগ না হওয়া (আগে থেকেই আছে) আর এই দুই পরিবর্তন।
- **পুরনো ডেটা:** ইতিমধ্যে টাইপ করা জুলাই–নভেম্বরের সারি সূত্রের সাথে না মিললে ঠিক করার জন্য একবারের `npm run opening-balance:recompute -- --business <slug>`/`--all` script (ডিফল্ট dry-run, `--commit` দিলে লেখে, audit log-সহ, দ্বিতীয়বার চালানো নিরাপদ)।
- **Frontend-এ একই সিদ্ধান্তের দ্বিতীয় অংশ** (Opening Balances পেজে go-live checklist banner, existing `reports/fiscal-year`-এর `goLiveCheck` পুনর্ব্যবহার করে, নতুন API ছাড়া) আলাদা PR-এ `jesan_web`-এ হবে।

- **Dashboard "Total Credit" (২০২৬-১২-১২):** `dashboard/finance-summary`-তে `customerCreditLimit` = active গ্রাহকদের `creditLimit`-এর যোগ (`null` = ০), `customer.due.view` ছাড়া লুকানো। frontend `customerDue > customerCreditLimit` হলে লাল সংকেত দেখায় (মালিকের নির্দেশ: মোট তুলনা, গ্রাহকভিত্তিক নয়; সীমাহীন গ্রাহকের বাকি তুলনায় থাকে, সীমায় নয়)।

- **ব্যবসার পূর্ণ নাম (২০২৬-১২-১২):** `akij-cement` ব্যবসার নাম "Akij Cement Company Ltd." / "আকিজ সিমেন্ট কোম্পানি লিমিটেড" (frontend কার্ডে দেখানোর জন্য)। principal সরবরাহকারীর নাম "Akij Cement" অপরিবর্তিত। seed `ON CONFLICT DO NOTHING` বলে আগে থেকে থাকা সারি বদলায় না, তাই migration `20261212140000_akij_company_name` সারিটা বদলায়: পুরনো ডিফল্ট নাম থাকলেই (মালিকের বদলানো নাম অক্ষত), deploy-এ `migrate deploy` নিজে চালায়, হাতে SQL লাগে না।

- **ফ্রেশ রিসেট (২০২৬-১২-১২):** মালিকের নির্দেশে `prisma/reset-business-data.mjs` (`db:reset:business`): এক transaction-এ (`jesan.allow_purge`) সব ব্যবসা-ডেটা মোছে; ইউজার, রোল-অনুমতি, ব্যবসা, `product_categories` অক্ষত। সিদ্ধান্ত: `expense_categories` ও প্রিন্সিপাল সরবরাহকারী (+ তার counter) রাখা হয় (seed-এর বেস ডেটা, মুছলে seed আবার বানাত)। গার্ড: ডিফল্ট dry-run, মুছতে flag ও `CONFIRM_DB_HOST` লাগে। schema বদল নেই।

- **ডেলিভারির সময় গাড়ি ভাড়া (২০২৬-১২-১৩):** মালিকের নির্দেশে `POST deliveries`-এ ঐচ্ছিক `freightAmount`/`freightMethod`; ডেলিভারির একই transaction-এ একটা আদায় তৈরি, `collections.freight_amount` (= `amount` বা ০, CHECK) ও `delivery_id` (নতুন migration)। ভাড়া বিক্রির পাওনার ভেতরেই পড়ে (ব্যালেন্স কমে, বাড়তি চার্জ নয়)। সহজ ও নিরাপদ পথ: ক্রেডিট-সীমা পরীক্ষা ডেলিভারির মোট ধরে (ভাড়া বাদ দিয়ে নয়); ডেলিভারি বাতিলে আদায় আপনা থেকে বাতিল হয় না (অর্ডার বাতিলের নিয়মের মতো); `collection.create` ছাড়া ভাড়া দিলে 403 `FREIGHT_AMOUNT_FORBIDDEN`; `reports/collections`-এ `totalFreightAmount`।

## ২০২৬-১২-১৩: ব্যবসার সেটিং (`business.config`) ৩০ সেকেন্ড মেমোরিতে

- **কারণ:** প্রায় প্রতিটা অনুরোধ (dashboard-এর ১২টা সহ) প্রথমেই `business.config` পড়ত; দূরের ডাটাবেসে প্রতিটা আলাদা round trip। dashboard-এর ঘন ঘন পড়ায় এটাই সবচেয়ে বেশি পুনরাবৃত্তি।
- **নিয়ম:** `DealershipContext.config()` প্রক্রিয়ার মেমোরিতে ৩০s রাখে (`CONFIG_CACHE_TTL_MS`)। অ্যাপের একমাত্র লেখক `DashboardService.updateSettings` সেভের পরই `invalidate` করে, তাই মালিকের বদল সঙ্গে সঙ্গে দেখা যায়। অ্যাপের বাইরের বদল (script, হাতে সম্পাদনা) সর্বোচ্চ ৩০s পরে। টাকা বা অনুমতির কিছু cache হয়নি।
- **সীমা:** একাধিক সার্ভার instance চালালে অন্য instance-এ বদল ৩০s পর্যন্ত দেরিতে পৌঁছাতে পারে; এখন একটাই instance।

## ২০২৬-১২-১৩ (২): `GET dashboard/overview` — dashboard-এর প্রথম পর্দা এক অনুরোধে

- **কারণ:** deploy করা সাইটের Network tab-এ dashboard ~১৫টা আলাদা অনুরোধ ডাকছিল (কিছু ~৪০০ms, `finance-summary` ঝাঁকে); প্রতিটা এক round trip ও এক connection-pool স্লট। ১২টা একসঙ্গে গেলে pool (১০) লাইনে দাঁড়াত।
- **নকশা:** নতুন হিসাব নেই। `DashboardService.overview` বিদ্যমান `kpis`, `financeSummary`, `monthlySeries`, `commissionSeries`, `cashbook`, `getSettings` একই ফাংশনে পাশাপাশি চালায়; window ব্রাউজার নিজে নাম দেয় (তার query-key-র সঙ্গে হুবহু মেলাতে, সার্ভার নিজে তারিখ বানালে অমিল হলে ভুল সংখ্যা ভুল key-তে বসার ঝুঁকি)। উত্তরের প্রতিটা অংশ ওই endpoint-এর উত্তরের সঙ্গে সমান (টেস্টে `toEqual`), আর একই `@VisibleWith`-এ ছাঁটা (নেস্টেড)।
- **অনুমতি:** `commissionSeries` ও `cashbook` শুধু `commission.view` / `cashbook.view` থাকলে গণনা ও উত্তরে; না থাকলে ঘরটাই নেই। পুরনো endpoint-গুলো অপরিবর্তিত (শুধু যোগ), তাই frontend না বদলালেও কিছু ভাঙে না।
- **ব্যর্থতা:** একটা অংশে ত্রুটি হলে পুরোটাই ব্যর্থ; frontend তখন আলাদা endpoint-এ ফেরে।
- **Dashboard overview দুই ভাগে (`part=core|finance`) ও window-নিরপেক্ষ পাঠ একবার (২০২৬-১২-১৩):** ১ লাখ-delivery seed-এ মাপলাম: `overview` ≈ ১০৯ query, ডাটাবেসের নিজের কাজ কম (লোকালে ১১৩ms); আসল ধীরতা ≈ ১০৯ query ÷ ১০ connection × Neon-এর প্রতি-query round trip, আর pool ভরে থাকায় `pending-count`-ও আটকায়। তাই query কমানো (→ ৮৯) এবং ভারী `finance` (৫৬ query) আলাদা অনুরোধে, যাতে হালকা সংখ্যা (৩৩ query) আগে আসে। টাকার সূত্র অপরিবর্তিত; দুই ভাগ জোড়া = পুরো (টেস্টে)। Cache বাদ: টাকার সংখ্যা পুরনো দেখানোর ঝুঁকি।
- **Handover ফ্রেশ (২০২৬-১২-১৩):** মালিকের নির্দেশে `db:reset:business` এখন ইউজার, রোল-অনুমতি ও `businesses` বাদে সব মোছে: `product_categories`, `expense_categories`, সব সরবরাহকারী (প্রিন্সিপালসহ), সব `document_counters` ও `audit_logs`-ও। আগের (১২-১২) "ক্যাটাগরি ও প্রিন্সিপাল সরবরাহকারী রাখা" সিদ্ধান্ত বদল: handover-এ নমুনা ক্যাটাগরি থাকা চলবে না; `db:seed` প্রিন্সিপাল সরবরাহকারী ও ডিফল্ট খরচের ধরন আবার বসায়। schema বদল নেই।

## নিরাপত্তা শক্ত করা (২০২৬-১২-১৪, অডিটের পর)

- **লগইন লক (মালিকের অনুমোদনে):** ৫ বার ভুলে অ্যাকাউন্ট নয়, শুধু "অ্যাকাউন্ট + IP" জোড়া ১৫ মিনিট লক (`AttemptTracker`, মেমোরিতে); সব IP মিলিয়ে ৫০ বার ভুলে অ্যাকাউন্ট লক (DB `lockedUntil`)। কারণ: অচেনা কেউ মালিকের email জেনে তাঁকে বারবার আটকাতে পারত। মেমোরির গণনা এক instance ধরে (restart-এ শূন্য)। রিসেট-পাসওয়ার্ডে সব গণনা মুছে যায়।
- **change-password:** মিনিটে ১০ অনুরোধ (ইউজার ধরে) আর ১৫ মিনিটে ৫ বার ভুল current password-এ 429 `RATE_LIMITED`। নতুন ত্রুটি code নেই।
- **production সতর্কতা:** host-এ `NODE_ENV=production` না থাকলে বা production-এ `TRUST_PROXY=0` হলে স্টার্টআপ লগে সতর্কতা। চালু সাইট যেন না থামে তাই চালু হতে অস্বীকার নয়।
- **এক instance:** `RevocationList`, `AccessResolver` cache ও `AttemptTracker` প্রসেসের মেমোরিতে; একাধিক instance চালানোর আগে এগুলো DB/Redis-এ নিতে হবে।

## নতুন ব্যবসা: BSRM Rod (২০২৬-১২-১৪)

- **কোনো কোড বদলায়নি:** `docs/adding-a-business.md`-এর ১ নম্বর অংশ অনুযায়ী একই `type: 'dealership'`-এর নতুন ব্যবসা শুধু `prisma/seed.mjs`-এ একটা নতুন entry (`businesses` array)। `slug: 'bsrm-rod'`, একক `ton`, `principalSupplier: 'BSRM'`। bag-এর মতো কোনো হার্ডকোড নাম বাকি কোথাও নেই।
- **`decimals: 3`:** মালিকের সিদ্ধান্ত — রডের টন ভগ্নাংশে (যেমন ২.৫০০) মাপা হবে, বস্তার মতো পূর্ণসংখ্যা নয়।
- **Production-এ প্রয়োগ:** এই সারিটা `main`-এ merge হলেই production-এ তৈরি হবে না — মালিককে production `DATABASE_URL` দিয়ে `npm run db:seed` একবার চালাতে হবে (idempotent, আগের akij-cement সারিতে হাত দেয় না)। এরপর একজন ইউজারকে BSRM Rod ব্যবসায় রোল দিলে তিনি লগইন করে দেখতে পারবেন।

## নামকরণ ঠিক করা: Zisan Enterprise ও PR Trade & Distribution (২০২৬-১২-১৪, আগেরটার সংশোধন)

- Production-এ এখনো `db:seed` চালানো হয়নি (মালিক নিশ্চিত করেছেন), তাই উপরের `bsrm-rod` entry-টা slug-সহ নিরাপদে বদলে ফেলা হলো, পুরনো কোনো সারি রেখে যায়নি।
- `slug: 'bsrm-rod'` → `slug: 'zisan-enterprise'`, নাম **Zisan Enterprise**, principal supplier **BSRM Steels Ltd** (আগে শুধু "BSRM")। একক (`ton`, `decimals: 3`) অপরিবর্তিত।
- নতুন আরেকটা dealership: **PR Trade & Distribution** (`slug: 'pr-trade-distribution'`), একক `bag` (Akij-এর মতো পূর্ণসংখ্যা), principal supplier **Unique Cement Industries Ltd**। এই ব্যবসা Unique Cement-এর "Dhalai Special Cement" লাইন ডিলার করে — এই পণ্যের নাম/গ্রেড কোনো config-এ বসানো হয়নি, ব্যবসা চালু হওয়ার পর মালিক নিজে পণ্য হিসেবে যোগ করবেন (কোনো পণ্যের নাম কোডে হার্ডকোড নয়, docs/adding-a-business.md-এর নিয়ম অনুযায়ী)।
- প্ল্যাটফর্মের নিজের শিরোনাম (`dashboard.cardHeading`/`dashboard.title`: "Jesan Enterprise"/"Jesan Group", frontend-এর `messages/en.json`/`messages/bn.json`) ইচ্ছাকৃতভাবে অপরিবর্তিত রাখা হলো — মালিক নিশ্চিত করেছেন এটা কোনো ব্যবসার নাম না, শুধু ব্যবসার নাম/সাপ্লায়ার বদলাতে বলেছেন।
- বাংলা নাম (`nameBn`) আমার করা transliteration; বানান পছন্দ না হলে পরে বদলে দেওয়া যাবে।

## Enterprise Dashboard-এর কার্ডে ব্যবসাভেদে শিরোনাম ও সাপ্লায়ার (২০২৬-১২-১৪, উপরেরটার সংশোধন)

- **আসল সমস্যা:** Enterprise Dashboard-এর প্রতিটা কার্ডের উপরের শিরোনাম ("Jesan Enterprise") আসলে একটা **স্থির অনুবাদ** ছিল (frontend-এর `messages/*.json`-এর `dashboard.cardHeading`), ব্যবসার ডেটা থেকে আসত না — তাই সব কার্ডেই হুবহু একই লেখা দেখাত। মালিক চেয়েছেন প্রতিটা ব্যবসার কার্ডে তার নিজের trading entity-র নাম দেখাতে (Akij: "Jesan Enterprise" অপরিবর্তিত, Zisan Enterprise-এর ব্যবসা: "Zisan Enterprise", PR Trade & Distribution: "PR Trade & Distribution"), সাথে manufacturer/সাপ্লায়ারের নাম দ্বিতীয় লাইনে।
- **নকশা (কোনো migration/schema বদল ছাড়াই):** `businesses.config`-এ আগে থেকেই `principalSupplier` ছিল; এখন ঐচ্ছিক `config.cardHeading: { nameEn, nameBn }` যোগ হলো, একই নিয়মে (না থাকলে `null`)। `GET /auth/me`-এর প্রতিটা ব্যবসার সাথে এখন `principalSupplier` ও `cardHeading` যোগ হয়েছে (দুটোই `{ nameEn, nameBn } | null`); `AccessResolver`-এ জেনেরিকভাবে পড়া হয় (`namePairOf`) যাতে core-কে dealership module import করতে না হয় (স্থাপত্যের নিয়ম)।
- **Akij-এর কোনো ডেটা বদলায়নি:** Akij-এর কোনো config-এ `cardHeading` নেই, তাই তার কার্ড আগের মতোই frontend-এর ডিফল্ট লেখা ("Jesan Enterprise") দেখাবে — উপরে ফেব্রুয়ারি উল্লেখিত সতর্কতা (Akij-এর printed challan/invoice-এ `nameEn` ব্যবহার হয়) অনুযায়ী Akij-এর আসল `nameEn`/topbar/document-এ কিছুই স্পর্শ করিনি, ঝুঁকি এড়াতে।
- **Production-এ প্রয়োগ:** নতুন কোনো migration নেই, শুধু `config` JSON-এ একটা key যোগ — তাই production-এর ইতিমধ্যে তৈরি হওয়া `zisan-enterprise` ও `pr-trade-distribution` সারিতে এই key একটা ছোট `UPDATE` দিয়ে বসাতে হবে (মালিকের কাছে আলাদাভাবে দেওয়া হয়েছে), আর স্ক্রিনশটে দেখা পুরনো/ডুপ্লিকেট `bsrm-rod` সারিটা নিষ্ক্রিয় (`is_active = false`) করতে হবে — migration/schema বদল এখানে জড়িত নয় বলেই নিজে না করে মালিককে SQL দেওয়া হলো (production অ্যাক্সেস আমার নেই)।

## Akij-এর principal supplier-ও পূর্ণ নামে (২০২৬-১২-১৪)

- **কারণ:** frontend-এর business switcher (topbar dropdown)-এ এখন প্রতিটা ব্যবসার `principalSupplier` নাম দেখানো হয় (থাকলে), না হলে ব্যবসার নিজের নাম — Enterprise Dashboard কার্ডের মতোই। Zisan Enterprise ও PR Trade & Distribution-এর principalSupplier আগে থেকেই পূর্ণ ব্র্যান্ড নাম ("BSRM Steels Ltd", "Unique Cement Industries Ltd (Dhalai Special Cement)"), কিন্তু Akij-এর principalSupplier ছিল ছোট নাম "Akij Cement" — এই একই precedence প্রয়োগ করলে switcher-এ Akij দেখাত "Akij Cement", ব্যবসার নিজের পূর্ণ নাম "Akij Cement Company Ltd." না। মালিক চেয়েছেন তিনটা ব্যবসাতেই একই নিয়মে সঠিক পূর্ণ নাম দেখাতে।
- **বদল:** `seed.mjs`-এ Akij-এর `principalSupplier` → `{ nameEn: 'Akij Cement Company Ltd.', nameBn: 'আকিজ সিমেন্ট কোম্পানি লিমিটেড' }` (ব্যবসার নিজের `nameEn`/`nameBn`-এর সাথে এখন হুবহু মিলে)। Migration `20261214190000_akij_principal_supplier_full_name` পুরনো ডিফল্ট মান ("Akij Cement"/"আকিজ সিমেন্ট") দেখে ইতিমধ্যে-তৈরি সারির `config.principalSupplier` বদলায় (আগের `akij_company_name` migration-এর মতোই গার্ডেড, idempotent)।
- **কোনো কোড/API চুক্তি বদলায়নি:** `principalSupplier`-এর shape অপরিবর্তিত; শুধু Akij-এর মান। `docs/API.md`-এর দুটো উদাহরণও হালনাগাদ করা হলো।

## বাকিতে কেনা, একাধিক সরবরাহকারী ও পরবর্তীতে পেমেন্ট (২০২৬-১২-১৫)

মালিকের অনুমোদিত প্ল্যান: সরবরাহকারী সফটওয়্যারেই তৈরি করা যাবে (constant নয়), প্রতিটা সরবরাহকারীর কাছ থেকে কোন পণ্য কত দরে কেনা হলো তার হিসাব, নগদ/বাকি/আংশিক — সব ধরনের কেনা, আর কেনার পরে সরবরাহকারীকে আলাদাভাবে টাকা দেওয়ার (ও advance-এর) ব্যবস্থা।

- **`Supplier`-এ `Customer`-এর হুবহু মিরর:** `openingBalance`, `currentBalance`, `purchasedAmount`, `paidAmount`, `creditLimit`। নতুন `SupplierLedgerEntry` (append-only, `supplier_ledger_entries`) ও `SupplierAccounts` ক্লাস (`CustomerLedgerEntry`/`CustomerAccounts`-এর হুবহু কপি, নামকরণ বাদে)। বাকি ধনাত্মক = সরবরাহকারীকে দেনা; ঋণাত্মক = অগ্রিম।
- **`creditLimit` তথ্যের জন্যই, কোনো কেনা আটকায় না** — মালিক স্পষ্ট বলেছেন "শুধু দেখা যায়"। customer-এর `creditLimitMode: 'block'`-এর মতো কোনো enforcement যোগ করা হয়নি।
- **`Purchase.paidAmount` নতুন ঘর, `paymentMethod` আর শুধু `'cash'`-এ আটকে নেই:** আগে `payment_method` CHECK শুধু `'cash'` মানত (কমেন্ট ছিল "every purchase is fully paid")। এখন `paidAmount` (ডিফল্ট পুরো `totalAmount`, অর্থাৎ পুরোনো আচরণ অপরিবর্তিত) আর `paymentMethod` ব্যবসার `supplierPaymentMethods`-এর যেকোনো একটা। `paidAmount: "0"` = পুরো বাকি; মাঝের মান = আংশিক নগদ+বাকি, একই কেনায়।
- **`purchases_paid_amount_check` ইচ্ছাকৃতভাবে `paid_amount <= total_amount` নয়, শুধু `>= 0`:** প্রথমে উপরের সীমাও রাখা হয়েছিল, কিন্তু পরে দেখা গেল একটা পুরো-পরিশোধ কেনার মোট পরে সংশোধনে (quantity/price কমিয়ে) কমে গেলে এই CHECK ভাঙে — অথচ টাকাটা তো আগেই বেরিয়ে গেছে, ফেরত আসেনি। Customer-এর collected amount যেমন delivered-এর উপরে উঠতে পারে (advance), তেমনি purchase-level paidAmount-ও total-এর উপরে থাকতে পারে (বাড়তি অংশ সরবরাহকারীর advance হয়ে যায়)। তাই উপরের সীমা সরানো হলো।
- **লাইন সংশোধনে "পুরো-পরিশোধ" অবস্থা ধরে রাখা হয়:** কেনা তৈরির সময় পুরো-পরিশোধ ছিল (অর্থাৎ `paidAmount === totalAmount`, আগের মতো নগদ কেনা) এমন একটা কেনার শুধু quantity/price সংশোধনে, `paidAmount` আলাদাভাবে না দিলে, নতুন totalAmount অনুযায়ী `paidAmount`-ও বদলে যায় (এখনও পুরো-পরিশোধ)। আংশিক/বাকি কেনায় (`paidAmount < totalAmount` থেকে শুরু) এই auto-follow হয় না — `paidAmount` যা ছিল তা-ই থাকে, পার্থক্যটুকু বাকির হিসাবে যোগ/বিয়োগ হয়। এটা ব্যাকওয়ার্ড-কম্প্যাটিবিলিটির জন্য দরকারি সিদ্ধান্ত (পুরনো টেস্ট/আচরণ অক্ষুণ্ণ রাখতে), কোড-কমেন্টে ব্যাখ্যাসহ।
- **নতুন `SupplierPayment` entity, পুরনো `/accounts/payments` বন্ধই থাকল:** `AccountsController.createPayment()` আগে থেকেই (২০২৬-১২-০৯ সিদ্ধান্তে) ৪০৩ `SUPPLIER_PAYMENT_NOT_ALLOWED` দিত, কমেন্টে লেখা ছিল এটা আবার চালু করতে "কেনার সঙ্গে লিংক বা বাকিতে কেনার নিয়ম লাগবে" — এখন সেটা আছে, কিন্তু পুরনো endpoint স্পর্শ করিনি (প্রকাশিত error code কখনো অর্থ বদলায় না, এই নিয়ম মেনে)। বদলে নতুন, সম্পূর্ণ `supplier_payments` টেবিল ও `POST/GET/PATCH/void /supplier-payments` + `GET suppliers/:id/ledger` — পুরনো bare ledger-entry-ভিত্তিক ডিজাইনের চেয়ে ঢের সমৃদ্ধ (সরবরাহকারী-লিংক, প্রকৃত AP ব্যালেন্স, change-request-ভিত্তিক সংশোধন/বাতিল সবই আছে)। `collections`/`CollectionsService`/`CollectionChangeHandler`-এর হুবহু মিরর: `purchaseId` reference-only (allocation নয়, ঠিক `Collection.orderId`-এর মতো)।
- **নতুন permission keys** (`supplier.manage`, `supplier.due.view`, `supplier.balance.edit`, `supplier.deactivate`, `supplier.payment.create/view/edit/void`): কোনোটাই `ownerOnly` নয় (ব্যবসা-স্তরের owner রোল সবই পায়); `supplier.manage`/`supplier.due.view`/`supplier.payment.create`/`supplier.payment.view`-এর ডিফল্ট রোল `manager`/`accountant` (ঠিক `customer.manage`/`customer.due.view`/`collection.create`-এর মতো); balance/deactivate/edit/void সবই ডিফল্ট-রোলহীন (শুধু owner, স্টাফ change-request পাঠাবে)।
- **`consistency-check.mjs`-এ নতুন `suppliers` ব্লক** (`customers` ব্লকের মিরর) আর cash-book-এর "নথি" union এখন `purchases.paid_amount` (আগে ভুলভাবে `total_amount` ধরত) আর `supplier_payments` আলাদা সারি হিসেবে (আগে `business_ledger_entries`-এর generic `manual`/`supplier_payment` bucket-এ লুকানো ছিল, এখন নিজের টেবিল থাকায় সরাসরি চেক হয়)।
- **কোড প্রশস্ততা ৩ (`S-001` ঢংয়ে)**, supplier payment code prefix `SPAY` প্রস্থ ৪ (`SPAY-0001`), `collection`/`expense`-এর মতোই `supplierPaymentMethods` কনফিগ (না থাকলে `collectionMethods`-ই, ডিফল্ট `cash`/`bkash`/`nagad`/`bank`/`cheque`)।
- **"ভবিষ্যতে Investment সিস্টেম":** মালিক উল্লেখ করেছিলেন ভবিষ্যতে ব্যবসায় কত পুঁজি বিনিয়োগ হলো তার আলাদা হিসাব বানাবেন বলে সরবরাহকারীকে advance দেওয়ার দরকার — এই কাজে সেই পুরো Investment module বানানো হয়নি, শুধু advance (ঋণাত্মক `currentBalance`) সমর্থন করা হয়েছে, যা ভবিষ্যতের সেই module-এর ভিত্তি হতে পারে।

## পুঁজি (Investment), ব্যবসাগুলোর মধ্যে টাকা সরানো ও ফান্ড-নিয়ন্ত্রণ (২০২৬-১২-১৬)

মালিকের অনুমোদিত প্ল্যান: একজনই মালিক ভিন্ন ভিন্ন ব্যবসায় টাকা ঢালেন (অংশীদার/লাভ-ভাগ নেই); ব্যবসার হাতে যত টাকা আছে তার বেশি খরচ চলবে না; উদ্বৃত্ত ব্যবসা থেকে অন্য ব্যবসায় টাকা পাঠানো যাবে; সরবরাহকারীর দেনা ও বাজারের বাকি আগের মতোই থাকবে।

- **নতুন আলাদা "ফান্ড অ্যাকাউন্ট" টেবিল বানানো হয়নি।** ব্যবসার হাতের টাকার একমাত্র উৎস আগে থেকেই `business_ledger_entries` (ক্যাশ বই, Accounts, ড্যাশবোর্ড, consistency check সবাই এটাই পড়ে)। দ্বিতীয় একটা ব্যালেন্স রাখলে দুই জায়গায় দুই সংখ্যা হওয়ার ঝুঁকি (গরমিল) তৈরি হতো। তাই পুঁজি ও টাকা-সরানো খাতার নতুন চার ধরন (`capital_in`, `capital_out`, `transfer_in`, `transfer_out`) দিয়ে ওঠে, আর ফান্ড = ক্যাশ বইয়ের closing balance।
- **নতুন দুটো টেবিল, শুধু যোগ হয়:** `capital_entries` (পুঁজি যোগ/তোলা) ও `fund_transfers` (সরানো, প্রতি সরানোয় দুই ব্যবসায় দুই সারি, `pair_id` একই)। দুই সারি রাখার কারণ: প্রতিটা ব্যবসা শুধু নিজের `business_id`-র সারি পড়ে, তাই ব্যবসা-বিচ্ছিন্নতার নিয়ম একটুও ভাঙে না। Migration `20261216130000_capital_and_fund_transfers`; খাতার type CHECK-এ চার নতুন ধরন ও দিকের (in/out) CHECK যোগ — পুরনো migration ফাইল স্পর্শ করিনি।
- **সরানোর তিন ধরন (`kind`):** `loan` (ফেরত আসবে; প্রেরকের প্রাপ্য, প্রাপকের দেনা, লাভ বদলায় না), `repayment` (ঋণ শোধ; ধার নেওয়ার বেশি নয়), `capital` (স্থায়ী; প্রেরকের পুঁজি কমে, প্রাপকের বাড়ে)। মালিকের উত্তর পাওয়া যায়নি বলে (ঋণ না পুঁজি?) দুটোই রাখা হলো, সুপারিশ `loan`; কোনটা বেছে নেওয়া হবে সেটা প্রতিবার মালিকের হাতে।
- **ফান্ড-নিয়ন্ত্রণ খাতা লেখার একই জায়গায়:** `BusinessLedgerService.append`-এ `direction = out` হলে ব্যালেন্স দেখা হয় (আর `restateByReference`-এ শুধু বাড়তি অংশ)। এতে কেনার নগদ অংশ, সরবরাহকারীকে পেমেন্ট, খরচ, হাতে-দেওয়া out, পুঁজি তোলা ও টাকা পাঠানো — সবই একটা নিয়মে ঢাকা, কোনো পথ বাদ পড়ার সুযোগ নেই। ব্যবসা-পিছু `pg_advisory_xact_lock` দিয়ে একসঙ্গে দুই খরচ একই ব্যালেন্সে পাস করা আটকানো (টেস্টে ৪টা সমান্তরাল তোলার মধ্যে ঠিক ২টা পাস)। লকের ক্রমে এটা সবার শেষে, তাই deadlock-এর চক্র তৈরি হয় না।
- **ডিফল্ট `fundControl = off`:** চালু অবস্থায় ডেলিভারি করা ডেটা ও frontend-এ (এখনো পুঁজির UI নেই) আচমকা সব খরচ আটকে যেতে পারত। মালিক পুঁজি লিখে `PATCH fund/settings` দিয়ে ব্যবসা-পিছু চালু করবেন। বদল audit-এ আগের/পরের মানসহ। সেটিং `businesses.config` JSON-এ, তাই আলাদা migration লাগেনি।
- **শুধু মালিক:** `capital.view`/`capital.manage` `ownerOnly` (ব্যবসা-স্তরের `owner` রোলও পায় না)। বাতিল সরাসরি, change-request-এর মাধ্যমে নয় — কারণ যে স্টাফ অনুরোধ পাঠাবে তারই এই অনুমতি নেই; আর কিছু মোছা হয় না (void + খাতার সারিও বাতিল)।
- **প্রাপক ব্যবসার অ্যাক্সেস `AccessResolver` দিয়ে যাচাই,** না থাকলে বা ব্যবসা না থাকলে হুবহু একই 404 `COUNTERPART_BUSINESS_NOT_FOUND` (ব্যবসা আছে কি না ফাঁস হয় না)। দুই ব্যবসার counter ব্যবসার id-ক্রমে নেওয়া, যাতে উল্টো দিকে দুটো সরানো একসাথে শুরু হলে deadlock না হয়।
- **`bridge.financingNet` যোগ:** `cashFlowNet == accounts/summary.net` অভেদ ভাঙত পুঁজি/সরানো এলে। তাই নগদ-প্রবাহের সূত্র হলো `netProfit − creditSales − stockBuildUp − manualNet + financingNet`; টেস্টে এখনো হুবহু বাঁধা।
- **অবস্থান-প্রতিবেদনের মিলানোর সূত্র (`profitCheck`):** `retained = netWorth − net capital` আর `expected = netProfit − manualNet + গ্রাহকের শুরুর বাকি − সরবরাহকারীর শুরুর বাকি − টাইপ-করা মাসের বাকিতে বিক্রি`। পার্থক্য ০ না হলে সংখ্যা লুকানো হয় না, দেখানো হয় (হাতে মজুদ সমন্বয় বা অজানা-দামের বস্তা থাকলে হতে পারে)।
- **জানা সীমা:** (১) অন্য মডিউলের টাকা-ঢোকা এন্ট্রি (আদায় ইত্যাদি) পরে বাতিল করলে ফান্ড ঋণাত্মক হতে পারে, আটকানো হয়নি (পুরনো বাতিলের আচরণ বদলাতাম না); position-এ দেখা যায়। (২) ফান্ড মোট টাকার উপর চেক হয়, পদ্ধতিভেদে (নগদ/ব্যাংক) আলাদা নয়, কারণ টাইপ-করা মাস ও কমিশনের টাকার পদ্ধতি নেই। (৩) মাস-শেষ বন্ধ (close) এখনো বানানো হয়নি।
- **consistency-check:** পুঁজি/সরানোর প্রতিটা সারির ঠিক একটা সক্রিয় খাতার সারি (সঠিক ধরন ও টাকা), বাতিলের নেই, খাতার এতিম সারি নেই, প্রতিটা সরানোর জোড়া মেলে, কোনো ব্যবসা ধারের বেশি শোধ করেনি; আর "খাতা বনাম নথি"-র নগদ পরীক্ষায় নতুন দুই টেবিল যোগ। `reset-business-data`-তেও নতুন দুই টেবিল। `docs/API.md` §১৪-গ।
- **ভার্সন:** নতুন কোনো প্যাকেজ বা ভার্সন বদল নেই।

## Investor: কে টাকা দিল তার হিসাব (২০২৬-১২-২১)

মালিকের অনুমোদিত প্ল্যান: পুঁজি এন্ট্রিতে "কে দিল" থাকবে; investor-তালিকায় কতবার, মোট কত দিল/তুলল দেখা যাবে; অন্য ব্যবসা থেকে আসা টাকাও একই তালিকায় আসবে।

- **নতুন টেবিল `investors` (ব্যবসা-পিছু),** `capital_entries.investor_id` বাধ্যতামূলক (composite FK `(business_id, investor_id)`, তাই অন্য ব্যবসার investor বসানো DB-ই আটকায়)। ব্যবসা-পিছু তালিকা বেছেছি, কারণ ব্যবসা-বিচ্ছিন্নতার নিয়ম ভাঙে না; একই মানুষ দুই ব্যবসায় দিলে দুই জায়গায় যোগ করতে হবে।
- **পুরনো এন্ট্রি:** migration পুঁজি-এন্ট্রি থাকা প্রতিটা ব্যবসায় একটা investor "Owner (earlier entries)" (`INV-0001`) বানিয়ে সব পুরনো এন্ট্রি তাতে বসায়, কাউন্টার ১-এ; তাই কোনো ডেটা হারায় না, নতুনটা `INV-0002`। Scratch DB-তে পুরনো ডেটা দিয়ে যাচাই করা।
- **ব্যবসা-investor কোথাও জমানো হয় না:** `fund_transfers` থেকে প্রতিবার `groupBy`-তে পড়া, তাই সংখ্যা সবসময় ট্রান্সফার ও `fund/position`-এর সঙ্গে মেলে (দ্বিতীয় ব্যালেন্স নেই)। দেওয়া = আসা `capital` + আসা `loan`; ফেরত = যাওয়া `capital` + যাওয়া `repayment`। এই ব্যবসার দেওয়া ধার ও পাওয়া শোধ উল্টো দিক, তাই গোনা হয় না। `capitalNet` সব সময় `position.capital.net`-এর সমান (টেস্টে বাঁধা)।
- **তালিকা:** আগে রেকর্ড-করা investor (DB-তে পাতাভাগ, ১০ সারি), তারপর ব্যবসা-সারি (সংখ্যায় অল্প, শেষে জোড়া)। `summary` ফিল্টার-নিরপেক্ষ সব যোগ।
- **PATCH দিয়ে নিষ্ক্রিয় (আলাদা deactivate endpoint নয়),** কারণসহ, বাকি master data-র (supplier) মতোই। নিষ্ক্রিয় investor-এর নামে নতুন এন্ট্রি হয় না, পুরনো এন্ট্রি আগের মতো গোনা হয়।
- **investor বদলানো যায় না:** এন্ট্রি কখনো সম্পাদনা হয় না; ভুল হলে বাতিল করে আবার দিতে হয়।
- **investor তার দেওয়া টাকার বেশি তুলতে পারে:** আটকানো হয়নি (নিট ঋণাত্মক দেখায়); আটকানো মানে নতুন টাকার নিয়ম, মালিকের সিদ্ধান্ত।
- **ডেপ্লয়ের ক্রম:** backend আগে, তারপর frontend। মাঝের কয়েক মিনিট পুরনো পুঁজি ফর্ম 400 `INVESTOR_REQUIRED` পাবে (শুধু মালিক ব্যবহার করেন, ডেটা নষ্ট হয় না)।
- **নতুন প্যাকেজ বা ভার্সন বদল নেই।**

## ডাটাবেস রিসেট (শুধু development, ২০২৬-১২-২১)

- **`POST /admin/reset-database`:** `ALLOW_DB_RESET=true` ছাড়া এবং production-এ সবসময় 403; শুধু platform owner (`isPlatformOwner`, প্রজেক্টের "Super Admin"); নিজের পাসওয়ার্ড + `RESET`। ১৫ মিনিটে ৫ বার পাসওয়ার্ড ভুলে লক (`AttemptTracker`), আর মিনিটে ৫টি অনুরোধের সীমা।
- **রাখা টেবিল:** `users`, `roles`, `permissions`, `role_permissions`, `user_business_access` এর সঙ্গে `businesses` ও `sessions`। কারণ `role_permissions` ও `user_business_access` সরাসরি `businesses`-এ FK দেয়, খালি করলে CASCADE সেগুলোও মুছত; `sessions` না রাখলে মালিক নিজেই logout হতেন। এটা `PRESERVED_TABLES`-এ এক জায়গায়; আগের `prisma/reset-business-data.mjs`-এর রাখা-তালিকার সঙ্গে মেলে।
- **খালি-হওয়া টেবিলের তালিকা হাতে লেখা নেই:** `pg_tables` (public, `_prisma_migrations` বাদে) থেকে আসে, নতুন migration নিজে থেকেই ধরা পড়ে। transaction-এর ভেতরে `pg_constraint` দেখে নিশ্চিত করা হয় যে রাখা কোনো টেবিল খালি-হওয়া টেবিলের দিকে FK দেয় না (নইলে CASCADE সেটাকেও মুছত); দিলে কিছু মোছার আগেই 409 `DATABASE_RESET_UNSUPPORTED`। `lock_timeout` ১০ সেকেন্ড, যাতে লম্বা query-র পেছনে ঝুলে না থাকে।
- **Redis নেই:** এই প্রজেক্টে Redis ব্যবহার হয় না (সব cache in-memory), তাই flush নেই; বদলে `AccessResolver`-এর cache মোছা হয়। Redis এলে এখানে শুধু এই app-এর key মোছার ধাপ যোগ হবে।
- **`audit_logs` খালি হয়, তারপর একটা `database.reset` সারি লেখা হয়** (একই transaction-এ), যাতে রিসেটের চিহ্ন থাকে।
- **মূল সরবরাহকারী ও ডিফল্ট খরচের ধরন ফেরত আসে না:** রিসেটের পর `npm run db:seed` চালাতে হয় (আগের CLI রিসেটের মতোই)।
- **নতুন প্যাকেজ বা ভার্সন বদল নেই।**

## ডাটাবেস রিসেট production-এও চলবে (২০২৬-১২-২১, মালিকের নির্দেশ)

- আগের "production-এ সবসময় 403" সরানো হয়েছে। এখন শুধু `ALLOW_DB_RESET=true` সুইচই `NODE_ENV` নির্বিশেষে ঠিক করে। বাকি তালা অপরিবর্তিত: শুধু platform owner, নিজের পাসওয়ার্ড, `RESET` লেখা, ৫ বার ভুলে ১৫ মিনিটের লক, মিনিটে ৫টি অনুরোধ, audit-এ `database.reset`।
- ঝুঁকি: production-এ সুইচ চালু থাকলে owner-এর একটা ক্লিকে সব ব্যবসার সব ডেটা মুছে যায়, ফেরানো যায় না। তাই সুইচ ডিফল্টে বন্ধ; দরকারের সময় চালু করে কাজ শেষে `false` করা এবং আগে ডাটাবেস backup নেওয়া উচিত।

## ফান্ডের থলি: পদ্ধতি-ভিত্তিক চেক ও ব্যাংক↔নগদ সরানো (২০২৬-১২-২১)

মালিকের অনুমোদিত প্ল্যান: ব্যাংকে পুঁজি এলে সেই টাকা দিয়ে নগদে খরচ করা যাবে না; ব্যাংক থেকে নগদে (বা উল্টো) সরানোর আলাদা হিসাব থাকবে; মোট হিসাব ঠিক থাকবে।

- **চেক এখন পদ্ধতি-পিছু ("থলি"):** আগে `FundService.assertCanSpend` শুধু মোট ফান্ড দেখত (২০২৬-১২-১৬-র "জানা সীমা ২")। এখন খরচের পদ্ধতির থলিতে (খাতার সেই `method`-এর in − out) পরিমাণ আছে কি না, **এবং** মোট ফান্ডেও, দুটোই দেখে। 409 `FUND_INSUFFICIENT`-এ নতুন `details.method` (কোন থলি খালি, কোনো অঙ্ক নয়); code বদলায়নি, অর্থও এক। পদ্ধতিহীন out সারি (হয় না, তবু) আগের মতো মোটে চেক হয়।
- **পদ্ধতিহীন টাকা কোথায়:** কমিশন রসিদ ও টাইপ-করা মাসের lump-এর পদ্ধতি নেই; এগুলো **প্রথম নগদ পদ্ধতির** (`cashMethodKeys[0]`) থলিতে ধরা। নইলে ওই টাকা কোনো পদ্ধতিতেই খরচ করা যেত না। `fund/position`-এ `byMethod[].available` ঠিক এই সংখ্যা, চেকও এই সংখ্যার সাথেই মেলায়।
- **সংশোধনে (`restateByReference`):** একই পদ্ধতিতে শুধু বাড়তি অংশ; পদ্ধতি বদলালে নতুন থলিতে পুরো অঙ্ক (পুরনো থলি তো খালি হচ্ছে)। পুঁজি-বাতিল ও আন্তঃব্যবসা-সরানো বাতিলেও সংশ্লিষ্ট পদ্ধতির থলি দেখা হয়।
- **নতুন টেবিল `method_transfers`** (`MTR-0001`, `from_method ≠ to_method`, শুধু যোগ/বাতিল) + খাতায় নতুন দুই ধরন `method_transfer_out/in` (CHECK-এ দিক ও `method` বাধ্যতামূলক)। Migration `20261221180000_method_transfers`; পুরনো migration অক্ষত। আলাদা টেবিল বেছেছি (খাতার `manual` নয়), কারণ `consistency:check` প্রতিটা সরানোর ঠিক দুই সক্রিয় লাইন প্রমাণ করতে পারে, আর `manual` লাইন profit-এর `bridge.manualNet`-এ ঢুকে হিসাব নষ্ট করত।
- **মোট ঢোকা/বেরোনোতে নেই:** `accounts/summary` (`totalIn`/`totalOut`/`byType`) ও ক্যাশ বইয়ের `totals.in/out/net`, `days[]`, `closingBalance` থেকে এই দুই ধরন বাদ (কিছু ঢোকেওনি, বেরোয়ওনি); পদ্ধতি-সারি (`byMethod`), `cashIn/cashOut` ও `dashboard/cashbook`-এর বালতিতে আছে, কারণ কোন থলিতে কত, সেটাই বদলায়। `totals.methodTransferred` আলাদা সংখ্যা। `dashboard/finance-summary`-র `bridge` অপরিবর্তিত (নেট শূন্য), পরীক্ষায় `cashFlowNet == accounts/summary.net` ধরে রাখা।
- **শুধু মালিক:** `capital.view`/`capital.manage` (নতুন অনুমতি বানাইনি)। ম্যানেজারও ব্যাংকে জমা দিতে পারবে — এমন চাইলে পরে আলাদা অনুমতি, এখন ছোট ও নিরাপদ রাখা।
- **`fundControl` ডিফল্ট `off`-ই থাকল** (প্ল্যানে বলেছিলাম নতুন ব্যবসায় `block`): "নেই" মানেই `off` হিসেবে পড়া হয়, তাই কোডে ডিফল্ট উল্টালে চলমান সব ব্যবসায় হঠাৎ খরচ আটকে যেত। নতুন ব্যবসা তৈরির কোনো API নেই (শুধু seed), তাই মালিক ফান্ড-পাতার সুইচে চালু করবেন; সুইচের পাশে সাবধানবাণী frontend-এ।
- **ভার্সন:** নতুন প্যাকেজ নেই।

## অ্যাকাউন্ট-ভিত্তিক পেমেন্ট (২০২৬-১২-২২)

মালিকের অনুমোদিত প্ল্যান: কোন ব্যাংক বা মোবাইল অ্যাকাউন্টে কত টাকা, তা আলাদা করে জানা।

- **নতুন টেবিল `payment_accounts`** ও টাকার রেকর্ডে ঐচ্ছিক `account_id` (কমিশনে `method`-ও)। পুরনো সারি অপরিবর্তিত ("অনির্ধারিত"); কিছু অনুমান করে বসানো হয়নি।
- **শুরুর ব্যালেন্স ঘর নেই:** ব্যালেন্স শুধু খাতার লাইনের যোগফল, তাই একই টাকা দুবার গোনা যায় না। আগের ব্যাংকের টাকা `method-transfers` দিয়ে অ্যাকাউন্টে ভাগ হয়।
- **চেক আর ব্যাংক এক অ্যাকাউন্টে:** `channel = bank`; অ্যাকাউন্টসহ টাকার থলি অ্যাকাউন্ট, পদ্ধতি নয়। বিকাশ/নগদেও নম্বর-ভিত্তিক অ্যাকাউন্ট।
- **বাধ্যতামূলক তখনই** যখন ওই channel-এ সক্রিয় অ্যাকাউন্ট আছে, যাতে চালুর দিনে কিছু আটকে না যায়।
- **অ্যাকাউন্ট খোলা/বদল `payment.account.manage`** (ডিফল্টে মালিক-স্তর); ব্যালেন্স ও স্টেটমেন্ট `cashbook.view`; বাছাই-তালিকায় শুধু শেষ ৪ সংখ্যা।
- **তালিকা পাতাভাগহীন, সর্বোচ্চ ১০০:** ফর্মের বাছাই-তালিকা।
- **চেক "ক্লিয়ার হওয়া" আলাদা ধরা হয়নি:** এন্ট্রিতেই টাকা গোনা, বাউন্সে বাতিল।
- **পুরনো বাগ ঠিক:** কেনার `paidAmount` সংশোধনে ০ করলে খাতায় ০ টাকার লাইন বসাতে গিয়ে 500 হতো; এখন লাইনটা void হয়।
- **জানা সীমা:** বন্ধ সরবরাহকারী-পেমেন্টের সংশোধন অ্যাকাউন্ট রাখে না। ভার্সন: নতুন প্যাকেজ নেই।

## ২০২৬-১২-২২: ব্যাংক ঋণ ও ব্যালেন্সশিট (মালিকের অনুমোদিত প্ল্যান)

- ঋণ নতুন `loans` / `loan_repayments` টেবিল ও খাতায় `loan_in` / `loan_out`। আসল লাভে ধরা হয় না; সুদ সাধারণ খরচ ("Loan interest" ধরন, প্রথমবার নিজে তৈরি), তাই রিপোর্ট ও লাভের কোনো নিয়ম বদলায়নি। `finance-summary`-র `financingNet`-এ ঋণের আসল যোগ হলো, যাতে লাভ-নগদ অভেদ ঠিক থাকে।
- ব্যালেন্সশিট জমা রাখা হয় না, রেকর্ড থেকে বের হয়। পুরনো তারিখে টাকা/বাকি/দেনা এখনকার সক্রিয় রেকর্ড থেকে, স্টক FIFO batch event থেকে (বিদ্যমান `stockValueAt`); পরের সংশোধনে গরমিল হলে `check.difference`-এ দেখানো হয়, লুকানো হয় না।
- নতুন অনুমতি নেই: `capital.view` / `capital.manage` (owner-only)। গাড়ি, গোডাউন (স্থায়ী সম্পদ) মালিকের কথায় বাদ।

## রসিদ ও ভাউচার (২০২৬-১২-২৪, মালিক অনুমোদিত)

- কমিশন প্রাপ্তি (`COM-`) ও হাতে দেওয়া খাতার এন্ট্রি (`VCH-`) এখন নম্বর পায় (`DocumentCounterService`, সেভের একই transaction-এ); পুরনো সারি migration-এ তারিখের ক্রমে নম্বর পেয়েছে। অন্য খাতার সারির `code` `null`, তাদের নম্বর উৎস দলিলে।
- প্রিন্টের `?all=true`: রিপোর্টের একই সীমা (২০০০ সারি, `report-window.ts`)। স্টেটমেন্টের চলতি ব্যালেন্স (`balanceAfter`) সার্ভারে গোনা হয়, কোনো কলামে জমা নয়; কোনো হিসাবের নিয়ম বদলায়নি।
- কম্বাইন্ড রিপোর্টের বিনিয়োগ/ঋণ/ট্রান্সফার লাইন ও অ্যাকাউন্ট ব্যালেন্স ব্যবসার খাতা থেকে (ক্যাশ বুকের সঙ্গে মেলে); আগের কোনো মোট বা লাভের হিসাব বদলায়নি। বিনিয়োগ রিপোর্ট `capital.view` (মালিক-স্তর)।
- **২০২৬-১২-২৩:** `reports/customers/:id` ও `reports/suppliers/:id` (একজনের পুরো হিসাব) নতুন, শুধু পড়া; টেবিল বা টাকার নিয়মে বদল নেই। যোগফল সার্ভারে, অংশগুলো প্রতিটার নিজের অনুমতিতে।

## ২০২৬-১২-২৩: সব route-এ IP-ভিত্তিক rate limit (নিরাপত্তা পর্যালোচনা)

- নতুন `GlobalRateLimitGuard` (সব route-এ প্রথম guard, `AttemptTracker`-এর মতো in-memory): এক IP প্রতি মিনিটে `API_RATE_LIMIT` (ডিফল্ট ৩০০)-এর বেশি অনুরোধ করলে 429 `RATE_LIMITED`। লগইন/পাসওয়ার্ড বদল/ইউজার-খোঁজের নিজস্ব `@Throttle` সীমা অপরিবর্তিত, তার আগে এটা চলে।
- **`NODE_ENV=test`-এ বন্ধ:** e2e টেস্টে একই IP থেকে এক মিনিটে ৩০০-র বেশি অনুরোধ স্বাভাবিক (অনেক টেস্ট ফাইল একই app instance ব্যবহার করে); CI সবুজ রাখতে শুধু test-এ এই guard বন্ধ, development ও production-এ সক্রিয়।
- Request body-র আকার: Express/body-parser-এর ডিফল্ট ১০০kb সীমা আগে থেকেই আছে (কোনো বদল লাগেনি); 413 `PAYLOAD_TOO_LARGE` আগে থেকেই ম্যাপ করা (`exception.filter.ts`)।
- `npm audit`-এ critical/high কয়েকটা পাওয়া গেছে (`cross-spawn`, `mysql2`, `minimatch`, `effect`) — সবই `eslint`/`prisma` CLI-র dev-টাইম transitive dependency, চলমান সার্ভারে কখনো লোড হয় না; `--force`/`--legacy-peer-deps` ছাড়া এখন ঠিক করার উপায় নেই, তাই রিপোর্টে রাখা হলো, কোড বদলানো হয়নি।

## ২০২৬-১২-২৩: "Zisan Enterprise" → "Zisan Traders" নামকরণ (মালিক অনুমোদিত)

- জিসান ব্যবসার `nameEn`/`nameBn`/`cardHeading` → "Zisan Traders"/"জিসান ট্রেডার্স"। principalSupplier **BSRM Steels Ltd অপরিবর্তিত** (এটাই মূল সরবরাহকারী/কোম্পানি, যা এই ব্যবসা ডিলার করে)।
- slug `zisan-enterprise` → `zisan-traders` (মালিকের পছন্দ): URL `/b/zisan-traders/...` হবে; পুরনো bookmark আর কাজ করবে না। ডেটা `business_id`-ভিত্তিক, slug বদলে ডেটা হারায় না।
- base reset `businesses` টেবিল রাখে আর seed `ON CONFLICT (slug) DO NOTHING` — তাই শুধু seed বদলালে বিদ্যমান DB-র সারি বদলাত না। নতুন data-only migration (`20261224100000_rename_zisan_traders`) বিদ্যমান সারি `WHERE slug='zisan-enterprise'` আপডেট করে, `db:deploy`-তে auto। schema বদল নেই, তাই `db:check` পরিষ্কার থাকে।

## ২০২৬-১২-২৩: base reset-এর পর auto re-seed (মালিক অনুমোদিত)

- `reset-business-data.mjs` এখন **আসল delete** (`--yes-delete-all-business-data`) সফল হলে নিজেই `seed.mjs` ও `consistency-check.mjs` চালায় (প্রতিটা আলাদা process)। ফলে মূল সরবরাহকারী (BSRM) সবসময় আপনা থেকেই ফিরে আসে — আলাদা করে `npm run db:seed` মনে রাখতে হয় না। dry run (ডিফল্ট) কিছুই delete বা seed করে না। reset-এর CONFIRM_DB_HOST গার্ড অপরিবর্তিত।

## ২০২৬-১২-২৩: ছাপার লেটারহেড প্রতি ব্যবসায় আলাদা (মালিক অনুমোদিত)

- ইনভয়েস/ভাউচার/রিপোর্টের মাথার লেখা (ছাপার নাম, প্রোপ্রাইটর, কী কারবার, ডিস্ট্রিবিউটরশিপ, ঠিকানা, ফোন) কোডে নয় — প্রতিটা ব্যবসার নিজের, মালিক Settings থেকে বসান। জেসান এন্টারপ্রাইজ, পিআর ট্রেড, জিসান ট্রেডার্স — প্রত্যেকের কাগজের প্যাড আলাদা, ছাপাও আলাদা।
- সংরক্ষণ ব্যবসার `config` JSONB-র `letterhead`-এ (dashboard preferences যেভাবে আছে), তাই **migration লাগেনি** এবং নতুন লাইন যোগ করতেও লাগবে না। schema বদল নেই।
- `src/core/letterhead/` — core-এ, কারণ "ছাপার মাথা" কোনো একটা ব্যবসার ধরনের নিয়ম নয়; কোনো ব্যবসার নাম বা লেখা কোডে নেই, শুধু ঘরের আকার।
- `GET` যেকোনো সদস্যের (`@AnyBusinessMember()`): বিক্রয়কর্মীও ডেলিভারি স্লিপ ছাপেন, স্লিপে মাথা লাগে। `PUT` শুধু `settings.manage` (owner-only), কারণ এটা বাইরের লোক যা দেখে তাই বদলায়।
- `PUT` পুরো মাথা বদলে বসায় (PATCH নয়): ফর্মে যা দেখা যাচ্ছে ঠিক তাই ছাপবে — আধা-বসানো অবস্থা হবে না। কিছু বসানো না থাকলে সব `null`, frontend তখন ব্যবসার নিজের নাম ছাপে (পুরনো আচরণ)।
- seed-এ কোনো আসল ঠিকানা বা ফোন বসানো হয়নি: seed `ON CONFLICT DO NOTHING`, তাই চালু DB-তে কাজেও লাগত না, আর আসল ব্যবসার তথ্য git-এ রাখার দরকার নেই। মালিক প্রতি ব্যবসায় একবার Settings-এ বসাবেন।

## ২০২৬-১২-২৩: ব্যালেন্সশিটের লেনদেনে `all=true` (মালিকের নির্দেশ)

- `balance-sheet/transactions` এখন অন্য তালিকার মতো `all=true` নেয় (`PrintFlag`, `rowWindow`, `pageInfo`): PDF-এ প্রতিটা লেনদেন, সর্বোচ্চ ২০০০, বেশি হলে `REPORT_TOO_LARGE`। `all` ছাড়া উত্তর আগের মতোই; schema ও হিসাব বদলায়নি।

## ২০২৬-১২-২৩: প্রথম ব্যবসার নাম "Akij Cement Company Ltd." → "Jesan Enterprise" (মালিকের নির্দেশ)

- ব্যবসার `nameEn`/`nameBn` ও `cardHeading` → "Jesan Enterprise"/"জিসান এন্টারপ্রাইজ" (বাংলা বানান frontend-এর `dashboard.cardHeading`-এর সঙ্গে এক)। আগে কার্ডের শিরোনাম frontend-এর ডিফল্ট লেখা থেকে আসত, এখন ব্যবসার নিজের।
- principalSupplier **Akij Cement Company Ltd. অপরিবর্তিত** (যে কোম্পানির মাল এই ব্যবসা ডিলার করে); তাই কার্ডের দ্বিতীয় লাইনে ও topbar-এর switcher-এ সেটাই থাকে, অন্য দুই ব্যবসার মতোই।
- slug `akij-cement` অপরিবর্তিত: মালিক শুধু নাম বদলাতে বলেছেন, URL বদলালে পুরনো bookmark ভাঙত।
- বিদ্যমান সারি বদলায় data-only migration `20261224110000_rename_jesan_enterprise` (`db:deploy`-তে নিজে চলে)। schema বদল নেই।

## ২০২৬-১২-২৩: project-level agent skill `performance-optimization` (মালিকের নির্দেশ)

- `.claude/skills/performance-optimization`, `addyosmani/agent-skills` থেকে হুবহু; উৎস, commit ও লাইসেন্স `.claude/skills/README.md`-তে।
- `addyosmani/web-quality-skills`-এর `performance` নয়: সেটা শুধু ব্রাউজারের গতি নিয়ে। এটাতে backend-এর N+1, `EXPLAIN ANALYZE`, index, connection pool ও cache আছে।
- skill আর CLAUDE.md-র নিয়মে অমিল হলে CLAUDE.md মানা হবে (যেমন skill-এর N+1 সমাধান `include`, কিন্তু ব্যবসা-ডেটায় অন্য টেবিলের `include` নিষেধ)।

## ২০২৬-১২-২৪: DB connection idle timeout + slow-query log (পারফরম্যান্স প্ল্যান, Phase 1, মালিক অনুমোদিত)

- `PrismaService`-এর pool config-এ `idleTimeoutMillis: 240_000` (৪ মিনিট) যোগ হলো, যাতে Neon-এর pooler-side idle close-এর আগেই client নিজের অলস কানেকশন বন্ধ করে — সার্ভারের বন্ধ করা কানেকশন ক্লায়েন্ট আর হাতে না পায়।
- `PrismaClient`-এ `log: [{ emit: 'event', level: 'query' }]` যোগ হলো; `$on('query', ...)` দিয়ে ১০০ms-এর বেশি সময় নেওয়া query-র duration ও query text লগ হয় (`Logger.warn`), **`params` কখনো লগ হয় না** (টাকা/ফোন/নাম লগে না যাওয়ার নিয়ম অনুযায়ী)। `raw` ফিল্ডের টাইপ `PrismaClient<'query'>` করা হলো যাতে `$on`-এর event টাইপ ঠিকভাবে infer হয়।
- শুধু dashboard overview-র query-সংখ্যা কমানো বা report-এর date range বদল — এই দুটো আলাদা, পরের ধাপের কাজ; এই commit-এ ছোঁয়া হয়নি।

## ২০২৬-১২-২৪ (২): `dashboard/overview`-এর query ৮৯ → ২৬ (পারফরম্যান্স প্ল্যান, ধাপ ২, মালিকের নির্দেশ)

- **কারণ:** চার window (আজ, মাস, তুলনার মাস, অর্থবছর) একে অন্যের ভেতরে পড়ে, অথচ প্রতিটা window একই টেবিল আলাদা করে পড়ত। দূরের ডাটাবেসে প্রতিটা query এক round trip।
- **নকশা:** `DashboardReads` (`dashboard.reads.ts`) এক অনুরোধে প্রতিটা টেবিল একবার, দিন ধরে `groupBy` করে পড়ে; প্রতিটা window নিজের দিনগুলো `Decimal`-এ যোগ করে। এক অনুরোধ শেষে বস্তুটা মুছে যায়: summary table বা cache নেই (মালিকের নির্দেশ), migration নেই। টাকার সূত্র, তারিখের সীমা ও উত্তরের আকার অপরিবর্তিত। core ৩৩ → ৮, finance ৫৬ → সর্বোচ্চ ২১।
- **প্রতি window-তে এখনো আলাদা:** ডেলিভারির লাইনের কেনা-দাম আর ব্যাচ-বণ্টনের দাম। এদের তারিখ `deliveries`-এ, আর Prisma-র `groupBy` অন্য টেবিলের কলামে হয় না; raw SQL-এ আরও ~৮টা কমত, কিন্তু module-এ raw SQL-এর নিষেধ (`CLAUDE.md`) ভাঙিনি।
- **`allocation_date` দিয়ে group নয়:** ডেলিভারির তারিখ সংশোধন হলে এই কলাম পুরনো তারিখেই থাকে, তাই স্টকের মূল্য ভুল হতো। টেস্টে এই ঘটনা আছে।
- **প্রমাণ:** `test/dashboard-overview-figures.e2e-spec.ts` বদলের আগের কোডের পুরো উত্তর snapshot-এ আটকে রাখে (বিক্রি, আংশিক ফেরত, void, তারিখ বদল, দাম-অজানা বস্তা, হাতে লেখা মাস), আর query-সংখ্যার সীমাও।
- **মাপ (১ লাখ ডেলিভারির perf seed, লোকাল, মধ্যমান):** দুই ভাগ একসঙ্গে ২৯১ → ১৭৭ ms; প্রতি query-তে ২০ ms দূরত্ব বসিয়ে ৪৩৩ → ২১৮ ms।
- **সীমা:** খুব লম্বা একক window ("সব সময়") দিনওয়ারি সারি আনে (বছরে সর্বোচ্চ ৩৬৫টা), তাই `kpis` সব-সময়ে ১৫ → ২৪ ms; লক্ষ্যমাত্রার (২০০ ms) অনেক ভেতরে।

## ২০২৬-১২-২৪ (৩): ডেলিভারির তারিখ সংশোধনে 500 (বাগ, মালিকের নির্দেশে ঠিক)

- **কারণ:** একটা ডেলিভারির তারিখ আরেকটার ওপারে গেলে কোন বস্তা কোন ব্যাচ থেকে গেছে তা অদলবদল হয়; এক লাইনের খরচ যতটা বাড়ে, অন্যটার ঠিক ততটাই কমে, তাই `cogs_delta` ও `stock_value_delta` দুটোই ০। অদলবদলের `adjustment` allocation-এর একটা `inventory_cost_corrections` সারি লাগেই (`delivery_item_allocations_adjustment_check`), কিন্তু `inventory_cost_corrections_delta_check` শূন্য সারি নিত না। ফলে পুরো সংশোধন rollback হয়ে 500 আসত; ভুল ডেটা কখনো লেখা হয়নি।
- **ঠিক:** migration `20261224120000_cost_neutral_corrections` শুধু `delta_check` বাদ দেয়। কোনো টেবিল, কলাম, সারি বা টাকার হিসাবের নিয়ম বদলায়নি। "কিছুই না বদলালে সারি নয়" নিয়মটা কোডে আছে (`InventoryCostingService`) এবং টেস্টে বাঁধা।
- **বিকল্প যা নিইনি:** allocation না লেখা (তাহলে ব্যাচের বাকি আর allocation মিলত না), বা সংশোধন-সারি ছাড়া `adjustment` লেখা (কারণ ও কে করেছে, সেই audit হারাত)।

## ২০২৬-১২-২৪ (৪): বিক্রি পাতার কার্ড এক উত্তরে, `GET orders/summary` (পারফরম্যান্স, পেজ ১, মালিক অনুমোদিত)

- **কারণ:** বিক্রি পাতার ছয়টা কার্ডের জন্য ১০টা অনুরোধ যেত (রিপোর্ট ৪, অর্ডার ৩, ডেলিভারি ৩), মোট ৬২টা query। এখন এক অনুরোধ, ৩টা query (সাইন-ইন যাচাই বাদে): অর্ডার, ডেলিভারি ও হাতে লেখা মাস একবার করে, দিন ধরে `groupBy`; আজ/মাস/অর্থবছর/সব মিলিয়ে ওই দিনগুলো থেকে `Decimal`-এ যোগ (`SalesSummaryService`, `summaryWindows`)।
- **হিসাব অপরিবর্তিত:** টাকা = `reports/sales`, সংখ্যা = তালিকার `total` (বাতিলসহ, আগের মতোই)। `test/sales-summary.e2e-spec.ts` আগের দশ উত্তরের snapshot-এর সঙ্গে মেলায়: তিন অর্থবছর, ফেরত, void, তারিখ বদল, হাতে লেখা মাস, পাশের ব্যবসা। পুরনো endpoint-গুলো অপরিবর্তিত।
- **অনুমতি আগের মতো:** যে তালিকা বা রিপোর্টের সংখ্যা, তারই অনুমতি (`sale.view.*`, `delivery.view`, `report.view`); না থাকলে সেই অংশ পড়াই হয় না।
- **window সার্ভারে ঠিক হয়**, ব্যবসার সময়-অঞ্চলে; আগে ব্রাউজার পাঠাত।
- **index বা migration নেই:** `EXPLAIN ANALYZE`-এ (১ লাখ ডেলিভারি) covering index-এ ১৩.৫ → ১২.৬ ms, প্রতিটা save-এর বাড়তি খরচের তুলনায় কিছু নয়। summary table বা server cache-ও নেই (মালিকের নির্দেশ)।
- `test/page-books.ts` বাকি পেজগুলোর (কেনা, আদায়, ব্যালেন্সশিট, মূলধন) একই ধরনের টেস্টেও ব্যবহার হবে।

## ২০২৬-১২-২৪ (৫): কেনা পাতার কার্ড এক উত্তরে, `GET purchases/summary/windows` (পারফরম্যান্স, পেজ ২, মালিক অনুমোদিত)

- কার্ডের জন্য `purchases/summary` চারবার ডাকা হতো (৮ query, সাইন-ইন যাচাই বাদে); এখন এক অনুরোধে ২টা: সক্রিয় কেনা দিন ধরে `groupBy`, আর হাতে লেখা মাস। window-গুলো বিক্রি পাতার মতোই `summaryWindows` থেকে, সার্ভারে।
- পুরনো `purchases/summary?from=&to=` অপরিবর্তিত রইল: যেকোনো তারিখ-সীমার জন্য, আর টেস্ট নতুন উত্তর ওটার সঙ্গেই মেলায় (`test/purchases-summary.e2e-spec.ts`)।
- migration বা index নেই: covering index-এ কেনার এই query উল্টো ধীর হয়েছিল (১১.৮ → ২০.২ ms)।

## ২০২৬-১২-২৪ (৮): পুঁজি ও ফান্ড পাতায় প্রতিটা টেবিল একবার (পারফরম্যান্স, পেজ ৫, মালিক অনুমোদিত)

- `GET fund/position`: ১৩ query থেকে ৯। পুরো খাতা দুইবার যোগ হতো (মোট ফান্ডের জন্য একবার, পদ্ধতিভিত্তিক আরেকবার); এখন একবারের যোগফল থেকেই দুটো। পুঁজি ও ঋণের লেনদেনও এক query-তে। অগ্রিম = বাকি − সবার ব্যালেন্সের যোগফল।
- উত্তরের কোনো ঘর বা হিসাব বদলায়নি (`test/fund-figures.e2e-spec.ts`-এ আগের উত্তরের snapshot)। migration বা index নেই।
- **জানা সীমা, ইচ্ছা করে ছোঁয়া হয়নি:** এই পাতার দায়ে ব্যাংক/ব্যক্তির ঋণ (`loans`) ধরা নেই, ব্যালেন্সশিটে আছে। তাই ঋণ বাকি থাকলে এখানে `netWorth`, `retained` আর লাভ-যাচাইয়ের `difference` ততটা বেশি দেখায়। এটা হিসাবের নিয়ম বদল, মালিকের সিদ্ধান্ত লাগবে।

## ২০২৬-১২-২৪ (৬): আদায় পাতার কার্ড এক উত্তরে, তালিকায় গ্রাহকের বাকি (পারফরম্যান্স, পেজ ৩, মালিক অনুমোদিত)

- **কার্ড:** `reports/collections` চারবার ডাকা হতো (৩২ query); এখন `GET collections/summary`-তে ২টা (সাইন-ইন যাচাই বাদে): সক্রিয় আদায় দিন ধরে `groupBy`, আর হাতে লেখা মাস। অনুমতি রিপোর্টের মতোই `report.view`। হাতে লেখা মাস শুধু মোট আদায়ে, গাড়ি ভাড়ায় নয় (আগের মতো)।
- **বাকি:** তালিকার প্রতিটা সারির জন্য আলাদা `customers/:id` যেত (১০টা অনুরোধ)। এখন `GET collections`-এর `customer.currentBalance`-এ আসে, গ্রাহকের নাম পড়ার একই query-তে। দুটো অনুমতিই লাগে, আগে যেমন লাগত: `customer.view` (service-এ) ও `customer.due.view` (`@VisibleWith`)। একক আদায়ের উত্তরে ঘরটা নেই।
- `test/collections-summary.e2e-spec.ts` আগের উত্তরগুলোর snapshot-এর সঙ্গে মেলায়। পুরনো endpoint-গুলো অপরিবর্তিত।
- migration বা index নেই: covering index-এ ১৩.৯ → ১২.০ ms মাত্র।

## ২০২৬-১২-২৪ (৭): ব্যালেন্সশিটের query অর্ধেক (পারফরম্যান্স, পেজ ৪, মালিক অনুমোদিত)

- **কারণ:** দুই দিনের অবস্থা আলাদা করে, একটার পর একটা হিসাব হতো, আর প্রতিবার সব টেবিল শুরু থেকে পড়া হতো (৫২ query)। পরের দিনের ভেতরে আগের দিনের সবই আছে, তাই এখন বড় টেবিল দুই দিনের **মাঝের অংশটুকু** আলাদা যোগ হয়ে আগেরটার সঙ্গে বসে, ছোট টেবিল (পুঁজি, ঋণ, ব্যবসার মধ্যে লেনদেন) দিন ধরে একবার।
- **হিসাব অপরিবর্তিত:** লাভের সূত্র এখন এক জায়গায় (`profitOf`), `financeSummary` ও ব্যালেন্সশিট দুটোই সেটা ব্যবহার করে; বিক্রি, খরচ ও কমিশন আসে ব্যালেন্সশিটের নিজের পড়া সারি থেকে, বস্তার খরচ ও স্টকের দাম `DashboardService.costsAt` থেকে; টেস্টে `financeSummary`-র সঙ্গে মেলানো (অজানা দামের বস্তা বিক্রি, ২০০০ সালের আগের ভুল তারিখসহ)।
- **তালিকা:** এক পাতার দশ সারিতে যে ধরনের দলিল নেই, তার টেবিল আর পড়া হয় না (আগে সব সময় আট ধরনের ১৪টা query)।
- **`GET balance-sheet/totals`:** নিচের "বিক্রি ও কেনা" লাইনের জন্য দুটো তালিকা (৬ query) আনা হতো, এখন ২টা যোগফল।
- `test/page-books.ts`-এ `openMoney` (পুঁজি, ঋণ, খরচ, পরিশোধ, কমিশন, হাতে লেখা এন্ট্রি, স্টক গণনা); `test/balance-sheet-figures.e2e-spec.ts` আগের উত্তরের snapshot রাখে। migration বা index নেই।

## ২০২৬-১২-২৪ (৯): পুঁজি ও ফান্ড পাতার দায়ে ব্যাংক/ব্যক্তির ঋণ (হিসাবের নিয়ম বদল, মালিক অনুমোদিত)

- ধার করা টাকা ফান্ডে ঢুকত কিন্তু দেনায় ধরা হতো না, তাই `netWorth` ও `retained` বাকি ঋণের সমান বেশি দেখাত আর লাভ-যাচাই মিলত না ((৮)-এর জানা সীমা)। এখন `liabilities.bankLoan` = সক্রিয় ঋণ − শোধ করা আসল, ব্যালেন্সশিটের একই সূত্র; টেস্টে দুই পাতার দায়, মালিকের অংশ ও পার্থক্য হুবহু বাঁধা।
- **`safeToMove` বদলায়নি** (ফান্ড − সরবরাহকারীর দেনা): মেয়াদি ঋণ আজই শোধ করতে হয় না, আর এটা বদলানো আলাদা সিদ্ধান্ত।
- আরও দুটো যোগফল query (`loans`, `loan_repayments`), একই সঙ্গে চলে। migration নেই।

## ২০২৬-১২-২৪ (১০): Settings থেকে পূর্ণ ব্যাকআপ (PDF ও Excel), মালিক অনুমোদিত

- **কী:** `POST /admin/backup` সব ব্যবসার সব হিসাব এক ZIP-এ দেয়, প্রতি ব্যবসায় একটা PDF ও একটা Excel; `GET` বলে শেষবার কখন নেওয়া হয়েছে। software-এ ফেরানোর ফাইল নয়, হাতে হিসাব চালানোর ফাইল। টেবিল বা হিসাবের নিয়ম বদলায়নি, migration নেই।
- **সংখ্যা মেলে:** সব এক RepeatableRead snapshot-এ পড়া; প্রথম পাতার প্রতিটা লাইন `GET balance-sheet`-এর সমান, প্রতিটা খাতার শেষ ব্যালেন্স হিসাবের এখনকার ব্যালেন্সের সমান (টেস্টে বাঁধা)।
- **নিরাপত্তা:** শুধু platform owner ও নিজের পাসওয়ার্ড (রিসেটের একই লক, `PasswordConfirmation`-এ এক জায়গায়); পাসওয়ার্ড বা session ফাইলে নেই; কে কখন নিলেন audit-এ, পাঠানো শুরুর আগেই। "শেষ ব্যাকআপ" গোনা হয় শুধু পুরোটা পাঠানো হলে।
- **নতুন টেবিল বাদ পড়বে না:** `backup-data.spec.ts` প্রতিটা `DEALERSHIP_TENANT_MODELS` হয় পড়া হচ্ছে নয়তো কারণসহ `LEFT_OUT_OF_BACKUP`-এ আছে কি না দেখে। পড়া হয় `prisma.client`-এর এক transaction-এ (সব ব্যবসার একই মুহূর্ত চাই, তাই `forBusiness` নয়); `businessId` ছাড়া query তবু ত্রুটি দেয়।
- **প্যাকেজ:** PDF-এ `pdfkit@0.21.0` (বাংলা যুক্তাক্ষর ঠিক আসে, Hind Siliguri ফন্ট, OFL)। ZIP ও Excel **নিজের ছোট লেখক** (`zip-stream.ts`, Node-এর `zlib`-এ; `backup-excel.ts`): `fflate`-এর streaming ZIP-এর দুই header-এ চিহ্ন মেলে না, তাই LibreOffice তার Excel খুলত না (`fflate@0.8.4` শুধু টেস্টে ফাইল পড়তে): প্ল্যানের `write-excel-file` পুরো ফাইল মেমরিতে বানায়, ১ লাখ বিক্রিতে ৩.৫ GB লেগেছিল ও server ৩০ সেকেন্ড আটকে ছিল; `exceljs`-এর নির্ভরতায় জানা দুর্বলতা।
- **মাপ (১ লাখ অর্ডার + ডেলিভারি + আদায়, ~৮ লাখ সারি):** ৩০–৪৭ সেকেন্ড, ১৬ MB, সর্বোচ্চ ৮০০–৯২০ MB মেমরি। তাই শুরুর আগে সারির আন্দাজ (`BYTES_PER_ROW`) থেকে মেমরি না কুলালে 409 `BACKUP_TOO_LARGE`; নইলে ছোট সার্ভার পুরো software-সহ পড়ে যেত।
- **PDF-এর সীমা ২০ হাজার লাইন** (~৬০০ পাতা): তার বেশি হলে সাম্প্রতিক লাইন, আগের জেরসহ; Excel-এ সবসময় সব।

## ২০২৬-১২-২৪ (১১): পুরনো "BSRM Rod" ব্যবসার সারি মোছা (মালিক অনুমোদিত)

- **কারণ:** `bsrm-rod` ছিল এখনকার Zisan Traders-এর প্রথম নাম (২০২৬-১২-১৪)। seed-এ নাম বদলালেও production-এ আগের সারিটা থেকে যায়, আর পূর্ণ ব্যাকআপ প্রতিটা সারির ফাইল বানায়, তাই চতুর্থ একটা ফোল্ডার আসত। ব্যাকআপে নিষ্ক্রিয় ব্যবসা বাদ দেওয়া হয়নি: তাতে আসল হিসাব চুপচাপ বাদ পড়তে পারত।
- **কীভাবে:** data-only migration `20261224130000_remove_unused_bsrm_rod` (`db:deploy`-তে নিজে চলে)। সারির সঙ্গে শুধু আপনা থেকে তৈরি জিনিস যায়: মূল সরবরাহকারী, খরচের ধরন, রোলের অনুমতি, ইউজারের প্রবেশাধিকার, নম্বরের কাউন্টার।
- **সুরক্ষা:** `businesses`-কে নির্দেশ করা বাকি প্রতিটা টেবিল (তালিকা ডাটাবেসের foreign key থেকে) দেখা হয়; একটাতেও সারি থাকলে, বা সরবরাহকারীতে টাকা বা মানুষের যোগ করা কিছু থাকলে, কিছুই মোছে না আর deploy-ও আটকায় না। "কিছুই মোছা নয়" নিয়মের এই একবারের ব্যতিক্রম শুধু অব্যবহৃত সারির জন্য।

## ২০২৬-১২-২৪ (১২): মালিকের Windows ও Mac-এ নিজে থেকে ব্যাকআপ, মালিক অনুমোদিত

- **কী:** `src/pc-backup` + `pc-backup/`: প্রতিদিন ঠিক করা সময়ে (ডিফল্ট ২১:০০) Settings-এর একই PDF ও Excel কম্পিউটারের "Jesan Backup" ফোল্ডারে। দুই system-এ একই program; আলাদা শুধু installer (`install.ps1` → Task Scheduler, `install.sh` → launchd)।
- **ফাইল কম্পিউটারেই তৈরি হয়**, Render-এ নয়: ছোট server-এর মেমরির সীমা (`BACKUP_TOO_LARGE`) এখানে নেই। পড়ার কোড একটাই (`BackupReader`)।
- **সময়:** system প্রতি আধা ঘণ্টায় জিজ্ঞেস করে "বাকি আছে?" (`isDue`), তাই বন্ধ বা offline থাকলে পরে নিজেই নেয়, ব্যর্থ হলে আবার চেষ্টা করে।
- **ডাটাবেসের অধিকার:** প্রতি কম্পিউটারের আলাদা login (`pc_backup_<৮ অক্ষর>`), সবাই `pc_backup` দলে। দল পড়তে পারে শুধু ব্যাকআপের টেবিল (`BackupSource.tables`) ও ইউজারের নাম; ইমেইল, ফোন, পাসওয়ার্ডের hash, session, audit নয়; লিখতে পারে শুধু `record_pc_backup()` দিয়ে "ব্যাকআপ হয়েছে" (SECURITY DEFINER function, নতুন টেবিল বা কলাম নেই)। টেস্ট এই অধিকারেই পুরো ব্যাকআপ নেয়, তাই নতুন টেবিল `BACKUP_TABLES`-এ না লিখলে টেস্ট ভাঙে।
- **নতুন version-এ নতুন টেবিল এলে** server চালু হওয়ার সময় দলের অধিকার মেলায় (`BackupRoleService`); কম্পিউটারে কিছু করতে হয় না।
- **মালিকের ডাটাবেসের ঠিকানা** বসানোর সময় একবার লাগে (login বানাতে), কোথাও জমা হয় না। সীমিত login-এর ঠিকানা কম্পিউটারের নিজের user-এর ফোল্ডারে থাকে।
- **নিজে থেকে update:** `main`-এ CI সবুজ হলে GitHub release `pc-backup`-এর ফাইল বদলায়; program ব্যাকআপের আগে checksum মিলিয়ে নতুনটা নেয়, না পেলে আগেরটায় চলে। repo private করলে এই নামানো বন্ধ হবে: তার আগে অন্য জায়গা ঠিক করতে হবে।
- **রাখা:** শেষ ৩০টা দিনের ও শেষ ১২টা মাসের শেষ ব্যাকআপ; দিন গোনা ব্যাকআপ ধরে, ক্যালেন্ডার ধরে নয়, তাই মাসখানেক বন্ধ থাকলেও কিছু মোছে না। মোছে শুধু নিজের লেখা ফাইল।
- **প্যাকেজ:** `esbuild@0.28.2` (dev), program এক ফাইলে বাঁধতে। Node.js `v22.24.0` nodejs.org থেকে, checksum installer-এ লেখা।
- **CI:** `pc-backup` job আসল Windows ও Mac-এ command দিয়ে বসায়, system-এর scheduler দিয়ে ব্যাকআপ নেওয়ায় ও update দেখে।

## ২০২৬-১২-২৪ (১৩): সব সরবরাহকারীর মোট বাকি ও লেনদেন (মালিকের অনুরোধ)

- **কী:** `GET suppliers/summary` (এখনকার মোট) আর `reports/combined`-এ `suppliers` (সময় ধরে, সরবরাহকারী-ওয়ারি)। টাকার কোনো নিয়ম বা টেবিল বদলায়নি; জমানো ব্যালেন্স আর active কেনা/পেমেন্ট থেকেই পড়া।
- **বাকি ও অগ্রিম আলাদা**, গ্রাহকের `dueAtEnd`/`advanceAtEnd` ও Fund পাতার `supplierPayable`-এর একই নিয়মে, নিষ্ক্রিয় সরবরাহকারীসহ; তাই সব পাতায় এক সংখ্যা।
- **অনুমতি পুরোটাই `supplier.due.view`:** একই অনুমতিতে প্রতিটা সরবরাহকারীর কেনা ও পরিশোধ আগে থেকেই দেখা যায়, তাই নতুন কিছু খোলে না।

## ২০২৬-১২-২৪ (১৪): সরবরাহকারীর credit limit এখন বাকিতে কেনা আটকায় (মালিকের নির্দেশ)

- **আগের সিদ্ধান্ত বদল:** ২০২৬-১২-১৫-তে `Supplier.creditLimit` শুধু তথ্যের জন্য ছিল। এখন কেনার বাকি অংশ যোগ হয়ে `currentBalance` সীমা ছাড়ালে 409 `SUPPLIER_DUE_TOO_LARGE`। মালিকসহ কারো override নেই; দরকার হলে আগে সীমা বাড়াতে হয় (কারণসহ, audit-এ থাকে)। সীমা না থাকলে (`null`) আগের মতোই।
- **শুধু নতুন বাকি গোনা হয়:** নগদ কেনা, বা বাকি কমায় এমন সংশোধন কখনো আটকায় না, আগে থেকেই সীমার উপরে থাকলেও; নইলে সীমা কমানোর পর ভুল ঠিক করার পথ বন্ধ হতো। সংশোধন ও অনুমোদনেও একই যাচাই; অনুরোধের preview-তে আগে থেকেই নোট থাকে।
- **পরিশোধ বাতিল বা সংশোধন আটকায় না:** `supplier_payments` বাতিলে বাকি বেড়ে সীমা ছাড়াতে পারে, কিন্তু সেটা কেনা নয়, ভুল রেকর্ড ঠিক করা।
- **একসাথে দুই কেনা:** যাচাই হয় সরবরাহকারীর সারি লক করে, একই transaction-এ (পণ্যের লকের আগে)। সংশোধনেও এখন সরবরাহকারীর লক আগে।
- **নতুন code, `CREDIT_LIMIT_EXCEEDED` নয়:** ওটা গ্রাহকের ডেলিভারির অর্থে প্রকাশিত। `details` শুধু `supplier.due.view` থাকলে, কারণ সীমা ও বাকি ওই অনুমতির ঘর। `field` নেই: বাকি আসে লাইন ও `paidAmount` মিলিয়ে, একটা ঘরের ত্রুটি নয়।
- **`dashboard/finance-summary`-তে `supplierCreditLimit`:** active সরবরাহকারীদের সীমার যোগ, `customerCreditLimit`-এর হুবহু নিয়মে। কোনো migration নেই।

## ২০২৬-১২-২৪ (১৫): স্টক-ইতিহাসে প্রতিটা কেনার দাম (মালিকের অনুরোধ)

- **কী:** `GET stock/:productId/movements`-এর সারিতে `purchaseUnitPrice`, `purchase_items` থেকে পড়া (নতুন টেবিল বা হিসাব নেই); শুধু `product.cost.view`-এ, তাই বিক্রয়কর্মী দেখেন না।
- **সংশোধন হলে এখনকার দাম**, আগেরটা নয়: কেনার পাতার সঙ্গে সবসময় মেলে, আর দাম সংশোধনে স্টকের আলাদা সারি হয় না।

## ২০২৬-১২-২৫: ব্যাংকের ধরন ও CC/OD লিমিট, তালিকায় নতুনটা আগে (মালিকের অনুমোদিত প্ল্যান)

- **`payment_accounts.account_type` ও `overdraft_limit`:** দুটোই শুধু ব্যাংক অ্যাকাউন্টে (CHECK)। ধরন নতুন অ্যাকাউন্টে বাধ্যতামূলক, পুরনোতে `null` (অনুমান করে বসানো হয়নি)।
- **লিমিট = শূন্যের কত নিচে নামা যায়।** যাচাই `FundService.assertCanSpend`-এ, তাই টাকা বের হওয়ার সব পথ এক নিয়মে; `fundControl` বন্ধ থাকলেও চলে, কারো override নেই। লিমিট না থাকলে আগের নিয়ম। একসাথে দুই খরচে ফান্ডের একই advisory lock।
- **নতুন code `ACCOUNT_LIMIT_INSUFFICIENT`, `FUND_INSUFFICIENT` নয়:** ওটা `fundControl`-এর অর্থে প্রকাশিত, আর করণীয় আলাদা (লিমিট বাড়ানো)। ব্যালেন্স বা লিমিট উত্তরে যায় না, কারণ খরচ যিনি লেখেন তিনি ক্যাশ বই না-ও দেখতে পারেন।
- **`block`-এ মোট ফান্ডের যাচাই:** লিমিট থেকে নেওয়া টাকা ব্যাংকের দেনা, অন্য থলির ঘাটতি নয়; নইলে CC ব্যবহার করলেই হাতের নগদ খরচও আটকে যেত।
- **লিমিট ব্যবহৃত টাকার নিচে নামানো যায়:** তখন শুধু নতুন টাকা বের হওয়া আটকায়, কমানো বা জমা নয়।
- **`bankOverdraft` দেনা** ব্যালেন্সশিট, `fund/position` ও ব্যাকআপে (তিনটা এক সংখ্যা, টেস্টে ধরা)। নিট সম্পদ বদলায় না। শুধু লিমিটওয়ালা অ্যাকাউন্টে, তাই আগের কোনো ব্যালেন্সশিটের অঙ্ক বদলায়নি।
- **জানা সীমা:** টাকা-ঢোকা এন্ট্রি (আদায়, কমিশন) বাতিল বা কমালে অ্যাকাউন্ট লিমিটের নিচে যেতে পারে, আগের মতোই আটকায় না: সেটা ভুল রেকর্ড ঠিক করা।
- **তালিকা এন্ট্রির ক্রমে (`id`/`createdAt` উল্টো), তারিখে নয়:** মালিকের কথা "শেষে যেটা যোগ হবে সেটা আগে"। ছাপা, স্টেটমেন্ট, খাতা, ক্যাশ বই, রিপোর্ট ও FIFO ব্যাচ তারিখের ক্রমেই। বাছাই-তালিকার জন্য `?sort=name`।
- **Index:** লেনদেনের টেবিলে নতুন লাগেনি (`id` UUID v7, বিদ্যমান index উল্টো পড়ে): ১ লাখ কেনায় প্রথম পাতা < ০.১ ms, সবচেয়ে পুরনো সপ্তাহের ফিল্টার ~৮ ms। `products`, `customers`, `suppliers`-এ `(business_id, created_at desc, id desc)`।
- **ভার্সন:** নতুন প্যাকেজ নেই।

## ২০২৬-১২-২৫: গ্রাহকের area বাছাই-যোগ্য তালিকা, ক্রম ও ফিল্টার (মালিকের অনুমোদিত প্ল্যান)

- **`area` ফ্রি-টেক্সট → `CustomerArea` টেবিল:** গ্রাহকের `area` (VarChar) বাদ, নতুন business-scoped `customer_areas` (`ProductCategory`-র হুবহু ধরন: `nameEn`, `nameBn`, `sortOrder`, `isActive`, `version`)। `customers.area_id` composite FK `(business_id, area_id) → customer_areas(business_id, id)` RESTRICT — অন্য ব্যবসার area বসানো যায় না।
- **পুরোনো ডেটা রক্ষা (migration `20261225183201_customer_area`):** প্রতি ব্যবসার distinct (trim, case-insensitive) area লেখা থেকে `customer_areas` সারি (sortOrder নামের অক্ষরক্রমে ০,১০,২০…), customer-দের `area_id` ম্যাপ, তারপর পুরোনো কলাম drop — এক migration-এ, ক্রম: table → add column → backfill → drop old।
- **নাম case-insensitive unique:** `(business_id, lower(name_en))` raw index (Prisma schema-য় প্রকাশযোগ্য নয়, তাই migration-এ হাতে) + নাম খালি নয় CHECK — ক্যাটাগরির মতোই। ডুপ্লিকেট → 409 `AREA_NAME_DUPLICATE`।
- **গ্রাহক তালিকার ডিফল্ট সাজানো `area`:** `area.sortOrder` অনুযায়ী দল (যে area আগে, তার গ্রাহক আগে), `areaId` দিয়ে একই area-র সারি একসাথে (দুই area-র একই নম্বর হলেও), ভেতরে `createdAt desc, id desc` (নতুন আগে), area-হীন শেষে। `sort=newest|name` ডিফল্ট দল উপেক্ষা করে। মালিকের কথা অনুযায়ী এটি "প্রতিটা তালিকা newest-first"-এর অনুমোদিত ব্যতিক্রম (শুধু গ্রাহকে)।
- **ফিল্টার:** `GET customers?areaId=<id>` — শুধু ওই area-র গ্রাহক (ভৈরব/কুলিয়ারচর)। Index `(business_id, area_id)`; area টেবিল ছোট, পাতা ১০ সারি, তাই relation-sort সস্তা।
- **অনুমতি:** area তালিকা `customer.view`, যোগ/বদল `customer.manage` (বিক্রয়কর্মীও — ইনলাইন তৈরির জন্য), নিষ্ক্রিয় `customer.deactivate` + কারণ (মালিক-স্তর) — কোনো নতুন অনুমতি নয়।
- **ব্যাকআপ:** `customer_areas` ব্যাকআপে পড়া হয় (master data) ও backup login-এ SELECT অধিকার; গ্রাহকের ঠিকানায় area নাম inline থাকে।
- **ভার্সন:** নতুন প্যাকেজ নেই।

## ২০২৬-১২-২৫ (২): সরবরাহকারীর উত্তরে `availableCredit` ও `creditUsagePercent` (KPI কার্ড, মালিকের নির্দেশ)

- **কী:** `SupplierResponse`-এ দুটো নতুন derived ঘর, UI-তে Supplier Details পাতার "ক্রেডিট সীমা" ও "অবশিষ্ট সীমা" কার্ডের জন্য। DB schema বদল নেই; `toResponse`-এ হিসাব হয়, `supplier.due.view` অনুমতির ছাঁকনিতে পড়ে।
- **হিসাব:** `availableCredit = creditLimit − currentBalance` (অগ্রিম ধনাত্মক ঘর বাড়ায়, over-limit হলে ঋণাত্মক); `creditUsagePercent = max(0, currentBalance) / creditLimit × 100`, এক দশমিক, কখনো শূন্যের নিচে না, over-limit হলে ১০০-র উপরেও দেখানো হয় যেন মালিক ভুল এন্ট্রি দেখতে পান। `creditLimit = null` বা `0` হলে `creditUsagePercent = null` (০/০-র অর্থ নেই)। `creditLimit = 0` হলে `availableCredit = -currentBalance` আসে (ব্যবসার ঐ সরবরাহকারীতে বাকিই নিষিদ্ধ)।
- **হিসাবের নিয়ম বদলায় না:** Balance Sheet, Fund Position ও Combined Report-এ সরবরাহকারীর বাকি আগের মতোই Liability (positive) বা Asset (advance)। `creditLimit` ও `availableCredit` কোনো ব্যালেন্সশিটের ঘর নয়, শুধু সরবরাহকারী-ভিত্তিক তথ্য।
- **কেন API-তে হিসাব হবে, ব্রাউজারে নয়:** টাকার হিসাব সবসময় সার্ভারে — `web/CLAUDE.md`-এ "টাকার হিসাব ব্রাউজারে নয়"; derived ঘরও একই নিয়মে, যাতে print, API consumer ও mobile একই সংখ্যা দেখে।

## ২০২৬-১২-২৫ (৩): `fund/position`-এ `bankOverdraftDetail` (মালিক অনুমোদিত)

- **jesan_web-এর Fund & Capital পেজে CC/OD লিমিট/নেওয়া/বাকির ভাঙন দেখানোর জন্য** `GET fund/position`-এর জবাবে নতুন ফিল্ড `bankOverdraftDetail: { limit, drawn, available } | null`। কোনো অ্যাকাউন্টে লিমিট না থাকলে `null`; `drawn` ঠিক `liabilities.bankOverdraft`-এর সমান, `available` একটা অ্যাকাউন্টের নিজের `available`-এর মতোই (limit + ব্যালেন্স, ক্রেডিটে থাকলে লিমিটের বেশিও ধরে)।
- **Balance Sheet-এ যোগ করিনি:** ওটা যেকোনো পুরনো তারিখ দেখাতে পারে, কিন্তু লিমিটের কোনো ইতিহাস রাখা হয় না (শুধু আজকের লিমিট জানা যায়), তাই পুরনো তারিখে এই ভাঙন ভুল দেখাতে পারত। `fund/position` শুধু আজকের অবস্থান দেখায়, তাই সমস্যা নেই।
- কোনো migration লাগেনি — ডেটা এমনিতেই `overdraftLimits()`/`bankOverdraft`-এর হিসাবে পড়া হয়।

## ২০২৬-১২-২৭: ক্যাশবুক দিনভিত্তিক বিস্তারিত (Day Detail)

- **নতুন endpoint `GET /b/:slug/cash-book/:date`** (`cashbook.view`): একটি নির্দিষ্ট দিনের সব ledger entries — `entriesIn`, `entriesOut`, `internalTransfers` আলাদা করে, opening/closing balance ও totals সহ। পাতাভাগ নেই (একদিনে সাধারণত ৫০-১০০ এন্ট্রির বেশি হয় না)।
- **কোনো নতুন permission নেই:** বিদ্যমান `cashbook.view` দিয়ে কাজ চলে।
- **Internal transfers আলাদা bucket-এ:** `method_transfer_in/out` entries — ব্যবসায় টাকা ঢোকা/বের না, শুধু পদ্ধতির মধ্যে ঘোরাঘুরি — আলাদা `internalTransfers` array-তে দেওয়া হয়।

## ২০২৬-১২-২৯: Territory ব্যবস্থা — ধাপ ১, স্তর (মালিকের অনুমোদিত প্ল্যান)

পুরো প্ল্যান চার ধাপে: (১) Zone → Territory → Area → Route → Market স্তর, (২) SR-কে এলাকা দেওয়া ও SR-এর দেখার সীমা, (৩) অর্ডার/ডেলিভারি/আদায়ে SR ও এলাকা লেখা, (৪) মাসিক লক্ষ্যমাত্রা ও SR-এর বকেয়া। এটা ধাপ ১।

- **আলাদা চারটা টেবিল (`zones`, `territories`, `routes`, `markets`), একটা গাছ-টেবিল নয়:** `customer_areas`-এর হুবহু ধরন, composite FK `(business_id, parent_id)` দিয়ে উপরের স্তর একই ব্যবসার — এক টেবিলে `level` কলামের চেয়ে সহজ, ত্রুটির code স্পষ্ট। Area আগের `customer_areas`-ই (id ও ডেটা অপরিবর্তিত), শুধু ঐচ্ছিক `territory_id`।
- **কোন স্তরের উপরের স্তর বাধ্যতামূলক:** territory-র zone ঐচ্ছিক (zone ছাড়াও territory), area-র territory ঐচ্ছিক (পুরনো area), route-এর area ও market-এর route বাধ্যতামূলক।
- **"Zone-ই territory":** `POST zones`-এ `alsoTerritory: true` → একই নামের territory সেই zone-এর ভেতরে, একই transaction-এ (নাম মিললে দুটোই বাতিল)। আলাদা "zone-ই territory" পতাকা রাখা হয়নি, যাতে পরে দ্বিতীয় territory যোগ করলে কিছু বদলাতে না হয়।
- **গ্রাহকে area, route, market রাখা; territory ও zone area থেকে পড়া:** area বা territory সরালে গ্রাহকেরা নিজে থেকে নতুন জায়গায় দেখায়, কোনো bulk update নেই। গ্রাহকের `(business_id, area_id, route_id)` → `routes(business_id, area_id, id)` ও `(business_id, route_id, market_id)` → `markets(business_id, route_id, id)` composite FK (ON UPDATE RESTRICT) আর CHECK (route থাকলে area, market থাকলে route) DB-তেই অমিল আটকায়।
- **Route/market সরানো শুধু খালি থাকলে:** গ্রাহক থাকা route বা market অন্য area/route-এ সরালে 409 `SALES_ROUTE_ALREADY_USED` / `MARKET_ALREADY_USED`। cascade-এ গ্রাহকের area চুপচাপ বদলানোর চেয়ে নিরাপদ; ভুল হলে নতুন route বানিয়ে গ্রাহক সরানো যায়।
- **গ্রাহকের জায়গা বসানোর নিয়ম (`resolveCustomerLocation`):** সবচেয়ে নিচের স্তর ঠিক করে (market → route ও area, route → area); সঙ্গে দেওয়া উপরের স্তর না মিললে 400 `SALES_ROUTE_INVALID` / `MARKET_INVALID`; শুধু উপরের স্তর বদলালে না-মেলা নিচের স্তর মুছে যায়; `null` সেই স্তর ও নিচের সব খালি করে। নতুন বাছা স্তর সক্রিয় হতে হবে, আগে থেকে থাকা নিষ্ক্রিয় স্তর থেকে যায়।
- **অনুমতি:** নতুন `territory.view` (ম্যানেজার, বিক্রয়কর্মী, হিসাবরক্ষক) ও `territory.manage` (ম্যানেজার); নতুন key, তাই পুরনো ব্যবসাতেও ডিফল্ট পায়। নিষ্ক্রিয় করা সব স্তরে `customer.deactivate` + কারণ (area-র আগের নিয়মের মতো, মালিক-স্তর)। **বদল:** area যোগ/বদল `customer.manage` থেকে `territory.manage`-এ — বিক্রয়কর্মী আর area বানান না (প্ল্যানের সিদ্ধান্ত ৫)।
- **`GET territory` এক ডাকে পুরো গাছ, পাতা ছাড়া:** প্রতিটা স্তর ছোট (কয়েক ডজন থেকে কয়েকশো), ফর্মের পরপর-বাছাই ও গাছের পাতা একবারেই চলে। `customerCount` তিনটা `groupBy` (area, route, market) দিয়ে, relation `_count` নয়; territory/zone-এর সংখ্যা area থেকে যোগ।
- **গ্রাহকের zone/territory ফিল্টার:** আগে ছোট টেবিল থেকে area id বের করে `area_id IN (...)` — বিদ্যমান `(business_id, area_id)` index কাজে লাগে, relation filter নয়। route ও market-এ নতুন `(business_id, route_id)` ও `(business_id, market_id)` index। `hasArea=false` area ছাড়া গ্রাহক গুছিয়ে নেওয়ার জন্য।
- **ব্যাকআপ:** চার টেবিল `BACKUP_TABLES`-এ ও পড়া হয়; গ্রাহকের ঠিকানার ঘরে market, route, area-র নাম। **রিসেট (`reset-business-data.mjs`):** area-র মতোই গাছ থেকে যায় (মাস্টার কাঠামো, লেনদেন নয়)।
- **ভার্সন:** নতুন প্যাকেজ নেই।
- **route-এর ত্রুটির code `SALES_ROUTE_*`:** `ROUTE_NOT_FOUND` আগে থেকেই "এমন API পথ নেই" (exception filter) অর্থে প্রকাশিত, একই code দ্বিতীয় অর্থে নয়; তাই route-এর সব code (`SALES_ROUTE_NAME_DUPLICATE`, `_NOT_FOUND`, `_NOT_FOUND_OR_INACTIVE`, `_INVALID`, `_ALREADY_USED`) একই বিষয়ে, ঘর `routeId`/`areaId` অপরিবর্তিত।

## ২০২৬-১২-২৯ (২): Territory ব্যবস্থা — ধাপ ২, SR-এর এলাকা ও দেখার সীমা (মালিকের অনুমোদিত প্ল্যান)

- **নতুন টেবিল `sr_assignments`:** একজন বিক্রয়কর্মী ↔ একটা area **বা** একটা territory (CHECK: ঠিক একটা), `starts_on`/`ends_on` (ব্যবসার তারিখ), `end_reason`, কে দিল/শেষ করল। কিছু মোছে না: শেষ হলে `ends_on` বসে, ইতিহাস থাকে। খোলা দায়িত্বে partial unique index (`WHERE ends_on IS NULL`): একটা area বা territory-তে একসময়ে একজন (প্ল্যানের সিদ্ধান্ত ২)।
- **area-র নিজের দায়িত্ব territory-র চেয়ে আগে:** territory একজনকে দিয়ে তার একটা area আলাদা করে অন্যজনকে দেওয়া যায়; তখন সেই area শুধু দ্বিতীয়জনের।
- **হস্তান্তর `replace: true` দিয়ে, নইলে 409:** ভুল করে কারো এলাকা কেড়ে নেওয়া আটকাতে। আগের জনের দায়িত্ব একই transaction-এ "Handed over" কারণে শেষ হয়।
- **তারিখ সবসময় আজ (পেছনের তারিখ নয়):** পুরনো লেনদেনের SR ধাপ ৩-এ লেনদেনেই বসবে, তাই দায়িত্বের তারিখ পেছনে নেওয়ার দরকার নেই।
- **দেখার সীমা `TerritoryScope`-এ, fail-closed:** `territory.all` না থাকলে শুধু নিজের area-র গ্রাহক; কোনো দায়িত্ব না থাকলে কিছুই নয় (area ছাড়া গ্রাহকও নয়)। ভুলে সব খুলে যাওয়ার চেয়ে খালি দেখানো নিরাপদ; **deploy-এর পর মালিক/ম্যানেজারকে SR-দের এলাকা দিতে হবে।** নতুন অনুমতি `territory.all` (ম্যানেজার, হিসাবরক্ষক) ও `sr.assign` (ম্যানেজার)।
- **এলাকার বাইরের রেকর্ড না-থাকার মতো:** গ্রাহক/খাতা/রিপোর্টে 404 `CUSTOMER_NOT_FOUND`, অর্ডারে 400 `CUSTOMER_NOT_FOUND_OR_INACTIVE`, ডেলিভারিতে 404 `ORDER_NOT_FOUND`, সংশোধন-অনুরোধে 404 `RECORD_NOT_FOUND` — অন্য কারো গ্রাহক আছে কি না তাও জানা যায় না। নতুন code শুধু `AREA_ID_REQUIRED` (SR-এর নতুন গ্রাহকে area বাধ্যতামূলক, প্ল্যানের সিদ্ধান্ত ৫)।
- **SR অর্ডার, ডেলিভারি ও আদায় করেন, নিজের গ্রাহকের বাকি দেখেন (প্ল্যানের সিদ্ধান্ত ৭):** বিক্রয়কর্মীর ডিফল্টে `delivery.create`, `collection.create`, `customer.due.view` যোগ। পুরনো ব্যবসায় migration-এ যোগ (আগের নজিরের মতো `audit_logs`-এ `role_permissions.updated`), শুধু যেখানে বিক্রয়কর্মী রোলে আগে থেকে অনুমতি আছে। `customer.due.view`-এর ফলে SR গ্রাহক তৈরিতে প্রারম্ভিক বাকিও দিতে পারেন (বিদ্যমান নিয়ম); না চাইলে মালিক রোলের ছকে সরাবেন।
- **ধাপ ২-এ তালিকা (ডেলিভারি, আদায়, রিপোর্ট) এলাকা দিয়ে ছাঁকা হয়নি:** SR-এর এগুলোর `*.view` অনুমতি ডিফল্টে নেই; ধাপ ৩-এ লেনদেনে SR/area বসলে সেই অনুযায়ী ছাঁকা হবে। SR-এর অর্ডারের তালিকা আগের মতোই "নিজের অর্ডার"।
- **change handler-এ scope:** handler-এ service inject হয় না, তাই `areasOfUser` একটা সাধারণ function (একই হিসাব `TerritoryScope`-ও ব্যবহার করে); handler `tx` দিয়ে পড়ে, তাই ব্যবসার বাইরে যায় না।
- **ব্যাকআপে নেই:** `sr_assignments` কর্মীদের দায়িত্বের হিসাব, টাকা বা স্টক নয় (`LEFT_OUT_OF_BACKUP`-এ কারণসহ)।
- **পুরনো টেস্ট:** টাকা/স্টকের টেস্টে বিক্রয়কর্মীকে `territory.all` দেওয়া হয়েছে (`TestData.grant`), আর যেখানে "বাকি না দেখা কর্মী" বোঝানো হয়েছে সেখানে `customer.due.view` সরানো (`TestData.revoke`); এলাকার নিয়ম আলাদা `sr-assignments.e2e-spec.ts`-এ। কোনো টেস্ট বাদ দেওয়া হয়নি।
- **ভার্সন:** নতুন প্যাকেজ নেই।

## ২০২৬-১২-২৯ (৩): Territory ব্যবস্থা — ধাপ ৩, লেনদেনে SR ও এলাকা (মালিকের অনুমোদিত প্ল্যান)

- **`sales_orders`, `deliveries`, `collections`-এ `sr_id`, `area_id`, `territory_id` (nullable):** তৈরির সময় বসে, পরে বদলায় না। গ্রাহক বা area পরে সরলেও পুরনো বিক্রি আগের জায়গায় গোনা হয় (প্ল্যানের সিদ্ধান্ত ৮: route/market রাখা হয়নি)। `area_id`/`territory_id` composite FK (একই ব্যবসা), `sr_id` users-এ FK। index: প্রতি টেবিলে `(business_id, sr_id|area_id|territory_id, তারিখ DESC)`, ধাপ ৪-এর মাসিক হিসাব ও তালিকার ফিল্টারের জন্য।
- **কার নামে (প্ল্যানের সিদ্ধান্ত ৩):** অর্ডার = নেওয়া বিক্রয়কর্মী, নইলে বাছাই করা (`srId`), নইলে গ্রাহকের area-র এখনকার SR। ডেলিভারি = অর্ডারের SR (ডেলিভারির টাকা অর্ডারের SR-এর লক্ষ্যে)। আদায় = আদায়কারী বিক্রয়কর্মী; ম্যানেজার/হিসাবরক্ষক আদায় করলে বাছাই করা `srId`, নইলে অর্ডারের SR, নইলে গ্রাহকের SR। শেষ দুই ধাপ প্ল্যানে স্পষ্ট ছিল না ("আদায়কারীর নামে"); অফিসে নেওয়া টাকাও যেন কোনো SR-এর খাতায় ওঠে, তাই এই সহজ ক্রম। গাড়ি ভাড়ার আদায় ডেলিভারিদাতা বিক্রয়কর্মী হলে তাঁর, নইলে অর্ডারের SR-এর।
- **বিক্রয়কর্মী অন্যের নামে লিখতে পারেন না:** নতুন code `SR_ID_NOT_ALLOWED` (400, `srId`)। `srId`-এর ভুলে আগের `SR_NOT_FOUND_OR_INACTIVE`, field `srId` (একই অর্থ)।
- **কে দেখে:** `territory.all` ছাড়া ডেলিভারি/আদায়/অর্ডারের তালিকা ও একক রেকর্ডে শুধু নিজের নামের বা নিজের এখনকার এলাকার রেকর্ড (`TerritoryScope.recordWhere`)। `sale.view.own`: নিজের নেওয়া বা নিজের নামের অর্ডার। তৈরি/সংশোধন/বাতিলের পর উত্তর scope ছাড়া পড়া হয় (যিনি করলেন তিনি দেখবেন)। বিক্রি পাতার অর্ডার-কার্ড তালিকার মতোই scope মানে (একই `visibility`); বাকি কার্ড ও রিপোর্টে scope নেই: সেগুলোর অনুমতি ডিফল্টে `territory.all`-ওয়ালা রোলের।
- **পুরনো রেকর্ড (প্ল্যানের সিদ্ধান্ত ৬):** migration-এ area/territory গ্রাহকের তখনকার area থেকে; SR = তৈরিকারী, যদি তিনি তখন ওই ব্যবসার বিক্রয়কর্মী; ডেলিভারি অর্ডার থেকে। টেস্ট migration-এর SQL-ই চালিয়ে (এক ব্যবসায় সীমিত) যাচাই করে।
- **সংশোধন-অনুরোধে SR বদল নেই:** SR ভুল হলে এখনকার নিয়মে অর্ডার বাতিল করে নতুন; দরকার হলে পরে আলাদা কাজ।
- **ভার্সন:** নতুন প্যাকেজ নেই।

## ২০২৬-১২-২৯ (৪): Territory ব্যবস্থা — ধাপ ৪, মাসিক লক্ষ্য ও বিক্রয়কর্মীর কাজ (মালিকের অনুমোদিত প্ল্যান)

- **`sr_targets`:** প্রতি বিক্রয়কর্মী, প্রতি মাসে (`period` = `YYYYMM`, অন্য মাসিক কাউন্টারের মতো) একটা সারি: বিক্রি ও আদায়ের টাকার লক্ষ্য (প্ল্যানের সিদ্ধান্ত ৪: শুধু টাকা), নোট, `version`। unique `(business, period, user)`; CHECK: আসল মাস, লক্ষ্য ≥ ০। মোছা নেই, ০ বসানো যায়; প্রতিটা বসানো/বদল audit-এ আগের ও পরের মানসহ। লক্ষ্য আর্থিক রেকর্ড নয়, তাই সংশোধন-অনুরোধ নয়, শুধু `sr.target.manage` (ডিফল্টে ম্যানেজার)।
- **অর্জন জমা রাখা হয় না:** প্রতি পাতার ১০ জনের জন্য মাসের সক্রিয় ডেলিভারি ও আদায় `groupBy(sr_id)` দিয়ে, ধাপ ৩-এর `(business, sr_id, তারিখ)` index-এ, স্থির সংখ্যক query। `PeriodCounterService` নয়: সেটা শুধু `(business, period)`-এ এক সংখ্যা রাখে; প্রতি SR-এর কাউন্টার লাগলে প্রতিটা ডেলিভারি/আদায়/বাতিল/সংশোধনের পথে বাড়তি লেখা আর ভুলের ঝুঁকি। এক মাস, index-এ সীমিত পড়া তাতে যথেষ্ট; ১ লাখের ডেটায় ধীর হলে পরে কাউন্টার।
- **বিক্রি = সক্রিয় ডেলিভারির মোট, আদায় = সক্রিয় আদায়ের মোট (গাড়ি ভাড়াসহ):** প্ল্যানের সিদ্ধান্ত ৩। বাতিল হলে মূল মাস থেকে বাদ যায় (বিক্রির রিপোর্টের মতো)।
- **SR-ভিত্তিক বাকি (প্ল্যানের সিদ্ধান্ত ৭):** এখন যে area-গুলোর দায়িত্বে, সেখানকার সক্রিয় গ্রাহকের ধনাত্মক ব্যালেন্সের যোগফল ও কতজন; অগ্রিম বাদ। শুধু `customer.due.view`-এ। কোন গ্রাহকের কত বাকি দেখতে ধাপ ২-এর `GET customers?srId=`।
- **দেখা:** `sr.performance.view` (ম্যানেজার, হিসাবরক্ষক) সবার মাস; বিক্রয়কর্মী নিজেরটা `GET sr-performance/me`-তে (কোনো অনুমতি লাগে না, রোল দেখে; অন্যদের 404 `SR_NOT_FOUND_OR_INACTIVE`, একই অর্থের পুরনো code)।
- `SrTarget` ব্যাকআপের বাইরে (`SrAssignment`-এর মতো: কর্মীদের লক্ষ্য, টাকা বা স্টক নয়)।
- **ভার্সন:** নতুন প্যাকেজ নেই।

## ২০২৬-১২-২৯ (৫): গ্রাহকের KPI কার্ড ও বিক্রয়কর্মীর পাতা (মালিকের অনুরোধ, ধাপ ক)

- `GET customers/summary`: তালিকার একই ফিল্টার (place, `srId`, `active`; `search`/`sort`/`page` নয়), তাই কার্ড তালিকার সঙ্গে মেলে কিন্তু খোঁজার প্রতিটা অক্ষরে আবার ডাকতে হয় না। ফিল্টারের কোড তালিকা ও কার্ডে একটাই (`filterWhere`), বিক্রয়কর্মীর scope-সহ।
- অনুমতি `customer.view` **ও** `customer.due.view`: কার্ডে শুধু সংখ্যা রেখে লাভ নেই, আর সরবরাহকারীর কার্ডও `supplier.due.view` চায়।
- "সীমা পার" = `current_balance > credit_limit` (সারির নিজের সীমার সঙ্গে তুলনা, Prisma field reference)। সীমা `null` মানে সীমা নেই, যোগফলে গোনা হয় না।
- পাঁচটা ছোট aggregate `Promise.all`-এ (সরবরাহকারীর কার্ডের মতো); `business_id` আর area-র index দিয়ে সীমিত। raw SQL-এর `FILTER` নয়, কারণ raw SQL শুধু core-এর সাহায্যকারীতে।
- তালিকায় `sort=balance` (সরবরাহকারীর একই নামের sort-এর মতো): বড় বাকি আগে, `(business_id, current_balance)` index আগে থেকেই আছে। বাকি দেখার অনুমতি ছাড়া 403, কারণ ক্রমটাই কে বেশি ধারে তা বলে দেয়।
- `GET sr-performance/:userId`: বিক্রয়কর্মীর পাতার মাস; নিষ্ক্রিয় বিক্রয়কর্মীর পাতাও খোলে (ইতিহাস দেখা)। বিক্রয়কর্মী নিজে `me` দিয়ে দেখেন, অন্যের পাতা নয়।

## ২০২৬-১২-২৯ (৬): বিক্রয়কর্মীর লক্ষ্য এককে (ধাপ খ, মালিকের অনুমোদিত প্ল্যান)

- মূল লক্ষ্য এককে: নতুন টেবিল `sr_target_quantities` (লক্ষ্য × একক একটা সারি, `unit_key` ব্যবসার `product-units` থেকে, `quantity` Decimal(14,3) > 0)। টাকার দুটো লক্ষ্য ঐচ্ছিক (NOT NULL তোলা); পুরনো লক্ষ্যের টাকা যেমন ছিল তেমনই। অন্তত একটা লক্ষ্য লাগে (`SR_TARGET_REQUIRED`); আদায়ের লক্ষ্য টাকাতেই থাকে।
- এককের পরিমাণ যাচাই অর্ডারের নিয়মেই (`fitsUnit`): শূন্যের বেশি, এককের দশমিকের মধ্যে (বস্তা পূর্ণসংখ্যা, টন তিন দশমিক)। অজানা একক `UNIT_UNKNOWN` (বিদ্যমান code, নতুন field), একই একক দুবার নতুন `UNIT_DUPLICATE`।
- অর্জন জমা নয়, পড়া হয়: মাসের সক্রিয় ডেলিভারির সক্রিয় লাইন, পণ্যের `unitKey` ধরে। `delivery_items`-এ SR বা তারিখ নেই, তাই প্রতি বিক্রয়কর্মী একটা `groupBy` (পাতায় সর্বোচ্চ ১০টা, `Promise.all`-এ, `(business, sr, delivery_date)` index দিয়ে) আর পণ্যের একক একবারে। ১০-এর বেশি query নয়, সারির সংখ্যায় বাড়ে না।
- উত্তরে `units[]`: লক্ষ্য বা ডেলিভারি আছে এমন প্রতিটা একক (লক্ষ্য ছাড়া ডেলিভারিও দেখায়, শতাংশ `null`), ব্যবসার এককের ক্রমে। শতাংশ সার্ভারে Decimal-এ, নিচের দিকে পূর্ণসংখ্যা, টাকার লক্ষ্যের একই নিয়ম।
- `PUT sr-targets` পুরো লক্ষ্য একসাথে বসায়: এককের লাইনগুলো target-এর সারি বদলের **পরে** মুছে নতুন করে বসে (target-এর update-এর row lock-এ একই লক্ষ্যের দুটো সেভ পালা করে)। লাইনগুলো টাকা বা স্টক নয়, লক্ষ্যের অংশ; audit-এ আগের ও পরের লাইন থাকে, তাই এখানে "মোছা নয়" নিয়ম ভাঙে না বলে ধরা হলো।
- ব্যাকআপে বাদ (`LEFT_OUT_OF_BACKUP`), `sr_targets`-এর একই কারণে; tenant মডেলে নিবন্ধন ও বিচ্ছিন্নতার টেস্ট।

## ২০২৬-১২-৩১: কর্মচারী ও বেতন (payroll), ধাপ ক — মাস্টার ডেটা ও বেতনের ইতিহাস (মালিকের অনুমোদিত প্ল্যান)

- **বেতন কর্মচারীর, পদবির নয়।** `employees.monthly_salary` প্রতিটা মানুষের নিজের; `employee_designations` শুধু নাম (ম্যানেজার, ড্রাইভার), তাতে কোনো টাকার ঘর নেই। মালিকের চাওয়া: একই পদবিতে ভিন্ন ভিন্ন বেতন।
- **কর্মচারী ≠ ইউজার।** ড্রাইভার, লোডার, গার্ড লগইন করেন না, কিন্তু বেতন পান। তাই আলাদা টেবিল, সাথে ঐচ্ছিক `user_id` (ব্যবসার ভেতরে unique); ইউজার ওই ব্যবসার সদস্য না হলে `EMPLOYEE_USER_NOT_FOUND` (অন্য ব্যবসার ও না-থাকা id একই বার্তা)।
- **বেতনের ইতিহাস আলাদা টেবিলে** (`employee_salary_changes`), শুধু audit log-এ নয়: মালিক "কার কত, আগে কত ছিল" সরাসরি দেখতে চান। প্রতি সারিতে `amount`, `previous_amount` (প্রথম সারিতে `null`), `effective_from`, `reason`। শুধু-যোগ-হয় (trigger, `stock_movements`-এর নিয়মে), তাই ইতিহাস কখনো বদলায় না। মোছা শুধু টেস্টের cleanup-এ `SET LOCAL jesan.allow_purge = 'on'` দিয়ে।
- **`employees.monthly_salary` রাখা হলো** (ইতিহাস থেকে বারবার হিসাব না করে): তালিকা ও মাসিক বেতনের মোট এক query-তে আসে। ইতিহাসের শেষ সারির সাথে সবসময় মেলে, কারণ দুটোই একই transaction-এ লেখা হয়।
- **`POST employees/:id/salary` নিজের transaction-এ**, `applyDirect` দিয়ে নয়: অনুরোধের মান থেকে `effectiveFrom` আলাদা রাখা গেল। `applyDirect`-এর "যা বদলায়নি তা বাদ" ছাঁকনিতে তারিখটা ছদ্ম-ফিল্ড হয়ে একই অঙ্ক আবার বসালেও `version` বাড়িয়ে দিচ্ছিল। এখন সারি লক করে একই transaction-এ বেতন, ইতিহাস, `version` ও audit; একই অঙ্ক দিলে `NOTHING_TO_CHANGE`।
- **অনুরোধের পথে (`employeeChangeHandler`) তারিখ নেই**, তাই অনুমোদনের দিন থেকে গোনা হয় (ব্যবসার সময়-অঞ্চলে)। সরাসরি বসালে পেছনের তারিখ দেওয়া যায়, ভবিষ্যতের নয়।
- **অনুমতি:** দেখা ম্যানেজার/হিসাবরক্ষকের (`employee.view`, `employee.salary.view`), বসানো মালিক-স্তরের (`employee.salary.edit`, `employee.deactivate`) — আর্থিক প্রভাবের সংশোধনের নিয়ম মেনে, কারণ বাধ্যতামূলক। owner-only নয়, তাই মালিক চাইলে Settings থেকে কাউকে দিতে পারেন।
- **বেতন সার্ভারে লুকানো** (`@VisibleWith('employee.salary.view')`): `monthlySalary` ও `monthlySalaryTotal` অনুমতি ছাড়া উত্তরে থাকেই না; `salary-history` পুরোটাই ওই অনুমতির পেছনে।
- **পদবি সংরক্ষিত নয়, ব্যবসার নিজের ডেটা** — seed-এ কিছু দেওয়া হয়নি (core-এ ব্যবসার নাম বা পদবি থাকতে পারে না)। `employeeCount` relation-এর `_count` দিয়ে নয়, পাতার id ধরে আলাদা `groupBy`।
- **নিষ্ক্রিয় করার কারণ সারিতেই** (`inactive_reason`, `inactive_at`, CHECK দিয়ে বাধ্যতামূলক), যাতে তালিকায় দেখাতে audit log পড়তে না হয়। সক্রিয় করলে মুছে যায়।
- **মাসিক বেতনের মোটে শুধু সক্রিয় কর্মচারী:** যিনি চলে গেছেন, তাঁর খরচ নেই।
- **`expense_categories.system_key`** (`salary`, `loan_interest`, CHECK দিয়ে সীমিত): যে ধরনে অন্য module টাকা বসায়, সাধারণ খরচের ফর্ম সেটা আর দেখাবে না, নইলে একই টাকা দুইবার ওঠে। বিদ্যমান "Loan interest" ধরন migration-এ চিহ্নিত হলো; "Salary" ধরন ধাপ খ-তে (যখন বেতনের পরিশোধ আসবে)।
- শূন্য বেতন চলে (শুধু কমিশনে চলেন, বা পরিবারের বিনা বেতনের সাহায্য); ঋণাত্মক নয় (CHECK)। যোগদানের তারিখে পেছনের দিন চলে, ভবিষ্যতের নয়।

## ২০২৬-১২-৩১ (বেতন পরিশোধ, Phase B)

- **বেতন পরিশোধ মানেই একটা খরচ।** প্রতিটা `salary_payments` সারির সঙ্গে একই transaction-এ একটা `expenses` সারি (সংরক্ষিত "Salary" ধরনে) আর তার ledger লাইন লেখা হয় — ঠিক যেভাবে `LoansService.bookInterest()` সুদের খরচ লেখে। কারণ: ক্যাশবুক, তহবিলের "টাকা নেই" বাধা, ব্যালেন্স শিট, মুনাফা, সম্মিলিত ও অর্থবছরের রিপোর্ট — সবই আপনা থেকে ঠিক থাকে। ledger-এ নতুন `type` বানালে ৮–১০টা রিপোর্ট service হাতে বদলাতে হতো, আর কোথাও বেতন বাদ পড়ার আসল ঝুঁকি থাকত।
- **`expense_categories.system_key` দিয়ে সংরক্ষিত ধরন।** seed-এ ডিফল্ট তালিকার "Salary" আর migration-এর backfill দুটোই `system_key='salary'` বসায়, তাই পুরনো ও নতুন ব্যবসা একই নিয়মে চলে। সংরক্ষিত ধরনে সাধারণ খরচ বসানো, সেখানে খরচ সরানো আর সেটা নিষ্ক্রিয় করা — তিনটাই API-তে আটকানো (`EXPENSE_CATEGORY_RESERVED`), শুধু UI-তে লুকানো নয়। নইলে একই বেতন দুইবার গোনা যেত।
- **নতুন ধরন না বানিয়ে পুরনোটাই দত্তক।** বিকল্প ছিল "কর্মচারীর বেতন" নামে আলাদা ধরন বানানো, তাতে পুরনো টেস্ট বদলাতে হতো না; কিন্তু তখন মালিক রিপোর্টে প্রায় একই নামের দুইটা লাইন দেখতেন। তাই শুরুর তালিকার "Salary"-ই সংরক্ষিত হয়, আর যে ব্যবসার তালিকায় সেটা নেই তার জন্য প্রথম পরিশোধে তৈরি হয়।
- **ফলস্বরূপ ১০টা পুরনো spec-এ "Salary" ধরনের বদলে "Electricity" ব্যবহার** — ওরা শুধু "যেকোনো একটা খরচের ধরন" চাইছিল, বেতন নয়। কোনো টেস্ট বাদ বা বন্ধ করা হয়নি।
- **বেতনের খরচ একা নড়ে না** (`EXPENSE_FROM_SALARY`, 409): পরিশোধ আর তার খরচ একটাই পেমেন্ট, তাই সংশোধন/বাতিল পরিশোধের দিক থেকেই হয় — `EXPENSE_FROM_LOAN`-এর হুবহু একই নিয়ম।
- **`agreed_salary` সারিতেই রাখা।** পরে বেতন বাড়লে আগের মাসের পরিশোধ বদলায় না, আর ছাপা কাগজে "ধার্য কত, দেওয়া কত" পাশাপাশি দেখানো যায়। ইতিহাস থেকে প্রতি মাসের ধার্য বেতন বের করা (DISTINCT ON) এড়ানো গেল।
- **মাসের run-এ ধার্য বেতনই প্রস্তাব** (`GET month`), ইতিহাস ঘেঁটে ওই মাসে কার্যকর বেতন নয়: অঙ্ক যেহেতু হাতে বদলানো যায় ("মন মতো"), জটিল per-employee lookup-এর দাম নেই।
- **`periodMonth` স্ট্রিং `YYYY-MM`** (তারিখ নয়), CHECK-সহ: "কোন মাসের বেতন" আর "কোন দিনে দেওয়া" দুটো আলাদা জিনিস, আর groupBy সরাসরি ইনডেক্সে চলে।
- **batch-এ একটাই transaction, সর্বোচ্চ ১০০ জন।** একটা লাইনেও ভুল থাকলে কেউ লেখা হয় না — অর্ধেক দেওয়া বেতনের চেয়ে কিছুই না-দেওয়া নিরাপদ। অনুরোধ প্রতি ১০০ জন, কারণ তার বেশি হলে এক transaction লম্বা হয়ে লক ধরে রাখে।
- **idempotency index-এ `employee_id`-ও আছে** (`business_id, created_by, idempotency_key, employee_id`): তাই পুরো মাসের run এক key-তে পাঠানো যায়, আবার পাঠালে পুরো run-ই ফেরত আসে, নতুন কিছু লেখা হয় না।
- **`salary.payment.create` ডিফল্টে accountant-এর** (manager-এর নয়): টাকা বের করা হিসাবরক্ষকের কাজ, আর manager দেখতে পান। সংশোধন ও বাতিল মালিক-স্তরে, বাকি সব টাকার রেকর্ডের মতোই।
- **`month` ও `summary` আলাদা।** পাতায় ১০ জন করে দেখানো হয় (সবখানে এক নিয়ম), কিন্তু সারাংশের কার্ডে পুরো মাসের মোট — তাই পাতা ঘুরিয়ে run করলেও কতটা বাকি তা সবসময় দেখা যায়।
- **`totalRemaining` কখনো ঋণাত্মক নয়:** ধার্যের বেশি দেওয়া (বোনাস, অগ্রিম) কোনো দেনা নয়, তাই শূন্যে থামে। সারির `remaining` ঋণাত্মক হতে পারে, কারণ সেখানে সত্যিটা দেখানোই দরকার।

## ২০২৭-০১-০১: পণ্য রিটার্ন (বিক্রয় ও ক্রয়)

- **আলাদা module নয়, dealership-এর ভেতরে।** `src/modules/dealership/returns/` ফোল্ডারে দুটো service, একটা controller, একটা DTO ফাইল ও দুটো change handler।
- **sidebar-এ নতুন আইটেম নেই।** বিক্রয় রিটার্ন sales-এর ভেতরে, ক্রয় রিটার্ন purchases-এর ভেতরে।
- **অনুমতির key dotted lowercase:** `sales.return.view`, `sales.return.create`, `sales.return.void`, `purchase.return.view`, `purchase.return.create`, `purchase.return.void`।
- **কোড:** বিক্রয় রিটার্ন `SR-XXXX`, ক্রয় রিটার্ন `PRET-XXXX` (`DocumentCounterService`)।
- **FIFO inventory:** স্টক বদলায় `StockLedger.apply()` দিয়ে; movement kind `sales_return`, `sales_return_void`, `purchase_return`, `purchase_return_void`।
- **গ্রাহকের হিসাব:** `CustomerAccounts.move()` দিয়ে; ledger kind `sales_return`, `sales_return_void`।
- **সরবরাহকারীর হিসাব:** `SupplierAccounts.move()` দিয়ে; ledger kind `purchase_return`, `purchase_return_void`।
- **`returnedQuantity`:** `delivery_items` ও `purchase_items`-এ নতুন কলাম; রিটার্নের সময় atomic increment, বাতিলে decrement। কত পরিমাণ ফেরত দেওয়া যাবে তা `original - returned` থেকে বের হয়।
- **বাতিল:** সরাসরি অনুমতি থাকলে এক ক্লিকে (কারণসহ); না থাকলে সংশোধনের অনুরোধ (`ChangeHandler`)। বাতিলে উল্টো movement ও ledger entry।
- **মোছা নেই, শুধু বাতিল (void)।**

### ২০২৭-০১-০২: প্রোডাকশনে "server not reachable" বাগ ফিক্স

- **কারণ ১:** `sales-returns.service.ts`/`purchase-returns.service.ts`-এর `listSelect`/`detailSelect`-এ Prisma relation-এর ভুল নাম (`createdByUser`, `voidedByUser`) ব্যবহার হয়েছিল; schema-তে আসল নাম `creator`, `voider`। TypeScript ধরেনি কারণ `as const` দিয়ে আলাদা declare করা object পাস করলে excess-property check হয় না। Prisma runtime-এ প্রতিটা list/detail/create কলে এই কারণে ত্রুটি হতো (500)। সব জায়গায় `creator`/`voider`-এ ঠিক করা হলো।
- **কারণ ২ (আরও গুরুতর, migration-এর বাগ):** `stock_movements`, `customer_ledger_entries`, `supplier_ledger_entries`-এর `kind` কলাম `VARCHAR(16)`, কিন্তু একই migration (`20270101090000_product_returns`)-এ CHECK constraint-এ যোগ হওয়া `purchase_return_void` (২১ অক্ষর) ও `sales_return_void` (১৮ অক্ষর) এই দৈর্ঘ্যে ধরে না। তাই রিটার্ন বাতিল (void) করতে গেলেই ৫০০ error হতো। নতুন migration (`20270102141016_widen_ledger_kind_columns`) দিয়ে তিনটা কলাম `VARCHAR(24)`-এ বাড়ানো হলো (purely additive, ডেটা হারানোর ঝুঁকি নেই)।
- **টেস্টের ঘাটতি:** রিটার্ন ফিচারের কোনো e2e টেস্ট ছিল না বলে এই দুটো বাগ ধরা পড়েনি। `test/returns.e2e-spec.ts` যোগ করা হলো (create, list, findOne, void — দুটো রিটার্নের জন্যই), আর `test/helpers.ts`-এর cleanup-এ `sales_return_items`/`sales_returns`/`purchase_return_items`/`purchase_returns` টেবিল যোগ করা হলো (FK অর্ডারে)।
- **আলাদা, অপ্রাসঙ্গিক বাগও পাওয়া গেল (`main`-এ আগে থেকেই ছিল, CI লাল করে রেখেছিল):** `test/reports-comparison.e2e-spec.ts`-এর "has no change when the earlier window is empty" টেস্ট মাসের ২ তারিখে সবসময় ব্যর্থ হতো — কারণ `previousWindow()`-এর "মাসের শুরু" নিয়ম (যখন `from` কোনো মাসের ১ তারিখ হয়) সঠিকভাবেই কাজ করছিল, কিন্তু টেস্টটা ধরে নিয়েছিল তুলনার window সবসময় সাধারণ ২-দিনের নিয়মে হিসাব হবে। `previousWindow()`-এর আসল ফাংশন কল করে প্রত্যাশিত window বের করে টেস্টটা ঠিক করা হলো (কোনো production কোড বদলায়নি)।

## ২০২৭-০১-০৩ — Render deploy log-এর নিরাপত্তা ও ডাটাবেস সতর্কতা

- **npm audit (১৪ → ০):** `npm audit fix` দিয়ে `cross-spawn` (critical) ও `@isaacs/nonrecursive-glob-match` ঠিক; `@nestjs/cli` 12.0.13 → 12.1.0। `--force` চালানো হয়নি (সেটা prisma@8 আনত, আর `@nestjs/cli`-কে পুরনো ভার্সনে নামাত)।
- **`overrides` (package.json):** `minimatch` 11.0.33, `effect` 3.22.6, `mysql2` 3.27.0। তিনটাই একই major-এর patch/minor বাড়ানো। `effect` ও `mysql2` আসে `prisma` CLI-র ভেতর দিয়ে (`@prisma/config` `effect`-কে 3.20.0-এ আটকে রাখে; `mysql2` আমরা ব্যবহারই করি না, ডাটাবেস PostgreSQL)। Prisma 8 (major) এড়ানো গেল। `prisma validate`/`generate`/`db:check`, সব টেস্ট ও build পাস। Prisma-র পরের 7.x রিলিজে এগুলো নিজে ঠিক হলে overrides সরিয়ে দিও।
- **`typescript-eslint` 8.72.2-ই থাকল:** 8.79.0-এ নতুন rule ৩০টা lint error দেয় (`no-unsafe-class-instance-assignment` ইত্যাদি); minimatch এখন override-এ ঠিক, তাই lint-এর জন্য ৩০ ফাইল বদলানোর দরকার নেই। আলাদা কাজে আপগ্রেড করা যাবে।
- **`sessions.revoked_at` index:** স্টার্টআপে `RevocationList.onModuleInit` `WHERE revoked_at >= $1` চালায় (Render log-এ ~৩০০ms); কলামে index ছিল না। `@@index([revokedAt])` + migration `20270103000000_sessions_revoked_at_index` (শুধু `CREATE INDEX`, ডেটা অপরিবর্তিত)। EXPLAIN-এ index scan নিশ্চিত।
- **SSL (`sslmode`):** কোডে কিছু বদলানো হয়নি। `pg`-এর সতর্কতা কারণ URL-এ `sslmode=require` আছে। Render-এ `DATABASE_URL` ও `DIRECT_URL`-এ `sslmode=verify-full` বসালে সতর্কতা যায় এবং আচরণ আজকের মতোই থাকে (সবচেয়ে কড়া)। `uselibpqcompat=true&sslmode=require` দেওয়া যাবে না: সেটা সার্টিফিকেট যাচাই বন্ধ করে দেয়।

## ২০২৭-০১-০২ — একই ডিভাইসে বারবার লগইন না করা (মালিক অনুমোদিত: ধাপ ১–৩; ধাপ ৪ Passkey পরে)

- **মালিকের উদ্দেশ্য:** একই ডিভাইসে বারবার লগইন নয়, কিন্তু নিরাপত্তাও বজায়। Passkey/আঙুলের ছাপ (ধাপ ৪) **পরে দরকার হলে**; এখন করা হয়নি।
- **আগে থেকেই ছিল:** access cookie ১৫ মিনিট, refresh cookie ৩০ দিন (প্রতিবার নতুন করে শুরু), refresh token প্রতিবার বদলায়, পুরনো token ফিরে এলে সেশন বাতিল। নকশা ঠিক ছিল; সমস্যা ছিল লগইনে ফিরে যাওয়ার কিছু পথে (web repo-র DECISIONS.md-তে)।
- **"মনে রাখো" (`remember`, ডিফল্ট `true`):** `sessions.remember` ও `sessions.absolute_expires_at` (migration `20270104000000`)। মনে রাখলে নিষ্ক্রিয়তা ৩০ দিন, **পূর্ণ সীমা ৯০ দিন** (আগে সীমাহীন নবায়ন চলত)। না রাখলে cookie-তে `Max-Age` নেই (browser বন্ধে শেষ) আর সার্ভারেও ১২ ঘণ্টা নিষ্ক্রিয়/২৪ ঘণ্টা পূর্ণ, কারণ session cookie browser-এর "আগের ট্যাব ফেরত আনো"-তে বেঁচে থাকতে পারে। পুরনো সেশন `remember = true`, পূর্ণ সীমা `created_at + ৯০ দিন`। ৯০/১২/২৪ সংখ্যাগুলো আমার বাছা (`auth.constants.ts`), বদলাতে চাইলে এক জায়গায়।
- **ডিভাইস তালিকা:** `GET /auth/sessions` (১০টা/পাতা), `DELETE /auth/sessions/:id`, `POST /auth/sessions/revoke-others`। `browser`/`os` সার্ভারে User-Agent থেকে (`device-label.ts`, কোনো প্যাকেজ ছাড়া); কাঁচা User-Agent, token, hash কখনো বেরোয় না। অন্যের বা না-থাকা id-তে একই 404। এই ডিভাইসটা এখানে থেকে বের করা যায় না (logout আছে)। এই ডিভাইসের সংখ্যা সীমিত করা হয়নি।
- **ধাপ ৩, পাসওয়ার্ড আবার চাওয়া:** ইউজার নিষ্ক্রিয় করা (`isActive:false`) ও অন্যের পাসওয়ার্ড রিসেটে **যিনি করছেন** তাঁর নিজের পাসওয়ার্ড (`password`) লাগে (`PasswordConfirmation`, purpose `user-admin`, ৫ ভুলে ১৫ মিনিট বন্ধ)। **এটা API-র ভাঙা চুক্তি** (রিসেটে `password` বাধ্যতামূলক): web একই সঙ্গে হালনাগাদ। সক্রিয় করা, ব্যবসা থেকে সরানো, রোল বদলে আপাতত লাগে না। কারণ: এগুলো কম ঝুঁকির বা ফেরানো যায়; দরকার হলে একই `confirmActor` দিয়ে বাড়ানো যাবে।
- **ঘুমন্ত সার্ভার ও হারানো উত্তর:** refresh একবার সফল হলে সার্ভারে token বদলে যায়; web উত্তরের আগে timeout করলে নতুন cookie হারায়, আর পুরনো token ১০ সেকেন্ড পর ফেরত এলে সেশন "চুরি" ধরে বাতিল হয়। grace সময় বাড়ানো হয়নি (নিরাপত্তা কমত); বদলে web আগে `/health` দিয়ে জাগায় (API-র `docs/API.md` §৩-এ লেখা)।
- **কারণ জানতে লগ:** refresh ব্যর্থ হলে সার্ভার লগে কারণ লেখে (`revoked`, `idle_expired`, `absolute_expired`, `user_inactive`, `unknown token`, পুরনো token ফেরত)। token বা মান লগে যায় না, শুধু সেশনের id। Response আগের মতোই একই 401।
- **নতুন ত্রুটির code:** `PASSWORD_REQUIRED` (400, `password`), `SESSION_CURRENT_NOT_ALLOWED` (400), `SESSION_NOT_FOUND` (404)।
