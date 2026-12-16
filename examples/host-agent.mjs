// node examples/host-agent.mjs
//
// A sketch of how a host agent might answer a knock. The library hands over
// the strand; everything about whether and how to come back lives here, in the
// host, where the judgment and the context are.
//
// `decide` stands in for whatever your agent does: ask its model, check the
// conversation, look at the hour. Nothing here sends a message to anyone.

import { Strands } from '../src/index.mjs';

const strands = new Strands({ path: './example-host-strands.jsonl' });

// For the demo, tie something that is already due.
strands.tie('ask how the interview went', { kind: 'follow-up', due: new Date(Date.now() - 60_000) });
strands.tie('return to the joke about the umbrella', { kind: 'want', due: new Date(Date.now() - 60_000) });

async function decide(knock) {
  // A real host would weigh the moment here. Is the conversation already on
  // this? Has it resolved on its own? Is now a kind hour? Does the agent still
  // want to say something, and what, given everything true right now?
  if (knock.kind === 'want') return { action: 'later', inMs: 2 * 3600e3, why: 'the mood is busy; a joke lands better this evening' };
  return { action: 'come-back', why: 'the moment is right to ask' };
}

const stop = strands.whenDue(async (knock) => {
  console.log(`knock: (${knock.kind}) ${knock.text}  [late by ${Math.round(knock.lateByMs / 1000)}s]`);
  const choice = await decide(knock);

  if (choice.action === 'come-back') {
    // Here the host would compose fresh words from current context and use its
    // own channel. This example only prints.
    console.log(`  host chooses to come back: ${choice.why}`);
    knock.settle('came back to it');
  } else if (choice.action === 'later') {
    console.log(`  host chooses later: ${choice.why}`);
    knock.snooze(choice.inMs, choice.why);
  } else {
    console.log('  host lets it go');
    knock.settle('no longer alive; released');
  }
}, { intervalMs: 0 });

// whenDue runs one check straight away; give it a moment, then stop.
setTimeout(() => {
  stop();
  console.log('\nstill open:', strands.list().map((s) => s.text));
}, 100);
