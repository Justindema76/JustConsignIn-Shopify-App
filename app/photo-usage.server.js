// Counts photo checks, so no store can use up the reading everyone shares.
import db from './db.server.js';

const EVERYONE = '*';

// All stores together. PHOTO_CHECKS_PER_MONTH on the server changes it.
export function everyoneLimit() {
  const set = Number(process.env.PHOTO_CHECKS_PER_MONTH);
  return Number.isInteger(set) && set >= 0 && process.env.PHOTO_CHECKS_PER_MONTH !== '' ? set : 400;
}

export const monthKey = (now = new Date()) => now.toISOString().slice(0, 7);

export async function photoChecksUsed(shop, { client = db, month = monthKey() } = {}) {
  const row = await client.photoUsage.findUnique({ where: { shop_month: { shop, month } } });
  return row?.used || 0;
}

// Adds one only while there's room, in a single step, so two people tapping
// at once can't both take the last one.
export async function takeOne(client, shop, month, limit) {
  await client.photoUsage.createMany({ data: [{ shop, month }], skipDuplicates: true });
  const { count } = await client.photoUsage.updateMany({
    where: { shop, month, used: { lt: limit } },
    data: { used: { increment: 1 } },
  });
  return count === 1;
}

export async function photoCreditsLeft(shop, { client = db } = {}) {
  const row = await client.photoCredit.findUnique({ where: { shop } });
  return row?.left || 0;
}

// Bought checks don't touch the shared limit: the store has paid for them.
async function takeCredit(client, shop) {
  const { count } = await client.photoCredit.updateMany({ where: { shop, left: { gt: 0 } }, data: { left: { decrement: 1 } } });
  if (count !== 1) return null;
  return {
    ok: true,
    async refund() {
      await client.photoCredit.updateMany({ where: { shop }, data: { left: { increment: 1 } } });
    },
  };
}

async function giveBack(client, shop, month) {
  await client.photoUsage.updateMany({ where: { shop, month, used: { gt: 0 } }, data: { used: { decrement: 1 } } });
}

// { ok: true, refund } or { ok: false, reason: 'store' | 'everyone' }.
// A check that failed doesn't cost the store one. The shared count only goes
// back when nothing was read, because a reading costs money either way.
// shared: false for the owner's stores, which neither count toward the shared
// limit nor stop at it.
// The free ones go first, then any the store has bought.
export async function takePhotoCheck(shop, limit, { client = db, month = monthKey(), shared = true } = {}) {
  if (!(await takeOne(client, shop, month, limit))) return (await takeCredit(client, shop)) || { ok: false, reason: 'store' };
  if (shared && !(await takeOne(client, EVERYONE, month, everyoneLimit()))) {
    await giveBack(client, shop, month);
    return (await takeCredit(client, shop)) || { ok: false, reason: 'everyone' };
  }
  return {
    ok: true,
    async refund({ wasRead }) {
      await giveBack(client, shop, month);
      if (shared && !wasRead) await giveBack(client, EVERYONE, month);
    },
  };
}
