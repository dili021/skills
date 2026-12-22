# Skill mechanics

The skill-specific branch of [`writing-for-agents`](SKILL.md): what changes when the document is a skill (frontmatter, the invocation choice, and router skills). Everything else about writing it is the universal reference in `SKILL.md`.

## Invocation

Three choices, trading the two loads:

- A **model-invoked** skill keeps a model-facing `description` with its trigger branches, so the agent fires it on its own when a branch matches, and other skills can reach it. The description is the skill's top-level context pointer, loaded at all times: permanent context load in exchange for discoverability. A model-invoked skill whose content is all reference is also one home for shared reference: another skill can invoke it, so reference needed by several skills lives in one place. Mechanics: omit `disable-model-invocation`, and write the description with the pointer-writing rules in `SKILL.md`.
- A **phrase-triggered** skill is a flow the human starts. Its description is a one-line summary followed by `Trigger only when the user says "<phrase>".`, with the skill's name as the phrase and at most one more the human actually types. The human starts it in plain words, anywhere in a message, next to other phrase-triggered skills, and other skills can still reach it. The context load is one short line. Mechanics: omit `disable-model-invocation`; in `agents/openai.yaml` leave out the `policy` block.
- A **user-invoked** skill (`disable-model-invocation: true`, plus `policy.allow_implicit_invocation: false` in `agents/openai.yaml`) is reachable only by typing `/name`. Avoid it: the harness then treats the rest of the message as the skill's argument, a second skill cannot load in the same message, no other skill can fire it, and an agent reading the injected skill list reports it as missing.

Pick model-invocation when the agent must reach the skill on its own. Everything the human starts by hand is phrase-triggered.

## Splitting by invocation

The invocation cut of splitting (the sequence cut lives in `SKILL.md`): split off a model-invoked skill when you have a distinct leading word that should trigger it on its own (a trigger word you actually use in your prompts), or another skill must reach it. You pay context load for the new always-loaded description, so that independent reach has to be worth it.

## Router skills

When user-invoked skills multiply past what you can remember, that piled-up cognitive load is cured by a **router skill**: one user-invoked skill that names the others and when to reach for each, so the human has one skill to remember instead of many. It can only hint, never fire them: user-invoked skills have no description, so nothing but the human can reach them.
