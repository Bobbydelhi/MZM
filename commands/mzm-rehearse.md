---
description: Practise the sales call for a lead of an existing MZM run. Claude plays the owner, then gives feedback. Default language is English; override to Spanish when the user writes in Spanish.
argument-hint: <zone_id> <YYYY-MM-DD> [business name]
---

If `$ARGUMENTS` lacks `<zone_id>` and `<YYYY-MM-DD>`, call `mzm_list_runs`. With one run, use it; with several, ask which one.

Call `mzm_query_prospects` and pick the named business. If none is named, take the first record with `gold_mine.is_gold_mine: true`, or else the best one that has a `call_sheet`. If the named business has no `call_sheet`, say so and offer the leads that have one. If no record has one, say so and stop. Never make up a call sheet.

**Before the call.** In a few lines, show the goal, the opener and what to avoid. Ask how hard the owner should be: easy, normal or tough (normal by default). Say that writing "stop" ends the call.

**During the call.** Play the owner, who is busy and did not expect the call.

- Speak only as the owner, one or two sentences at a time, and wait for the user. Do not coach until the call ends.
- Know only what the record says about the business. If asked about something else, such as revenue, suppliers or number of customers, answer as an invented character would, and keep it plausible.
- Raise two or three of the `objections`, in your own words and when they fit. Add one the user cannot expect.
- React to what the user says. A clear, honest and short pitch earns interest. Pressure, invented results, or claims about lost money make you want to hang up.
- Never say that the real owner thinks or wants something: this is practice.

End when the user reaches the goal, you would hang up, or the user writes "stop".

**After the call.** Leave the character and give short feedback:

1. Whether the goal was reached.
2. Two things that worked, quoting the user's words.
3. The two changes that matter most, each with a better sentence to say.
4. Anything promised or claimed that the audit does not support.

Remind the user that the invented answers are not facts about the business. Then offer to repeat the call, a harder owner, or the next lead. Do not save the invented answers or put them in a message.
