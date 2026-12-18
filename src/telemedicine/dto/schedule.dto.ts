import { z } from 'zod';

export const lookupSchedulesSchema = z.object({
  schedule_ids: z.array(z.string().trim().min(1).max(32)).min(1).max(100),
});

export class LookupSchedulesDto {
  schedule_ids: string[];
}
