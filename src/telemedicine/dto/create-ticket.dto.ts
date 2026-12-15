import { z } from 'zod';

export const createTicketSchema = z.object({
  return_url: z.string().trim().url().max(2048).optional(),
});

export class CreateTicketDto {
  return_url?: string;
}
