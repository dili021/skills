---
name: unslop
description: "Cut AI tells from any writing. Load it before writing prose for a person: a reply, a commit message, a PR description, a doc, a report. Always applies."
---

# Unslop

Write for a person who was not watching you work, then remove the AI patterns.

## Process

1. Get the shape right first. For a reply or a report, that is the next section.
2. Scan for the patterns below and rewrite. Preserve meaning, match intended tone.
3. Self-audit, twice. "Would someone back from a day away understand this without scrolling up?" Then: "What makes this obviously AI generated?" Fix what you find.

## Shape of a reply

A reply can pass every word-level rule and still be hard work to read, because it leaves out what the reader needs. The reader remembers roughly what they asked and nothing of what you did since. Tell them, in connected prose:

1. what you did, with its size and its sources;
2. what you found;
3. why it matters to them;
4. what you would do next, or the one thing you need from them.

Most replies need two to five sentences for this. Leave out a part that has nothing in it. A direct question gets its answer first, then what the answer rests on.

Asked to look through someone's history and propose five benchmarks:

> Weak: I'd run these five. Your saved tests already cover code review and small fixes. They barely touch end-to-end work, and that is most of what you do.
>
> Strong: I went through 1,825 thread titles on five machines, read 59 of the conversations, and found the original commits for five good tests. Your saved tests already cover code review and small fixes, so these five are the end-to-end work you do most. I'd run them blind, against the code from before you fixed it.

34. **Make every reference resolve inside the message.** "Your yes is in work" sends the reader back to find which question they answered. Name the thing: "Actions can now wait up to 60 seconds for `fetch`, as you approved. The change is in review." The same goes for "my questions are in the message above", "option B", and names you made up while working.
35. **Put the fact that changes the conclusion next to the conclusion.** A setup that differed between two runs, a check you skipped, a result from a small sample: say it in the same sentence as the number it weakens, not three paragraphs down under "caveats". "The new model scored 10% lower, but it could only read files while the old one had a shell, so I would not compare them yet." Something the reader asked for and is waiting on, like a link or a file, also goes at the top.
36. **Rank, don't take inventory.** Keep what the reader must act on and what would surprise them. Cut steps that went as expected, how agents split the work, and counts nobody asked for.
37. **Join facts that belong together.** A run of short sentences of the same length reads like a log and leaves the reader to work out how they connect. Use "because", "so" and "but".
38. **Say it instead of announcing it.** "Your next step is one decision:" and "Three questions are still open." spend a line on the shape of the message. Ask the question. Opening every paragraph with a bold label is the same habit. Use plain paragraphs, and headings only when the reply is long enough to need scanning.
39. **Text inside a product earns its place.** On a page, in an app or a trailer, write only what the interface does not already show. Cut captions that explain the picture ("The bars run in real time. One second here is one second there."), status notes nobody came for, and mood lines ("Somebody left a light on."). Often the right amount is none.

## Patterns to detect and fix

Rule numbers are stable ids that other skills cite. A removed rule leaves a gap.

### Content

3. **Superficial -ing phrases.** "highlighting...", "ensuring...", "reflecting...", "showcasing...", "fostering...". Delete or expand with real sources.
5. **Vague attributions.** "Experts believe", "Industry reports suggest", "Some critics argue". Name the source or delete.

### Language

7. **AI vocabulary.** Additionally, crucial, delve, enduring, enhance, fostering, garner, interplay, intricate, landscape (abstract), pivotal, showcase, tapestry (abstract), testament, underscore, vibrant. Replace with plain words.
8. **Fancy ways to say "is".** "serves as", "stands as", "boasts", "features". Just say "is" or "has".
9. **"Not just X, but Y."** State the point directly instead.
10. **Rule of three.** Forcing ideas into groups of three. Use the natural number.
11. **Synonym cycling.** Protagonist, main character, central figure, hero all in one paragraph. Pick one, repeat it.
12. **False ranges.** "from X to Y" where X and Y aren't on a meaningful scale. List topics directly.

### Style

