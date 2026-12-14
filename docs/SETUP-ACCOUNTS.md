# Switching on accounts and Studio: step by step

Do these in order. The whole thing takes about 30–40 minutes. **Never paste a key or password into a chat.** Keys go only into Supabase, Brevo or Vercel.

Until step 6 is done, the live site looks exactly as it does today: the "Sign in" link stays hidden.

---

## 1. Back up the two existing tables (2 minutes)

1. Open your project at [supabase.com](https://supabase.com) and click **Table Editor**.
2. Open the `aesthetics` table, click **Export** (or the "…" menu), choose **Export to CSV**, and save the file.
3. Do the same for `rh_designs`.
4. Keep both files somewhere safe, but **not** in the GitHub repository, which is public.

## 2. Send Claude the database check (1 minute)

1. In Supabase, click **SQL Editor**, then **New query**.
2. Paste in the contents of `supabase/inventory.sql` and click **Run**.
3. Copy the result into the chat. It only lists table names, counts and settings; no emails and no keys.

Claude checks the result against the migration before you run step 3.

## 3. Add the account tables (2 minutes, after Claude says go)

1. In **SQL Editor**, open a **New query**, paste in all of `supabase/migrations/0001_accounts_and_admin.sql`, and click **Run**.
2. It should say "Success. No rows returned".

Then run all of `supabase/migrations/0002_explicit_grants.sql` the same way. It gives the website permission to use the new tables; without it, saving a profile fails with "permission denied".

**If anything goes wrong:** run the files in `supabase/rollback/` the same way to undo it (0002 first, then 0001).

## 4. Set up free email with Brevo (10 minutes)

1. Create a free account at [brevo.com](https://www.brevo.com). The free plan sends 300 emails a day, which is plenty.
2. Add a sender:
   - Click your account name (top right), then **Senders, Domains & Dedicated IPs**, then **Senders**.
   - Click **Add a sender**, enter the name **Rabbit Hole** and your email address, then confirm the code Brevo emails you.
   - Without your own domain, Brevo may send from one of its own addresses instead. That's fine for the beta.
3. Get your SMTP details:
   - Click your account name again, then **SMTP & API**, then the **SMTP** tab.
   - Click **Generate a new SMTP key**. Copy it straight into step 5; don't save it anywhere else.
   - Note the **SMTP server** (`smtp-relay.brevo.com`), the **port** (`587`), and the **Login** shown on that page.

## 5. Tell Supabase to use Brevo, and where your site lives (5 minutes)

In Supabase, go to **Authentication**:

1. **Emails, then SMTP Settings:** turn on **Enable custom SMTP** and fill in:

   | Field | Value |
   |---|---|
   | Sender email | the address you verified in Brevo |
   | Sender name | Rabbit Hole |
   | Host | `smtp-relay.brevo.com` |
   | Port | `587` |
   | Username | the Brevo **Login** |
   | Password | the SMTP key |

   Then click **Save**.
2. **URL Configuration:**
   - Set **Site URL** to `https://rabbit-hole-kappa-three.vercel.app`.
   - Under **Redirect URLs**, add `https://rabbit-hole-kappa-three.vercel.app/**`.
3. **Sign In / Providers, then Email:**
   - Make sure Email is enabled and **Confirm email** is on.
   - Set the minimum password length to **8**.
4. **Multi-Factor:** make sure **TOTP (authenticator app)** is enabled. It is free and normally on by default.

## 6. Give the website its public key (3 minutes)

1. In Supabase, go to **Project Settings**, then **API Keys**, and copy the **publishable** key (it starts with `sb_publishable_`). If you only see legacy keys, use the **anon** key instead.
   - This key is meant to be public: the database's security rules decide what it can do.
   - Do **not** use the secret or service_role key here.
2. In Vercel, go to your project, then **Settings**, then **Environment Variables**, and add:
   - **Name:** `SUPABASE_PUBLISHABLE_KEY`
   - **Value:** the key you just copied
   - **Environments:** all
3. In Vercel, go to **Deployments**, open the "…" menu on the latest deployment, and click **Redeploy**.

The **Sign in** link now appears on the site.

## 7. Create your own account and make it the admin (5 minutes)

1. Make your first invite code:
   - In Supabase's **SQL Editor**, run: `insert into public.invites (note) values ('founder') returning code;`
   - Copy the code it shows.
2. Go to `https://rabbit-hole-kappa-three.vercel.app/#join`, enter the code, your email and a password, then open the confirmation email (check spam too).
3. Choose your username on the page that opens.
4. Make yourself the admin. In **SQL Editor**, run this, typing your own email between the quotes:

   ```sql
   update public.user_roles set role = 'admin'
    where user_id = (select id from auth.users where email = 'YOUR EMAIL HERE');
   ```

   Only someone with access to the Supabase dashboard can do this. The website has no way to make anyone an admin.
5. On the site, open your account (your @name, then **Edit profile and settings**). Under **Two-step sign-in**, click **Set up two-step sign-in** and scan the QR code with an authenticator app (Google Authenticator, 1Password, Authy…).
6. Open `https://rabbit-hole-kappa-three.vercel.app/studio.html` and enter the code from the app.

Studio is now available.

## 8. Invite friends

Go to **Studio**, then **Invites**, then **Create invite**, and click **Copy link**. Send the link to a friend; it fills in the code for them. Each invite can be used once unless you choose more uses.

## 9. Turn on saving, the Library and richer profiles (3 minutes)

1. In Supabase, open **SQL Editor** and click **New query**, so you start with an **empty** tab.
2. Open `supabase/migrations/0003_discoveries_and_library.sql` on GitHub, click the **Copy raw file** button, paste it into the empty tab and click **Run**.
3. You should see **Success. No rows returned.** If you see an error instead, copy its text to Claude. Nothing is half-applied: the file runs as one piece.
4. Reload the website. Every picture, song, video and fact now has a **Save** button (sign in first), and **Library** appears at the top.

**Undo:** run `supabase/rollback/0003_discoveries_and_library.sql` the same way. **Warning:** that deletes all saves and collections.

## 10. Turn on Discover, Follow and interests (2 minutes)

Same as step 9, with `supabase/migrations/0004_follows_and_interests.sql`: a **new, empty** SQL tab, paste, **Run**, and look for **Success. No rows returned.** Then reload the site: **Discover** is in the top bar, and every aesthetic page has a **Follow** button.

You can change the Discover mix any time in **Studio → Switches → Discover feed balance**.

**Undo:** `supabase/rollback/0004_follows_and_interests.sql`. **Warning:** that deletes all follows and chosen interests.

## 11. Let Studio overrule the safety filter (2 minutes)

The safety filter works without this step: inappropriate aesthetics (Nazi Chic, Fashwave and others) are already left out, and gory or drug-glamour ones open behind a content note. This step adds **Studio → Aesthetics**, where you can block anything the filter missed, or clear something it flagged by mistake.

Same as step 9, with `supabase/migrations/0005_aesthetic_rules.sql`: a **new, empty** SQL tab, paste, **Run**, and look for **Success. No rows returned.** Then open **Studio → Aesthetics**.

A decision reaches the whole site within about 15 minutes.

**Undo:** `supabase/rollback/0005_aesthetic_rules.sql`. That deletes your Studio decisions only; the automatic filter keeps working.

## 12. Turn on page editing (2 minutes)

Same as step 9, with `supabase/migrations/0006_aesthetic_pages.sql`: a **new, empty** SQL tab, paste, **Run**, and look for **Success. No rows returned.**

Then:
- **Studio → Pages** lets you correct an aesthetic's introduction and decade, add facts (marked *documented*, with a source, or *interpretation*), and choose related aesthetics.
- On any aesthetic page, while signed in as admin, each card has **★ Feature** and **Hide here** buttons. Featured finds open the page and fill Discover's editorial share.

**Undo:** `supabase/rollback/0006_aesthetic_pages.sql`. That deletes your page corrections, hidden pictures and featured marks. Saved finds stay.

## 13. Turn on Contribute and Review (5 minutes)

1. Same as step 9, with `supabase/migrations/0007_contributions.sql`: a **new, empty** SQL tab, paste, **Run**, and look for **Success. No rows returned.**
2. In Supabase, open **Storage**. You should see two new buckets:
   - **contrib-pending** (private): pictures waiting for review. Nobody can open these except through Studio.
   - **contrib-public** (public): pictures you approved.
   If they're missing, tell Claude.
3. **Try it yourself first.** Contributions stay closed to members, but admins can always post. Click **Contribute** in the top bar and share a picture, a link (YouTube and Spotify links play on the page) and some knowledge.
4. Open **Studio → Review**. For each one, choose **Publish**, **Ask for changes** or **Don't accept**. The last two need a short message, which the contributor sees.
5. **When you're ready for friends to post,** go to **Studio → Switches** and turn **off** "Stop all contributions". Picture uploads have their own switch, "Stop image uploads", so you can open links and knowledge first.

New members can send 3 contributions a day (Studio → Switches → daily limit). Everything waits for your review.

**Then run `supabase/migrations/0008_found_pictures.sql` the same way** (step 14 below).

**Undo:** `supabase/rollback/0007_contributions.sql`. That deletes all submissions. Published contributions stay on the site, and pictures stay in Storage until you delete them there.

---

### Emergency switches (Studio, then Switches)

- **Pause all new sign-ups:** nobody new can join, even with an invite.
- **Invite-only sign-ups:** on by default.
- **Uploads, contributions and automatic publishing:** off until Phase 5 builds their safety checks. Turning them on now does nothing, because those features don't exist yet.

### If something breaks

- **Website:** in Vercel's **Deployments**, choose the previous deployment and click **Instant Rollback**.
- **Accounts only:** delete the `SUPABASE_PUBLISHABLE_KEY` variable in Vercel and redeploy. The Sign in link disappears and everything else keeps working.
- **Database:** run the rollback file from step 3. **Warning:** this deletes all profiles and invites.

## 14. Let people share pictures they found (1 minute)

Run `supabase/migrations/0008_found_pictures.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.** After this, the picture form offers **"I found it"** (no license needed; where it's from and who made it are optional) or **"I made it"**.

Run the files in number order. **0006 before 0007 before 0008.** Each file is all-or-nothing, so if one fails, nothing changed: run the missing earlier file, then try again.

**Undo:** `supabase/rollback/0008_found_pictures.sql`.

## 15. Turn on reports and copyright notices (1 minute)

Run `supabase/migrations/0009_reports.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **A small flag button** on every card, and a **Report** button on each item's page. Members choose what's wrong; visitors are asked to sign in.
- **A copyright notice form** at `/#copyright`. Anyone can use it, with or without an account.
- **Studio → Reports**, where you choose **Take down**, **Keep it** or **Put it back**. Taking something down hides it everywhere at once.
- **Automatic hiding:** if three different members report the same thing, it's hidden until you decide.
- **Disputes:** a member whose post was taken down for copyright can dispute it once, from Contribute → Your contributions.
- **Strikes:** copyright takedowns count against the member who posted. At 3 (Studio → Switches → strike limit), they can no longer contribute. You can lift that in Members.

**Undo:** `supabase/rollback/0009_reports.sql`. That deletes all reports. Anything already taken down stays down.

## 16. Turn on Appreciate, New to me and private notes (1 minute)

Run `supabase/migrations/0010_reactions_and_notes.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **♥ Appreciate** and **✦ New to me** buttons on every card (top left, when you point at it) and on each item's page.
- **Private notes:** the box that opens when you save something has a **Private note**, and the item's page shows it.
- **Library filters:** Library can show **Saved**, **Appreciated** or **New to me**, and its search includes your notes.
- **Private impact counts:** members who shared something see private counts on Contribute → Your contributions (for example "3 appreciated it"). Nobody ever sees who reacted, and there are no public counts.

**Undo:** `supabase/rollback/0010_reactions_and_notes.sql`. That deletes all reactions and notes on saves. The saves themselves stay.

## 17. Turn on trust levels and suggested edits (1 minute)

Run `supabase/migrations/0011_trust_and_suggestions.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **Trust levels that change on their own.** A member becomes **Established** after 5 published posts and **Trusted** after 20. A post taken down in the last 90 days moves them back to **New member**. Higher levels can send more each day; Trusted members' links and knowledge can go live without waiting (only while **Pause auto-publish** is off). You can change the numbers in **Studio → Switches**.
- **Your say wins.** If you set someone's level by hand in **Studio → Members**, it stops changing on its own. **Back to automatic** undoes that. Members also has **Can't contribute** and **Suspended** checkboxes and a record of each member's posts and takedowns.
- **Suggest an edit.** Every aesthetic page has a **Suggest an edit** link. Members can add or correct a fact, suggest a related aesthetic, a decade or a better introduction. You decide in **Studio → Edits**. Accepted edits are credited on the page ("Improved by @name").
- **Earlier versions** of each page are kept. Studio's page editor can restore one.
- **Add to a collection:** while sharing something, members can pick one of their collections. It's added once the post is published.

**Undo:** `supabase/rollback/0011_trust_and_suggestions.sql`. It deletes all suggested edits and earlier page versions, and turns off automatic trust levels. Members keep their current levels.

## 18. Turn on following people, recognition and notifications (1 minute)

Run `supabase/migrations/0012_people_and_notifications.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **Follow people:** every public profile gets a **Follow** button. The new posts of people you follow show at the top of **Discover → Following**. It's private: nobody can see who follows them, and there are no follower counts.
- **Recognition:** in **Studio → Recognition** you can name someone a **founding contributor** (once per person) or a **featured contributor** for an aesthetic. Each needs a short reason, which is shown on their profile. Featured contributors are also named on that aesthetic's page. Nothing is given automatically.
- **Notifications:** a bell in the top bar. Members hear when their post goes live, is sent back or taken down; when a suggested edit is accepted or declined; when they're recognized; and, once a day per post, how many people saved it or reacted to it (never who). Members choose which kinds they get in **Settings → People and notifications**. Notifications are on the site only; nothing is emailed.

**Undo:** `supabase/rollback/0012_people_and_notifications.sql`. It deletes all follows between members, all recognition and all notifications. Nothing else is touched.

## 19. Turn on Open Archives (1 minute)

Run `supabase/migrations/0013_open_archives.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **Studio → Open Archives:** post a request for something an aesthetic is missing, for example "Period reviews of Googie diners". Studio suggests real gaps: aesthetics people follow that have few discoveries. You choose what kind of contribution you want, an interest it matches (optional) and how wanted it is.
- **The Open Archives page** (a tab in Contribute) lists open and filled requests. Signed-in members see the ones matching their interests or the aesthetics they follow first, and **Discover → For you** shows up to three of those. An aesthetic's page shows its open requests.
- **Answering:** **Answer this** opens Contribute with the aesthetic filled in. It's checked and reviewed like any contribution.
- **Filling:** once an answer is published, press **Mark as filled** in Studio → Open Archives and write a short reason. The contributor gets an Open Archives recognition on their profile and a notification. You can also close a request without filling it, reopen it, or delete it.

**Undo:** `supabase/rollback/0013_open_archives.sql`. It deletes every request and every Open Archives recognition. Contributions that answered a request are kept.

## 20. Turn on Rabbit Trails (1 minute)

Run `supabase/migrations/0014_rabbit_trails.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **Path history:** when a signed-in member follows links from one aesthetic to the next, the path (for example Cottagecore → Cozy Gamer → Cozycore) is kept in their private history. Only they can see it. It's never shown on profiles. They can switch it off or clear it on **Library → Your trails**. Only the newest 100 paths are kept.
- **Save trail:** a button on the path bar at the top of an aesthetic. A saved trail can be renamed, deleted, walked again step by step, and **shared**: anyone with the link can open it, and it's listed on the member's profile if the profile is public.
- **Data export** now includes trails and path history.

**Undo:** `supabase/rollback/0014_rabbit_trails.sql`. It deletes every saved trail and all path history.

## 21. Turn on Aesthetic DNA, connections and the map (1 minute)

Run `supabase/migrations/0015_dna_and_connections.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **Aesthetic DNA:** in **Studio → Pages**, open an aesthetic and use **Add to the DNA**. Each entry is one part of what the aesthetic is made of (colour palette, typography, motifs, materials, textures, silhouettes, architecture, periods, artists, designers, influences, music). Mark each one **Documented** (needs a source), **Interpretation** or **Editorial suggestion**. The page shows it as an "Aesthetic DNA" card near the top. Page history keeps earlier versions, as for facts.
- **Connections:** typed links between two aesthetics, each with a short explanation (for example Victorian → Cottagecore, influence). Add them in **Studio → Connections**. Members can suggest them with **Suggest a connection** on any aesthetic page. Suggestions wait in Studio → Connections, where you accept them or decline with a message, and the member gets a notification either way. Published connections show on both aesthetics' pages.
- **The map:** **See the map** on any aesthetic page shows it in the middle, its connections around it and theirs one step further out. Each line is labelled with how they're connected. A plain list sits underneath for anyone who can't use the drawing.

**Undo:** `supabase/rollback/0015_dna_and_connections.sql`. It deletes every connection and suggestion, and every page's DNA. The rest of each page is kept.

## 22. Turn on editorial sections (1 minute)

Run `supabase/migrations/0016_editorial.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **Studio → Editorial:** pick things for six sections, each with a short note in your words:
  - **Discovery of the Week:** one find, for seven days unless you set an end.
  - **Through Their Eyes:** a member's public collection, or a member.
  - **Forgotten Worlds:** aesthetics.
  - **Sounds from the Rabbit Hole:** finds.
  - **From the Archives:** finds.
  - **Hidden Gems:** finds or aesthetics.

  To pick a find or a collection, paste the link of its page. You can schedule a pick for later, end it, or remove it.
- **Where it shows:** a **From the editors** block on the home page (Discovery of the Week and up to two more sections), the full **From the editors** page, and an **Editorial** tab in Discover.
- **Nothing fake:** only what's really public is shown. A find must be published, and a collection or a member's profile must be public. A section with nothing in it isn't shown at all, and with no picks the home page looks as it does now.

**Undo:** `supabase/rollback/0016_editorial.sql`. It deletes every pick. The finds, aesthetics, collections and members themselves are not touched.


## 23. Turn on reporting for trails, collections and profiles (1 minute)

Run `supabase/migrations/0017_member_reports.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **A Report button** on shared trails, public collections and other members' profiles. It works like the one on cards: members choose what's wrong, and visitors are asked to sign in first.
- **Studio → Reports** lists these together with reports about finds, marked **Shared trail**, **Public collection** or **Profile**, with the owner.
  - **Take down:** makes it private. Its owner can still see and edit it, but can't make it public again until you choose **Put it back**.
  - **Keep it:** closes the reports.
- **Three different members** reporting the same thing hide it until you decide, as with finds.
- **The owner is told** when it's made private and when it can be public again. They're never told who reported it.

**Undo:** `supabase/rollback/0017_member_reports.sql`. It deletes reports about trails, collections and profiles (reports about finds are kept). Anything taken down stays private; its owner can make it public again.

## 24. Turn on feedback and Studio → Beta (1 minute)

Run `supabase/migrations/0018_beta.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds:
- **A Feedback button** in the corner for signed-in members. They choose "An idea", "Something's wrong", "Something you love" or "Something else" and write a message. They can also include the page they were on (its address only). They see their earlier feedback and your replies.
- **Studio → Beta** shows real numbers from the database:
  - **People:** members, who joined, who came back, and invites used.
  - **Activity:** in the last 7 days.
  - **Moderation:** what's waiting and how old it is, and how long decisions took over the last 30 days.
  - **Space:** the database and files against the free plan's limits.
  - **Feedback:** reply (the member is notified), mark as read or done, or delete.
- **Limits:** at most 10 pieces of feedback a day per member; suspended members can't send any.

`docs/BETA.md` is the checklist for starting the beta.

**Undo:** `supabase/rollback/0018_beta.sql`. It deletes all feedback.

## 25. Keep members' private settings private (1 minute)

Run `supabase/migrations/0019_profile_privacy.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

**Why:** until now, anyone could read every public member's private settings through the database's web address, even without signing in. That included their chosen interests, notification choices, whether trail history was on, and when they confirmed they're 18 or over. Nothing on the website showed these, but they could be fetched.

**After this step:**
- Visitors and other members can read only the public parts of a profile: username, name, bio, website, pictures, favourite aesthetics, and when they joined.
- Each member still sees all of their own settings.

**Check it worked:** open the site, sign in, and visit **Settings**. Your interests and notification choices should still be there.

**Undo:** `supabase/rollback/0019_profile_privacy.sql`. Only use it if the site breaks after this step: it makes the private settings readable again.

**Security check:** `supabase/tests/security-audit.sql` is a read-only check you can run in the SQL editor at any time. It lists anything risky: tables without row rules, tables visitors can write to, profile columns visitors can read, and who can change roles. The comments say what each part should show.

## 26. Turn on publications: Takes, Edits, Finds, Originals and Manifestos (1 minute)

(There is no step for migration 0020: it was retired. If you ran it, see `supabase/rollback/0020_foryou_pictures.sql`.)

Run `supabase/migrations/0021_publications.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it adds (the screens come in the next pull requests):
- **One place for all five kinds of post**, each labelled with where it came from: a member, **Rabbit Hole Editorial**, an outside recommendation (with the original's address, platform and author), an archive reference, or a **demo**.
- **Demos are for admins only.** The database itself hides them from visitors and members, so a demo can never appear publicly.
- **Members** write drafts and send them for review. Only admins publish. Editing a published post sends it back for review. Members can't mark their own posts as editorial, seed or demo.
- **What each kind needs before review:** a Take needs some writing; an Edit a title and at least two pictures; a Find a link; an Original a picture; a Manifesto the name of its idea and some writing. Every picture needs a description.
- **Seed content** can be retired from For You without deleting it, and a setting (`foryou_stage`, 1–4) records how far For You has moved from seed content to the community.
- Every change of status is logged.

**Undo:** `supabase/rollback/0021_publications.sql`. It deletes every post.

## 27. Turn on members' posts: sharing, upvotes and reporting (1 minute)

(The demo posts from the previous version of this step are gone: this migration deletes them, as you asked.)

Run `supabase/migrations/0022_member_posts.sql` in a **new, empty** SQL tab and look for **Success. No rows returned.**

What it turns on:
- **Sharing.** Signed-in members get **Share something** (at `#share`, on For You, on their profile and on the Posts page). They pick Take, Edit, Find, Original or Manifesto, write it, save drafts, and press **Send for review**. Nothing is public until you publish it in **Studio → Publications**. They get a notification when you decide.
- **Pictures.** For Edits, Finds and Manifestos, members pick pictures from Rabbit Hole's picture search or their saved finds; each keeps its credit and licence. For Originals they upload their own picture, which stays private until you publish the post. **Uploads follow your existing switch: Studio → Switches → picture uploads.** While uploads are off, Originals can't be posted (the other four kinds work).
- **Upvotes.** One per member per post, not on your own. Everyone sees the count; nobody sees who upvoted.
- **Reporting posts**, like trails and profiles. Decide in Studio → Reports.
- **The new For You is everyone's For You** (since 2026-12-14; no switch needed). Anyone who wants the old feed can still open `?foryou=old`.

**Then, in Studio → Switches** (https://rabbit-hole-kappa-three.vercel.app/studio.html#switches), turn on:
- **Contributions** (so members can send posts and page contributions), and
- **Picture uploads** (so members can post Originals and add their own pictures to aesthetic pages).

The **Create** page (the custard **+ Create** button in the top menu, https://rabbit-hole-kappa-three.vercel.app/#contribute) sorts everything by the kind of media: **Make a post** (Take = writing, Edit = 2+ pictures, Find = a link, Original = your own picture, Manifesto = a longer essay) or **Add to an aesthetic's page** (a picture, a link, some knowledge), plus Open Archives and fixing a page.

**Undo:** `supabase/rollback/0022_member_posts.sql`. It deletes every upvote, every report about a post, and pictures still waiting for review. It can't bring the demo posts back.

## 28. Turn on picture recognition with Google Gemini, capped at $15 a month (10 minutes)

What it does:
- **In the picture viewer**, it names what's in a picture and makes each a rabbit hole. For example, the Sonic title screen on the 16-bit page gets **In this picture: Sonic the Hedgehog**, and pressing it falls into Sonic.
- **In For You**, it leaves out pictures that don't show their aesthetic, and favours ones that clearly do.
- **Pictures for each aesthetic:** it suggests what to photograph-search for (for Protein Packaging: protein powder tubs, protein bar wrappers, shake bottles) and which Wikipedia article is about the same subject, if any. Saved for everyone.
- **Songs:** for each aesthetic or topic, it suggests real songs that fit (once, saved for everyone). For You plays a suggestion only if Apple Music has that exact song by that artist. Before this, For You searched Apple Music for the aesthetic's name, so the 16-bit page played songs that just happened to be called "16 Bit".

Each picture is looked at once and the answer is saved for everyone, so a picture is never paid for twice. People are never named from their faces: a person is named only if the picture's caption already names them.

**What it costs.** About $0.0002–$0.0006 a picture, so $15 covers roughly 25,000 or more pictures. The site stops by itself:
- at your monthly cap ($15 to start);
- at a tenth of the cap in any one day ($1.50), so a busy day can't use up the month.

Spending is worked out from the usage Google reports for every call, and Studio → Overview shows it.

1. **Run the two database changes**, one at a time, each in a **new, empty** SQL tab in Supabase, and look for **Success. No rows returned.** after each:
   - `supabase/migrations/0023_picture_recognition.sql`: https://github.com/sarafina-chea/rabbit-hole/blob/main/supabase/migrations/0023_picture_recognition.sql
   - `supabase/migrations/0024_vision_alerts.sql`: https://github.com/sarafina-chea/rabbit-hole/blob/main/supabase/migrations/0024_vision_alerts.sql
   - `supabase/migrations/0025_server_access.sql`: https://github.com/sarafina-chea/rabbit-hole/blob/main/supabase/migrations/0025_server_access.sql. **If you already ran 0023 and 0024, run just this one.** It lets the website's server use the picture tables (without it, pictures answer "Something went wrong"), adds the saved song ideas, and also fixes the notifications the server sends (for example "your post is published"), which had been failing quietly.
   - `supabase/migrations/0026_picture_ideas.sql`: https://github.com/sarafina-chea/rabbit-hole/blob/main/supabase/migrations/0026_picture_ideas.sql. Run it after 0025. It keeps Gemini's picture ideas for each aesthetic (what to search for, and which Wikipedia article is the same subject).
   - Open them on the **main** branch (the links above). An older branch won't have them and GitHub will say "404 - page not found". On each file's page, the copy button at the top right of the file copies all of it.
2. **Get a Gemini key.**
   - Go to Google AI Studio, https://aistudio.google.com/apikey, and sign in with your Google account.
   - Click **Create API key**, choose or create a project, and copy the key.
   - **Keep the key private:** paste it only into Vercel, never into a chat, an email or the repository.
3. **Set up billing in Google.**
   - Free use has low daily limits, and Google may use what's sent on the free tier to improve its products. The pictures sent are public pictures, but you may prefer the paid tier.
   - To pay as you go, click **Set up billing** next to the key in AI Studio.
   - **Backstop (recommended):** in Google Cloud's **Billing → Budgets & alerts**, make a budget of $15 a month with email alerts. Google's budgets warn you; they don't stop spending. The site's own cap is what stops it.
4. **Put the key in Vercel.**
   - Go to your project, then **Settings**, then **Environment Variables**, and add:
     - **Name:** `GEMINI_API_KEY`
     - **Value:** the key
     - **Environments:** Production (and Preview if you like)
   - Then go to **Deployments**, open the "…" menu on the latest deployment, and click **Redeploy**.
5. **Switch it on.**
   - Open https://rabbit-hole-kappa-three.vercel.app/studio.html#switches.
   - Tick **Picture recognition (Google Gemini)** and press **Save**.
   - The cap is just below it, **Picture recognition: monthly cap (US $)**. Change it any time; setting it to 0 stops all spending.
6. **Check it.**
   - Open a few aesthetic pages and click pictures.
   - After a minute, **Studio → Overview** shows **Picture recognition: On**, what's been spent and which model answered.
   - If it says "Last problem", the message there says what Google answered (for example, an invalid key).

**When the money runs out.** You're told twice a month at most, under the bell (and by email if you set it up below):
- **at 80%** ("Picture recognition has used 80% of this month's $15.00"), while it carries on;
- **when the cap is reached** ("...reached this month's $15.00 cap and has stopped").

Then it goes back to the old way by itself:
- nothing more is sent to Google;
- new pictures are shown without a check, as before;
- pictures already checked keep their saved answer, which costs nothing.

On the 1st of the next month it starts again by itself. To restart it sooner, raise the cap in Studio → Switches.

**Optional: get the alerts by email too**, through Brevo, which you already use for sign-in emails. In Vercel's Environment Variables, add:
- `BREVO_API_KEY`: a Brevo API key (in Brevo: your name, top right, then **SMTP & API**, then **API Keys**, then **Generate a new API key**);
- `ALERT_EMAIL`: the address to send alerts to;
- `ALERT_FROM` (only if different from `ALERT_EMAIL`): a sender address that's verified in Brevo.

Then redeploy. Without these, the alerts still appear under the bell.

**Which model.** It uses Google's cheapest picture-reading model, Gemini Flash-Lite. If Google has retired one version, it moves to the next by itself. Prices used for the cap:
- 2.5 Flash-Lite: $0.10 per million tokens in, $0.40 out;
- 3.1 Flash-Lite: $0.25 in, $1.50 out;
- 3.5 Flash-Lite: $0.30 in, $2.50 out.

These were checked on 2026-12-14 from published price lists, because Google's own page couldn't be opened from the build machine. If Google's pricing page shows different numbers, add `GEMINI_PRICE_IN` and `GEMINI_PRICE_OUT` (dollars per million tokens) in Vercel. A model the site doesn't know is priced high on purpose, so the cap still holds.

**Undo:** switch it off in Studio (nothing is sent to Google while it's off). To remove it completely, run `supabase/rollback/0026_picture_ideas.sql`, then `supabase/rollback/0025_server_access.sql`, then `supabase/rollback/0024_vision_alerts.sql`, then `supabase/rollback/0023_picture_recognition.sql`; it deletes the saved answers, the song ideas and the spending record.
