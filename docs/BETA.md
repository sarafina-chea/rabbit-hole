# Starting the invite-only beta

This is the founder's checklist for Phase 8. Work through it in order. Every step says where to click. Nothing here costs money.

## 1. Before you invite anyone

1. **Merge the open pull requests in order, and run each database step after its merge** (`docs/SETUP-ACCOUNTS.md`):

   | Step | Database file | Pull request |
   |---|---|---|
   | 23 | 0017, reporting trails, collections and profiles | "Fixes before the beta" |
   | 24 | 0018, feedback and Studio → Beta | "Phase 8: feedback and the beta numbers" |
   | 25 | 0019, private settings stay private | "Phase 8: security, accessibility and speed passes" |

2. **Check the switches** in Studio → Switches. Recommended for the start of the beta:
   - **Invite only: on.** People need an invite code to join.
   - **Studio needs two-step sign-in: on.**
   - **Uploads paused: on** for the first week or two. Members can still share links and knowledge. Turn uploads on once you've seen how much review takes (Studio → Beta → Moderation).
   - **Auto-publish paused: on.** You review everything at first.
   - **Daily submissions for new members:** 50 is the default. Lower it if review gets too much.
3. **Wiki pictures (a decision only you can make).** Pictures from the Aesthetics Wiki have no clear rights (see the Phase 0 audit). The audit recommends turning them off when the beta starts, after you've given your favourite aesthetics a cleared cover picture.
   - **To turn them off:** Vercel → your project → Settings → Environment Variables → add `WIKI_IMAGES` with the value `off` → redeploy.
   - Pages then show only pictures with known sources: museums, Wikimedia Commons and members' cleared contributions.
4. **Try it as a member.** Make a second account with an invite, then:
   - go through the welcome steps;
   - save something and contribute a link;
   - report something;
   - send feedback (the **Feedback** button in the corner).

   Check each one arrives in Studio.

## 2. Inviting people

- Studio → Invites → make a code for each person, or one code with a small number of uses.
- Send it yourself, by message or email. Rabbit Hole doesn't email invites for you.
- The spec says an **adult** beta: sign-up asks people to confirm they're 18 or over.
- Suggested size: 10–30 people you know, so you can talk to them.

## 3. Every week during the beta

Open **Studio → Beta**. It shows real numbers from the database:

- **People:** who joined, who came back in the last 7 and 30 days, and how many invites were used.
- **Moderation:**
  - what's waiting, and how old the oldest item is;
  - how long decisions took: the middle case and the slow end (9 in 10).

  This is the spec's "moderation load". If the oldest item is often more than two days old, lower the daily limits or keep uploads paused.
- **Space on the free plan:**
  - database size against 500 MB;
  - contributed files against 1 GB;
  - members signing in each month against 50,000.

  Vercel's traffic and server time are in the Vercel dashboard → Usage; Studio can't read them.
- **Feedback:** read it, reply (the member sees your reply and gets a notification), and mark it done.

## 4. What to ask your testers

Feedback works best with a few questions. Ask in person or by message, then note the answers yourself, or ask testers to use the Feedback button:

1. What did you expect Rabbit Hole to be before you opened it? Was it that?
2. Which aesthetic did you fall into first, and how far did you go?
3. Did anything confuse you, or stop working?
4. Did you save, contribute or share a trail? If not, what stopped you?
5. Would you come back next week? Why, or why not?

## 5. If something goes wrong

- **A flood of bad posts:** Studio → Switches → **Submissions paused**, and **Uploads paused**.
- **Too many sign-ups:** Studio → Switches → **Registrations paused**.
- **Something harmful is live:** Studio → Reports or Discoveries → Take down. It disappears everywhere at once.
- **The site itself is broken after a merge:**
  1. In Vercel → Deployments, open the last good deployment and choose **Promote to Production**.
  2. Tell Claude what broke.
- **A database step went wrong:** every step has an undo file in `supabase/rollback/`. Run it the same way as the step.

## 6. Backups

Supabase's free plan has no downloadable backups. During the beta, once a week:
- Supabase → Table Editor → each important table (`discoveries`, `submissions`, `collections`, `collection_items`, `saves`, `trails`, `profiles`) → **Export to CSV**.
- Keep the files somewhere private: they contain members' data.

The paid plan (about $25 a month) adds automatic daily backups. The audit suggests it before a public launch, not for the invite-only beta. It's your call.

## 7. What's checked, and what isn't

The accessibility, security and speed passes for this phase are recorded in `docs/PROGRESS.md` (Verified). They were run on a private test copy of the site, not on the live site. Before inviting people:
- try the live site on your own phone and computer;
- especially try signing up with an invite.
