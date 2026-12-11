import { createZodDto } from 'nestjs-zod'
import { z } from 'nestjs-zod/z'

const createUserBodySchema = z.object({
  name: z.string().min(1, 'Informe o nome'),
  cpf: z
    .string()
    .regex(/^\d{11}$/, 'CPF inválido'),
  email: z.string().email('E-mail inválido'),
  password: z.string().min(1, 'Informe a senha'),
  providerCode: z
    .string()
    .regex(/^\d+$/, 'Código de prestador deve conter apenas números'),
})

class CreateUserDto extends createZodDto(createUserBodySchema) {}

export { createUserBodySchema, CreateUserDto }
