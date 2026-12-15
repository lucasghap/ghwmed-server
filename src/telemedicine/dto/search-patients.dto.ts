import { z } from 'zod';

export const searchPatientsSchema = z.object({
  search: z.string().trim().min(3, 'Informe ao menos 3 caracteres').max(100),
});

export class SearchPatientsDto {
  search: string;
}
