// Create the first (owner) account, or reset any account's password:  docker exec -it labpane labpane-passwd
// A reset signs that account out of every browser.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { setPassword, listUsers, findUser, createUser } from './auth.js';

let muted = false;
const out = new Writable({
  write(chunk, _enc, cb) {
    if (!muted) process.stdout.write(chunk);
    cb();
  },
});
const rl = createInterface({ input: process.stdin, output: out, terminal: !!process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q: string, secret = true) => {
  process.stdout.write(q);
  muted = secret; // typed passwords are not echoed
  const r = await lines.next();
  muted = false;
  process.stdout.write('\n');
  return r.done ? '' : r.value;
};

const users = listUsers();
let name: string;
if (!users.length) {
  console.log('No accounts yet. Creating the owner account (an admin; the AI tutor runs on this account).');
  name = (await ask('Username [admin]: ', false)).trim() || 'admin';
} else {
  console.log(`Accounts: ${users.map((u) => `${u.username}${u.role === 'admin' ? ' (admin)' : ''}`).join(', ')}`);
  name = (await ask('Set a new password for which username? ', false)).trim();
  if (!findUser(name)) {
    console.error(`No account "${name}". Create accounts in the app (Accounts, as an admin).`);
    process.exit(1);
  }
}
const a = await ask('New password (10+ characters): ');
const b = await ask('Repeat it: ');
rl.close();
if (a !== b) {
  console.error('The two entries differ. Nothing changed.');
  process.exit(1);
}
try {
  if (!users.length) createUser(name, a, 'admin');
  else setPassword(findUser(name)!.id, a);
  console.log(`Password saved for ${name}. Open Labpane and sign in.`);
} catch (e: any) {
  console.error(e.message);
  process.exit(1);
}
