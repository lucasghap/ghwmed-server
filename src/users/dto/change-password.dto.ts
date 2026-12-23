import { createZodDto } from 'nestjs-zod'
import { z } from 'nestjs-zod/z'

const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual'),
  newPassword: z.string().min(6, 'A senha deve ter pelo menos 6 caracteres'),
})

class ChangePasswordDto extends createZodDto(changePasswordBodySchema) {}

export { changePasswordBodySchema, ChangePasswordDto }
