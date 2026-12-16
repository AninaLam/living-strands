// node examples/basic.mjs
// Ties a few strands into ./example-strands.jsonl, lists them, settles one.

import { Strands } from '../src/index.mjs';

const strands = new Strands({ path: './example-strands.jsonl' });

strands.tie('tomorrow at 18:00 — ask how the interview went');
strands.tie('worry: within 3 days — she was worried about the exam');
strands.tie('return to the joke about the umbrella', { kind: 'want' });
const promise = strands.tie('friday evening — send the recipe I said I would find', { kind: 'promise' });

console.log('open strands:');
for (const s of strands.list()) console.log(`  (${s.kind}) ${s.text}  due: ${s.dueAt ?? 'when it feels right'}`);

strands.settle(promise.id, 'found it and shared it in the moment');
console.log(`\nsettled: ${strands.get(promise.id).text}`);
console.log(`journal check: ${JSON.stringify(strands.verify())}`);
