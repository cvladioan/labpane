// Set or change the Labpane password:  docker exec -it labpane labpane-passwd
// Signs out every open browser.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { setPassword, hasPassword } from './auth.js';

let muted = false;
const out = new Writable({
  write(chunk, _enc, cb) {
    if (!muted) process.stdout.write(chunk);
    cb();
  },
});
const rl = createInterface({ input: process.stdin, output: out, terminal: !!process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q: string) => {
  process.stdout.write(q);
  muted = true; // typed characters are not echoed
  const r = await lines.next();
  muted = false;
  process.stdout.write('\n');
  return r.done ? '' : r.value;
};

console.log(hasPassword() ? 'Changing the Labpane password (all browsers will be signed out).' : 'Setting the Labpane password.');
const a = await ask('New password (10+ characters): ');
const b = await ask('Repeat it: ');
rl.close();
if (a !== b) {
  console.error('The two entries differ. Nothing changed.');
  process.exit(1);
}
try {
  setPassword(a);
  console.log('Password saved. Open Labpane and sign in.');
} catch (e: any) {
  console.error(e.message);
  process.exit(1);
}
