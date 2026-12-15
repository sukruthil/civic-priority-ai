# Civic Priority AI

Civic Priority AI is a static HTML/CSS/JavaScript website backed by Supabase for authentication, PostgreSQL complaint records, private photo storage, Row Level Security, and real-time complaint updates. GitHub Pages serves the frontend; database keys are not embedded in source files.

## Configure Supabase

1. Create a Supabase project and open **SQL Editor**.
2. Run [`supabase/migrations/20261215000000_civic_complaints.sql`](supabase/migrations/20261215000000_civic_complaints.sql). It creates the profile, complaint, event, support, feedback, and notification tables; access policies; status notifications; and the private `complaint-photos` bucket.
3. In **Authentication → Providers**, enable email/password sign-in. Set the Site URL and allowed redirect URL to `https://sukruthil.github.io/civic-priority-ai/` (include the trailing slash).
4. In the GitHub repository, open **Settings → Secrets and variables → Actions → Variables** and add:
   - `SUPABASE_URL`: the project's URL from **Project Settings → API**.
   - `SUPABASE_ANON_KEY`: the project's publishable/anon key from **Project Settings → API**.

   These are browser-facing values; the anon key is safe to expose only because the database and storage policies restrict access. Never put a Supabase service-role key in the website, workflow variables, or repository.
5. In **Settings → Pages**, select **GitHub Actions** as the deployment source, then run the **Deploy static site to GitHub Pages** workflow or push to `main`. The workflow generates `supabase-config.js` inside the deploy artifact from the two repository variables. If they are missing, the static site still deploys, but authentication and cloud features remain disabled and the login screen explains that setup is needed.

## Provision the owner

Create the owner's account using **Create account** in the citizen portal and confirm the email if confirmation is enabled. Then, from the Supabase SQL Editor (trusted project administrator only), promote that exact account:

```sql
update public.profiles
set role = 'owner', department = 'Platform administration'
where user_id = (
  select id from auth.users
  where lower(email) = lower('owner@example.com')
);
```

Replace the example address with the owner's account email. Confirm one profile row was updated before signing in through the Authority portal. New signups receive the `citizen` role. Role changes are not exposed to browser clients.

Authority accounts must also be provisioned by a trusted administrator by changing the profile role to `authority` and assigning its department. Do not treat a frontend-only portal selection as authorization; the database policies enforce roles.

## Data and access

- Complaint records and status history are stored in PostgreSQL. They persist across refreshes and devices until an owner archives or deletes them.
- Photos are stored in a private bucket with a 5 MB limit and JPG, PNG, or WebP type restrictions. The UI also validates file type and size. The frontend stores paths, then requests short-lived signed URLs for viewing.
- Citizens can create complaints and read only their own records. Authorities can review and update complaints. Only owners can archive, restore, or permanently delete records.
- A citizen's GPS coordinates are optional supporting information; a typed address is required. Nearby issue sharing rounds coordinates before returning them.
- Realtime updates refresh the signed-in user's complaint list. In-app notifications are stored in Supabase.
- Priority scoring and duplicate grouping are rule-based, not an external AI/image-classification service. Duplicate grouping currently matches category and normalized address; it is not a guaranteed physical-location match.
- Never collect passwords or credentials outside Supabase Auth. Reports and uploaded images may contain personal information: users are warned to avoid faces, license plates, and sensitive details.

## Local development

Serve the repository over HTTP rather than opening the page as a `file://` URL:

```sh
python3 -m http.server 4173
```

For local use, add the same public URL and anon key to the untracked/local `supabase-config.js` file. Do not use a service-role key. For browser geolocation, use HTTPS or localhost.

## Verification checklist

After configuration, verify with separate citizen and owner accounts:

1. Submit an issue with an allowed photo, address, and description; confirm the complaint and private photo object appear in Supabase.
2. Refresh, reopen the site, and sign in again as the citizen; confirm the complaint remains and its photo is accessible.
3. Sign in as the owner; confirm the complaint, status history, location, and photo are visible.
4. Update its status and attach before/after evidence when resolving; confirm the update and event are stored.
5. Sign in as the citizen; confirm the new status and resolution evidence are visible.
6. Attempt cross-account access and verify citizens cannot read or modify another citizen's records.

This repository does not include credentials for a Supabase project. Therefore, live database persistence, account authorization, and the end-to-end checklist have not been verified from this development environment; they require a configured project and owner account.
