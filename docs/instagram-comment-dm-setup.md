# Instagram "comment LINK → DM" setup

This takes about 10 minutes. You do every step that involves a login, a token or a permission.

## 1. Create the database tables
In Supabase, open **SQL Editor**, paste the contents of `supabase/migrations/20261207_instagram_comment_dms.sql` and click **Run**. It is safe to run twice.

## 2. Allow tools to send DMs
In the Instagram app on @francolink_:
**Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages → ON**

## 3. Create the Meta app and token
1. Go to developers.facebook.com, then **My Apps → Create app**.
2. For the use case, choose **"Manage messaging & content on Instagram"**. Link it to the **FrancoLink ads** business portfolio. Name it something like "FrancoLink IG replies".
3. In the app, open **Instagram → API setup with Instagram login**.
4. Under **Generate access tokens**, click **Add account** and log in as **@francolink_**. Accept the permissions: basic, manage comments, manage messages.
5. Click **Generate token** next to the account and copy it. It is a 60-day token, and FrancoLink refreshes it automatically after that.

Keep the app in Development mode. You don't need App Review or a webhook.

## 4. Add the token to Vercel
Vercel → Francolink project → **Settings → Environment Variables**:
- `INSTAGRAM_ACCESS_TOKEN` = the token (Production)
- Optional: `INSTAGRAM_COMMENT_PUBLIC_REPLY` = `off` if you don't want the public "Sent! Check your DMs 📩" reply

Then redeploy production.

## 5. Merge the PR
The GitHub Action starts running every 5 minutes once the PR is on `main`.

## 6. Test
1. From a different Instagram account (a friend's or a second account of yours), comment **LINK** on a recent reel.
2. Dry run: open **Actions → "Instagram comment → DM" → Run workflow**. To see who *would* get a DM without sending anything, call `/api/cron/instagram-comment-dm?dry=1` with the cron secret.
3. The DM should arrive within about 5–10 minutes.

**If it fails with a permission error** (for example `(#10)` or `(#200)`), Meta wants App Review before the app can message people who have no role on the app. In that case, either submit the app for review (it needs Business Verification and a screencast) or use ManyChat instead.

## Who gets a DM
- The comment is on one of the last 12 posts or reels, was made in the last 7 days, and contains the word **link** or **sample**. Case doesn't matter, and it must be the whole word, so "francolink" doesn't count.
- Each comment gets one DM, never more. This is Meta's rule, and the `instagram_comment_dms` table enforces it.
- Your own comments are ignored.
- The log is in `instagram_comment_dms`. Sent DMs have `status = 'sent'`, and failures show the error. A failed send is retried up to 3 times.
