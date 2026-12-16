// Isolated operator CLI; never expose or accept this operation over HTTP.
import { realpathSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openStore } from '../src/server/db.ts';
import { artMotifs, type ArtMotif } from '../src/server/quest-art/venice.ts';

const [verb,filename,key,arg,confirm,...rest]=process.argv.slice(2);
if (!['extract','approve'].includes(verb) || !filename || !arg || rest.length ||
    !(artMotifs as readonly string[]).includes(key) ||
    (verb==='approve'?confirm!=='--seen'||!/^[a-f0-9]{64}$/u.test(arg):confirm!==undefined))
  throw Error('node scripts/ai-world-background-review.ts extract <existing-test.sqlite> <motif> <new.webp> | approve <existing-test.sqlite> <motif> <digest> --seen');
const db=realpathSync(filename);
if (db!==resolve(filename)||!statSync(db).isFile())throw Error('Use an existing SQLite file, not a link.');
const store=openStore(db);
try {
  const a=store.aiWorldBackground.pendingReview(key as ArtMotif);
  if(!a)throw Error('No pending background to review.');
  if(verb==='extract') {
    writeFileSync(arg,a.bytes,{flag:'wx'});
    console.log('Pending background digest:',a.digest);
  } else {
    if(!store.aiWorldBackground.approve(key as ArtMotif,arg))throw Error('Reviewed content does not match pending background.');
    console.log('Approved exact reviewed background.');
  }
} finally { store.close(); }

