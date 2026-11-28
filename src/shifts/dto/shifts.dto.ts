import { createZodDto } from 'nestjs-zod'
import { z } from 'nestjs-zod/z'

/**
 * O CPF do médico nunca vem do cliente: é resolvido no servidor a partir do
 * usuário autenticado. Por isso nenhum DTO aqui tem campo de CPF.
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD)')

const findMyShiftsQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
})

const readQrBodySchema = z.object({
  token: z
    .string({ required_error: 'Informe o código do totem' })
    .trim()
    .min(1, 'Informe o código do totem')
    .max(200, 'Código do totem inválido'),
})

const confirmCheckinBodySchema = z.object({
  readId: z
    .string({ required_error: 'Leitura inválida' })
    .uuid('Leitura inválida'),
  occurrenceKey: z
    .string({ required_error: 'Escolha o plantão' })
    .trim()
    .min(1, 'Escolha o plantão')
    .max(120, 'Plantão inválido'),
})

class FindMyShiftsDto extends createZodDto(findMyShiftsQuerySchema) {}
class ReadQrDto extends createZodDto(readQrBodySchema) {}
class ConfirmCheckinDto extends createZodDto(confirmCheckinBodySchema) {}

export {
  ConfirmCheckinDto,
  confirmCheckinBodySchema,
  FindMyShiftsDto,
  findMyShiftsQuerySchema,
  ReadQrDto,
  readQrBodySchema,
}