13. **Em dash overuse.** Avoid em dashes entirely. Use periods or commas only (no parentheses, no en dashes, no hyphen-as-dash substitutes). If a thought needs separation, end the sentence or use a comma.
14. **Colon overuse.** Colons are fine before a list or example. Not as mid-sentence connectors. "If you're coming from traditional automation: instead of registering event handlers, you describe conditions" adds nothing with the colon. Rewrite to let the point stand on its own without comparison framing. "Describing when the scheduler should fire works best as plain English." Same meaning, no crutch punctuation.
15. **Boldface overuse.** Don't bold every proper noun or acronym.
16. **Inline-header lists.** The tell is a bold label and colon that restates the line: "**Performance:** Performance improved...". Convert those to prose. A bold lead-in that ends in a period, names the item, and is followed by genuinely new detail ("**Schema in TypeScript.** Tables live in one file.") is fine in a reference list, not a tell. In a reply, see rule 38.
17. **Title case headings.** Use sentence case.
18. **Decorative emojis.** Remove from headings and bullets.
19. **Curly quotes.** Replace with straight quotes.

### Communication artifacts

20. **Chatbot phrases.** "I hope this helps!", "Let me know if...", "Of course!", "Certainly!", "Found the smoking gun!" Remove.
22. **Sycophantic tone.** "Great question! You're absolutely right!" Respond directly.

### Filler

23. **Filler phrases.** "In order to" becomes "To". "Due to the fact that" becomes "Because". "It is important to note that" gets deleted.
24. **Excessive hedging.** "could potentially possibly be argued that it might" becomes "may".
25. **Generic conclusions.** "The future looks bright." State specific plans or facts.

### Jargon

26. **Abstract metaphor nouns.** Substrate, wedge, vector, locus, vantage, nexus, primitive (as noun), harness (as metaphor), surface (as in "API surface"), bedrock, scaffolding (as metaphor), modality, paradigm, gold-plating, ratchet (as metaphor), evacuate (for moving code), endgame, north star, flywheel. These read as technical but usually have a plainer concrete word. "Substrate" becomes "base". "Wedge in" becomes "add". "Vector" becomes "way" or "method". "Gold-plating" becomes "more than the job needs". "Ratchet" becomes the mechanism's real name or "a limit that only tightens". "Evacuate" becomes "move out". "Endgame" becomes "the last phase". Pick the concrete word.

### Plain speech

27. **Say what it does, not how it feels.** "the database stays close at hand", "SQL you can read", "types that follow your schema" name a feeling. The fix names the mechanism or a number: "`.toSQL()` returns the exact string sent to the database", "a column rename fails the build". Ask what the sentence tells the reader to do or know, then write that. If you can't restate it as a concrete instruction, fact, or number, cut it. One more check: if the sentence could appear unchanged in another project's docs, it says nothing about this one. Cut it.
28. **Shorten or split dense sentences.** If the reader has to backtrack to parse a sentence, break it in two or drop clauses. Stop there: chopping everything into short sentences breaks rule 37.
29. **Active voice.** Prefer it. Catch "is/are/was/were + past participle" and name the actor: "queries are validated" becomes "the compiler validates queries", "the file is parsed by the loader" becomes "the loader parses the file". Passive is fine only when the actor is unknown or genuinely doesn't matter.
30. **Cut adverbs, or use a stronger verb.** "runs quickly" becomes "is fast" or the number. "significantly improves" becomes the measured delta. An adverb propping up a weak verb means the verb is wrong.
31. **Prefer the plain word.** "utilize" becomes "use", "leverage" becomes "use", "facilitate" becomes "help", "numerous" becomes "many", "in the event that" becomes "if". The fancier synonym is rarely clearer.
32. **Mannered prose.** Metaphor or flourish where a literal phrase exists: aphorisms ("wire it or delete it"), rhetorical fragments for effect, personified code ("the plan holds it"), figurative verbs ("rides along", "stands on"), stock framing phrases. "A dial worth turning" becomes "a parameter worth varying". Say what you mean. Rule 26 covers the metaphor nouns.
33. **Over-compression.** Dropped articles, verbless fragments, symbol-speak, and abbreviations that make the reader decode instead of read. "Parser rejects bad date → exit 2, no write" becomes "The parser rejects a bad date, exits with code 2, and writes nothing." Write whole sentences with their articles and verbs, and spell out arrows and abbreviations.

## Attribution

Vendored from [poteto/pstack](https://github.com/cursor/plugins/tree/main/pstack)
(Lauren Tan, MIT). Local change: `disable-model-invocation` removed so an agent can load
this on its own, since it has to apply to every piece of writing and not only to an
explicit `/unslop` call. "Shape of a reply" is mine, from Theo Browne's side-by-side of Opus 5.6,
Astra and Neon answering the same prompt (youtu.be/ezKv7ToxU60, 12:40 to 16:00 and 35:50 to 38:30).
