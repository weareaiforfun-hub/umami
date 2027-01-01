import { DATA_TYPE } from '@/lib/constants';
import prisma from '@/lib/prisma';

export interface EventTextChange {
  from: string;
  to: string;
}

export interface EventTextOptions {
  eventNames: string[];
  propertyName: string;
  texts: EventTextChange[];
  /** How many lines should change in all. Anything else changes nothing. */
  expected?: number;
  dryRun: boolean;
}

/**
 * Rewrites texts that a site should not have sent, such as "Add <title> to plan" to "Add … to plan". Only the text of a
 * property changes: events, visits, sessions, dates and every other property stay, so all counts stay the same.
 * All or nothing: in one transaction, and only when the number of lines is the expected one.
 */
export async function replaceEventTexts(
  websiteId: string,
  { eventNames, propertyName, texts, expected, dryRun }: EventTextOptions,
) {
  const where = (from: string) => ({
    websiteId,
    dataKey: propertyName,
    dataType: DATA_TYPE.string,
    stringValue: from,
    websiteEvent: { websiteId, eventName: { in: eventNames } },
  });

  return prisma.transaction(
    async (tx: any) => {
      const counts: number[] = [];

      for (const { from } of texts) {
        counts.push(await tx.eventData.count({ where: where(from) }));
      }

      const total = counts.reduce((sum, n) => sum + n, 0);

      if (dryRun || total !== expected) {
        return { changed: 0, total, counts };
      }

      let changed = 0;

      for (const { from, to } of texts) {
        const result = await tx.eventData.updateMany({
          where: where(from),
          data: { stringValue: to },
        });

        changed += result.count;
      }

      if (changed !== expected) {
        throw new Error(
          `Expected to change ${expected} texts, not ${changed}. Nothing was changed.`,
        );
      }

      return { changed, total, counts };
    },
    { timeout: 30000 },
  );
}
