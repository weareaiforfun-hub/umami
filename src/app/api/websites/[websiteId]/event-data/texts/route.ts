import { z } from 'zod';
import clickhouse from '@/lib/clickhouse';
import { parseRequest } from '@/lib/request';
import { badRequest, json, serverError, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';
import { replaceEventTexts } from '@/queries/prisma/eventTexts';

// Rewrites texts in event properties that a site should not have sent (a search, a name on a button). The texts are in the
// request, never in this public code. Without `dryRun: false` and the exact number of lines it only counts. A rewritten
// text is gone for good. PostgreSQL only, like the Engagement page.
const schema = z.object({
  eventNames: z.array(z.string().min(1).max(50)).min(1).max(20),
  propertyName: z.string().min(1).max(500),
  texts: z
    .array(z.object({ from: z.string().min(1).max(500), to: z.string().max(500) }))
    .min(1)
    .max(500)
    // A text that is changed twice would be counted once and changed twice.
    .refine(list => {
      const from = new Set(list.map(text => text.from));
      return from.size === list.length && list.every(text => !from.has(text.to));
    }, 'Every "from" must be unique, and no "to" may also be a "from".'),
  expected: z.number().int().min(1).optional(),
  dryRun: z.boolean().default(true),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { auth, body, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canUpdateWebsite(auth, websiteId))) {
    return unauthorized();
  }

  if (clickhouse.enabled) {
    return badRequest({ message: 'Only available with PostgreSQL.' });
  }

  if (!body.dryRun && body.expected === undefined) {
    return badRequest({ message: 'Give the expected number of lines.' });
  }

  try {
    return json({ dryRun: body.dryRun, ...(await replaceEventTexts(websiteId, body)) });
  } catch (e) {
    return serverError(e);
  }
}
