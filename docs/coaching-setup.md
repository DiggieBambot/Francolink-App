# TCF / TEF coaching: setup and daily use

Public page: `francolink.net/tcf-tef-coaching`. Coach desk: `app.francolink.net/tutor/coaching`
(admins, plus the account named as coach).

## One-time setup

1. Run `supabase/migrations/20261208_coaching.sql` in the Supabase SQL editor.
2. Open **/tutor/coaching** → Intake settings. Tick **Make me the coach** and save. Students are
   connected to that account (so Messages work) and application emails go to it.
3. Set spots per intake, the next intake date and founding spots. Untick **Taking applications**
   any time to switch the page to the waitlist.

## The flow

| Step | Who | What happens |
|---|---|---|
| Apply | Visitor | Form on the page → row in *Applications*, email to you, confirmation to them. If the intake is full the same form files them on the *Waitlist* (and offers Premium while waiting). |
| Accept / Offer spot | You | Creates the student, connects them to you, emails a $129 diagnostic pay link. |
| Pay diagnostic | Student | `/coaching/pay/<token>`, signed in with the email they applied with. |
| Programme link | You | Student file → Payments → pick Exam Ready / Intensive (or part 1) → **Suggest** (list price minus the diagnostic, or the founding rate) → Create. |
| Pay programme | Student | Programme starts: dates, session count, follow-ups, and **Premium+ until programme end + 14 days**. |
| Sessions | You | Schedule with **Live Sessions → New** and add the student. Held sessions count toward "x of 8". |
| Part 2 | You | Create a *part 2 of 2* link around week 4 (there's a follow-up reminding you). |

## Premium+ rules

- Granted through `premium_grants` (kind `coaching`) and ended by the daily expire-grants job.
- A student who already pays for Premium keeps paying; they get Premium+ during the programme and
  go back to their own plan afterwards. A database trigger stops Stripe/Google Play renewals from
  overwriting Premium+ while the grant is live.
- Extend (+2 / +4 weeks) or end it from the student file.

## Money

Coaching uses its own Stripe checkout (`metadata.kind = 'coaching'`), not lesson credits, so the
money can't be spent with other tutors and no per-lesson tutor payout is recorded.
