# Living Strands

**Prospective memory for AI agents.** Keep a promise, a worry, a want or a follow-up across sessions and process restarts.

Node.js 20+ · Zero runtime dependencies · Local storage · [MIT](LICENSE)

[Try the demo](#try-the-demo) · [Install](#install) · [API](#using-it) · [CLI](#the-cli) · [A want in the journal](docs/a-want-in-the-journal.md)

> “My audition is on Friday.”

Your agent wants to ask how it went. On Friday the audition moves to Monday. Before the agent gets a chance to ask on Monday, the next message arrives.

> “I got the part!”

By now, “How did the audition go?” would be a terrible question.

Living Strands keeps the intention across restarts. When it comes due, the library hands it back to the host application. We call that a **knock**. The host can consider the latest conversation, ask a question, wait, or close the loop. The library itself never reads a conversation or sends a message.

## Try the demo

With Node.js 20 or newer, [download and unzip the source](https://github.com/AninaLam/living-strands/archive/refs/heads/master.zip) or clone the repository. From its root, run either version of the same four days.

```sh
npm run demo
npm run demo -- --answered
```

| Day | What the demo checks |
| --- | --- |
| Thursday | Save the plan to ask about the audition. |
| Friday | Move it to Monday. The original follow-up stays silent. |
| Monday | Surface the intention once. In the second run, the host already knows the outcome and skips the question. |
| Tuesday | Restart again. The settled intention stays closed. |

Each day runs in a **fresh Node process**. A simulated clock advances the story. The [demo](examples/continuity.mjs) uses a temporary journal and removes it afterwards. It needs no package installation, API key, model or network connection.

## Install

To use Living Strands in your own project, install directly from GitHub with npm.

```sh
npm install https://github.com/AninaLam/living-strands/archive/refs/heads/master.tar.gz
npm exec --offline -- knot --help
```

This downloads the current GitHub branch. For a reproducible installation, replace `refs/heads/master` in the URL with a full commit SHA. You can also copy the entire `src/` directory and import from `./src/index.mjs`.

### Your first follow-up

Save this as `follow-up.mjs` in the project where you installed the package and run `node follow-up.mjs`. The example sets a due time just in the past so you can see the result immediately.

```js
import { Strands } from 'living-strands';

const strands = new Strands({ path: './audition.jsonl' });
strands.tie('ask how the audition went', { due: new Date(Date.now() - 1000) });

const stop = strands.whenDue(knock => {
  console.log('Due:', knock.text);
  // In a real app, the host checks the latest context before deciding.
  knock.settle('They already shared the news.');
}, { immediate: false, intervalMs: 0 });

await strands.check();
stop();
console.log('Still open:', strands.list().length); // 0
```

## Why prospective memory?

Remembering that someone mentioned an audition is recall. Remembering to ask about it after the audition is prospective memory. For a conversational system, the intention has to survive a context reset, a process restart and sometimes a change of plans.

Living Strands grew out of a long-running relational AI system at Relational AI Lab. A promise and a wish to return to a good joke can share a journal while calling for very different responses. [A want in the journal](docs/a-want-in-the-journal.md) tells the story behind that design.

- **An intention stays open until the host settles it with a reason.** A knock alone leaves it open. Snoozing gives it another chance to surface.
- **The host decides what to say in the moment.** The library rejects prewritten message fields such as `message` and `draft`.
- **The host chooses what to remember.** The library supports time-based checks. An intention without a due time stays on the list for the host to revisit.

## Using it

### Tie a strand

```js
import { Strands } from 'living-strands';

const strands = new Strands({ path: './strands.jsonl' }); // default path: ./strands.jsonl or $STRANDS_FILE

// The clock is read from the start of the line, before the first " - " (or an em dash).
strands.tie('tomorrow at 18:00 - ask how the interview went');

// A kind prefix sets the kind: promise, worry, want, follow-up (the default).
strands.tie('promise: friday evening - send the recipe I said I would find');

// Or pass things explicitly. An explicit `due` always wins over the text.
strands.tie('ask whether the seedlings came up', { kind: 'follow-up', due: new Date('2030-05-04T09:00') });

// No clock at all: the strand is held until you settle it. It never comes due.
strands.tie('return to the joke about the umbrella', { kind: 'want' });

// "within N days" gives a soft window: due halfway through, with a horizon at N days.
strands.tie('within 4 days - check in about the move');

// Anything you want to find again at knock time can ride along as context.
strands.tie('in 2h - ask how the call went', { context: { conversationId: 'c-42' } });
```

Time phrases understood in the head of the line: `2030-05-04`, `2030-05-04 09:30`, `tomorrow`, `tonight`, `at 15:00`, `monday evening`, `friday at 10:00`, `in 2h`, `in 30 minutes`, `in 3 days`, `in a week`, `may 20`, `within 3 days`, with `morning`, `afternoon`, `evening` and `night` as soft clocks. Only the head is read, so a weekday mentioned later in the sentence never moves the due time. Times are local unless you pass an ISO time with an offset.

An open strand with the same kind and normalised text absorbs a duplicate (`absorbed: true`). The key ignores context and explicit due time. Use separate journals for different people. To change the time, use `snooze` or `supersede`.

### Read

```js
strands.list();                       // open strands, soonest first
strands.list({ status: 'all' });      // including settled ones
strands.list({ kind: 'worry' });
strands.due();                        // open strands whose time has come and which have not knocked yet
strands.get(id);
strands.verify();                     // { ok, events, problems } for the journal's checksums
```

### Settle, snooze, supersede

Choose one action for an open strand. Pass its ID or a unique prefix.

```js
strands.settle(idOrPrefix, 'asked; it went well');           // a reason is required
strands.snooze(idOrPrefix, 3 * 3600e3, 'not a good moment'); // or a Date, or "2030-05-04 09:00"
strands.supersede(idOrPrefix, 'saturday at 11:00 - ask about the concert (moved)');
```

### The knock

```js
const stop = strands.whenDue(async (knock) => {
  knock.kind;        // 'promise' | 'worry' | 'want' | 'follow-up'
  knock.text;        // the line you tied
  knock.context;     // whatever you attached
  knock.tiedAt;      // when it was tied
  knock.dueAt;
  knock.lateByMs;    // how long past due (useful after downtime)
  knock.pastHorizon; // true if a "within N days" window has passed

  // Your agent decides. For example:
  //   knock.settle('came back to it');
  //   knock.snooze(2 * 3600e3, 'later feels better');
  //   or do nothing: it stays open and will not knock again until snoozed.
}, { intervalMs: 60_000, onError: (err, knock) => console.error(err) });

// Call stop() when your host shuts down.
```

By default `whenDue` checks immediately and then once a minute while the host is running. The timer lets Node exit when idle. Use `unref: false` for a standalone watcher. For manual checks, register a callback with `{ immediate: false, intervalMs: 0 }` and call `await strands.check()`.

The callback must finish successfully before the library records a knock. A failed callback can run again if the strand is still due. Make external actions safe to retry. An earlier settlement or snooze persists even if a later step throws.

See [the example host](examples/host-agent.mjs) for a sketch of a host deciding between "now", "later" and "let it go".

### The journal

The journal stores text and context in **plain text**, including settled entries. Keep it outside public folders and source control. The checksums help detect damaged records. They do not encrypt the file.

Everything lives in one append-only file, one JSON line per event (`tied`, `knocked`, `snoozed`, `settled`). Each line is an envelope with a SHA-256 checksum of the event inside it:

```json
{"journalVersion":1,"checksum":"9f2c...","event":{"v":1,"ev":"settled","id":"s-...","ts":"...","reason":"asked; it went well"}}
```

Lines are never rewritten, and every append is fsynced. The current state is folded from the top of the file each time it is read. If any line is damaged (a bad checksum, a torn write, plain JSON without an envelope), reads fail loudly with a `JournalIntegrityError` rather than quietly returning fewer open strands. `verify()` and `knot --verify` tell you which line.

The journal assumes one writer at a time. If several processes will write to the same file, put a lock around it in your host.

## The CLI

After a local installation, run `npm exec --offline -- knot --list`. In a source checkout, use `node bin/knot.mjs --list`. The examples below use the executable on your PATH. Replace `ID` with an ID from the list.

```sh
knot "tomorrow at 18:00 - ask how the interview went"
knot "worry: within 3 days - she was worried about the exam"
knot --kind want "return to the joke about the umbrella"
knot --when "2030-05-04 09:00" "ask whether the seedlings came up"
knot --dry "friday evening - ask about the concert"      # shows what would be tied, writes nothing
knot --list            # open strands
knot --list --all      # including settled
knot --due
knot --done ID --reason "asked, it went well"
knot --snooze ID --when "2030-05-05 09:00"
knot --supersede ID "the new line"
knot --verify
```

Add `--file path` to choose the journal and `--json` for machine-readable output. `--when` is strict: a value it cannot read is refused and nothing is written.

## Boundaries

- **It does not send anything.** No network calls, no messaging, no notifications. A test checks that the source imports no network or process modules. Coming back to someone is the host's act, made with the host's judgment.
- **It does not watch anyone.** No location, no sensors, no reading of conversations. It only knows what the agent chose to tie.
- **It does not schedule messages to a person.** A due strand is a prompt to the agent, not a message queued for delivery. Whether anything reaches a person, and in what words, is decided at knock time by the host.
- **It does not decide what matters.** It does not mine conversations for things to follow up on. Tying a strand is a choice the agent makes.
- **It does not optimise for engagement.** There is no notion of message counts, streaks or re-engagement. A strand that has resolved on its own should simply be settled.

If you build on this, please keep those boundaries in the host too. The point of a knock is that someone thoughtful answers it.

## Tests and contributions

Run `npm test` from the repository root. The tests cover timing, persistence, changes of plan, retry behaviour, damaged journals and the command-line interface. The [continuity tests](test/continuity.test.mjs) run both versions of the demo across real process boundaries.

To [report a bug](https://github.com/AninaLam/living-strands/issues), include your Node version, time zone, a fictional example, what you expected and what happened. Please keep real journals and conversations private. For a code change, add a test that reproduces the behaviour.

## Licence

MIT. Copyright (c) 2026 Anina D. Lampret / Relational AI Lab. See [LICENSE](LICENSE).
