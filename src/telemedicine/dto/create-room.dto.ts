import { z } from 'zod';

export const createRoomSchema = z.object({
  patient_id: z.string().trim().min(1).max(128),
});

export class CreateRoomDto {
  patient_id: string;
}
