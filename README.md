# SmartHR 360

GPS-based employee attendance and leave management for Virtual Tech Services, Ambattur, Chennai, Tamil Nadu.

## Setup

1. Install all workspace dependencies from the repository root:

   ```sh
   npm install
   ```

2. Copy `server/.env.example` to `server/.env` and set `DATABASE_URL`, a private `JWT_SECRET`, and a private 32-byte `FACE_DESCRIPTOR_ENCRYPTION_KEY` (64 hexadecimal characters). Generate the encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`; do not commit it.
3. Generate the Prisma client and apply the initial database schema:

   ```sh
   npm run prisma:generate --workspace=server
   npm run db:migrate --workspace=server -- --name init
   ```

   The server generates Prisma Client before `dev` and `start`. For an existing development database, run `npx prisma db push --schema=server/prisma/schema.prisma` from the repository root to apply schema updates, then run `node server/prisma/seed.js` to seed/update the CL, SL, and EL annual quotas. The schema sync includes leave policy quotas, reserved pending balances, correction review status, and correction dates. Environments with tracked migrations should create and deploy the equivalent schema migration instead. Stop any running API process before regenerating Prisma Client.

4. Start the API and Vite development server in separate terminals:

   ```sh
   npm run dev:server
   npm run dev:client
   ```

The client is configured for `http://localhost:5173`, and the API listens on port `5000`.
