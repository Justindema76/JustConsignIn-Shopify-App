// Counts photo credits, so no store can use up the reading everyone shares.
import db from './db.server.js';

// A store's free and bought credits are saved as halves, because just writing a
// listing takes half a credit. The shared count is one for each photo read.
export const HALVES = 2;

const EVERYONE = '*';

// All stores together. PHOTO_CHECKS_PER_MONTH on the server changes it.
export function everyoneLimit() {
  const set = Number(process.env.PHOTO_CHECKS_PER_MONTH);
  return Number.isInteger(set) && set >= 0 && process.env.PHOTO_CHECKS_PER_MONTH !== '' ? set : 400;
}

export const monthKey = (now = new Date()) => now.toISOString().slice(0, 7);

// The number saved for a store, or for a shared count, this month.
export async function countUsed(shop, { client = db, month = monthKey() } = {}) {
  const row = await client.photoUsage.findUnique({ where: { shop_month: { shop, month } } });
  return row?.used || 0;
}

// Free credits a store has used this month.
export const photoFreeUsed = async (shop, options) => await countUsed(shop, options) / HALVES;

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

// Credits the store has bought and not used yet.
export async function photoCreditsLeft(shop, { client = db } = {}) {
  const row = await client.photoCredit.findUnique({ where: { shop } });
  return (row?.left || 0) / HALVES;
}

const addBought = (client, shop, halves) => client.photoCredit.updateMany({ where: { shop }, data: { left: { increment: halves } } });

async function takeBought(client, shop, halves) {
  const { count } = await client.photoCredit.updateMany({ where: { shop, left: { gt: halves - 1 } }, data: { left: { decrement: halves } } });
  return count === 1;
}

async function giveBack(client, shop, month) {
  await client.photoUsage.updateMany({ where: { shop, month, used: { gt: 0 } }, data: { used: { decrement: 1 } } });
}

async function giveBackFree(client, shop, month, halves) {
  for (let n = 0; n < halves; n += 1) await giveBack(client, shop, month);
}

// limit and cost are in credits.
// { ok: true, refund } or { ok: false, reason: 'store' | 'everyone' }.
// Free credits go first, then any the store has bought; one photo can use some
// of each. Bought ones don't touch the shared limit: the store has paid.
// shared: false for the owner's stores, which neither count toward the shared
// limit nor stop at it.
export async function takePhotoCheck(shop, limit, { client = db, month = monthKey(), shared = true, cost = 1 } = {}) {
  const halves = cost * HALVES;
  let free = 0;
  while (free < halves && await takeOne(client, shop, month, limit * HALVES)) free += 1;
  let full = false;
  if (free && shared && !(await takeOne(client, EVERYONE, month, everyoneLimit()))) {
    await giveBackFree(client, shop, month, free);
    free = 0;
    full = true;
  }
  let bought = halves - free;
  if (bought && !(await takeBought(client, shop, bought))) {
    await giveBackFree(client, shop, month, free);
    if (free && shared) await giveBack(client, EVERYONE, month);
    return { ok: false, reason: full ? 'everyone' : 'store' };
  }
  const counted = free > 0 && shared;
  return {
    ok: true,
    // Gives back some or all of it, bought credits first. The shared count only
    // goes back when nothing was read, because a reading costs money either way.
    async refund({ wasRead, amount = cost }) {
      const back = amount * HALVES;
      const fromBought = Math.min(bought, back);
      const fromFree = Math.min(free, back - fromBought);
      bought -= fromBought;
      free -= fromFree;
      if (fromBought) await addBought(client, shop, fromBought);
      await giveBackFree(client, shop, month, fromFree);
      if (counted && !wasRead) await giveBack(client, EVERYONE, month);
    },
  };
}
