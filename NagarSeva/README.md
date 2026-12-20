# NagarSeva — Greater Noida Civic Grievance Portal

A full-stack civic grievance portal using Vite, Supabase and Vercel.

## User access model
- **Citizens:** no account required. Submit a complaint and receive a reference ID plus a private tracking code. Both are required to track a complaint.
- **Administrators:** email/password sign-in. Only accounts manually added to `public.admin_users` can access the staff dashboard.
- Public users cannot query complaint tables directly or change complaint status. Tracking uses a restricted database RPC that returns only non-contact complaint fields and status history.

## Stack
- Vite + vanilla JavaScript
- Supabase PostgreSQL, Row Level Security, Auth and private Storage
- Leaflet + OpenStreetMap
- Vercel hosting

## 1. Create Supabase project
1. Create a project at https://supabase.com/dashboard.
2. Open **SQL Editor** and run the full migration in `supabase/migrations/202612210001_nagarseva.sql`.
3. In **Project Settings → API**, copy the Project URL and publishable/anon key.
4. Create a local `.env` file by copying `.env.example`, then fill:
   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR-PUBLISHABLE-OR-ANON-KEY
   ```
   The publishable/anon key is intended for browser use. **Never put the `service_role` or secret key in frontend code, GitHub, or Vercel client environment variables.**

## 2. Provision the first administrator
1. In Supabase **Authentication → Users**, create the administrator account. Disable public sign-ups if they are not required.
2. Copy the user's UUID.
3. Run this in SQL Editor, replacing the values:
   ```sql
   insert into public.admin_users(user_id,display_name)
   values ('AUTH-USER-UUID','Greater Noida Administrator');
   ```
4. The admin can sign in from the Staff section of the website. Creating a Supabase Auth user alone does not grant administrator access.

## 3. Run locally
```bash
npm install
npm run dev
```
Open the local URL printed by Vite. Build verification:
```bash
npm run build
npm run preview
```

## 4. Deploy to GitHub
Create an empty repository, then from this folder:
```bash
git init
git add .
git commit -m "Build NagarSeva Supabase portal"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/nagarseva-greater-noida.git
git push -u origin main
```
Do not commit `.env`. `.gitignore` excludes it.

## 5. Deploy to Vercel
1. Import the GitHub repository at https://vercel.com/new.
2. Vercel detects Vite. Build command: `npm run build`; output directory: `dist`.
3. Add environment variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy. After adding/changing variables, redeploy.
5. In Supabase **Authentication → URL Configuration**, add your production Vercel URL to Site URL and Redirect URLs. Add localhost for local development if needed.
6. Push future commits to GitHub to trigger deployments.

## Security and launch checklist
- [ ] Confirm the migration ran without errors.
- [ ] Create and test the first administrator; confirm an ordinary Auth user cannot access the dashboard.
- [ ] Test public submission, private tracking code, wrong-code rejection, and admin-only status changes.
- [ ] Verify that anonymous users cannot select rows from `complaints` or `complaint_updates`.
- [ ] Add CAPTCHA/Turnstile and server-side rate limiting before public launch. Anonymous RPC submission and anonymous file upload can otherwise be abused.
- [ ] Consider moving uploads behind a Supabase Edge Function that validates CAPTCHA, file content and rate limits. Current bucket rules limit size/MIME but are not a complete abuse-prevention system.
- [ ] Configure backup/retention policies, monitoring, incident response, and privacy notice/consent.
- [ ] Replace unverified department contact placeholders with verified Greater Noida Authority contacts.
- [ ] Verify emergency helpline numbers and municipal jurisdiction.
- [ ] Keep the notice that NagarSeva is independent and not an official government portal unless formally authorized.

## Important scope notes
- This project is configured for the Greater Noida area (map centre only). It is not integrated with Greater Noida Authority systems and does not automatically forward complaints to officials.
- This is a deployable full-stack starter, but it is not certified for unrestricted production use until the security checklist is completed.
- Public complaint submission has no citizen account. The tracking code is a bearer secret: users must keep it private.
- A photo uploaded before a complaint RPC succeeds may remain as an orphaned private object. Configure a scheduled cleanup job for unreferenced uploads before large-scale launch.
