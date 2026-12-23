import { Body, Controller, Get, Patch, Post, Put, UseGuards, UsePipes } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuthUser, CurrentUser } from 'src/auth/jwt/current-user';
import { JwtGuard } from 'src/auth/jwt/jwt-guard';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @UsePipes(ZodValidationPipe)
  create(@Body() { name, cpf, email, password, providerCode }: CreateUserDto) {
    return this.usersService.create({
      name,
      cpf,
      email,
      password,
      providerCode
    });
  }

  @Get('/me')
  @UseGuards(JwtGuard)
  findMe(@CurrentUser() user: AuthUser) {
    return this.usersService.findById(user.id)
  }

  @Patch('/me/password')
  @UseGuards(JwtGuard)
  @UsePipes(ZodValidationPipe)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() { currentPassword, newPassword }: ChangePasswordDto,
  ) {
    return this.usersService.changePassword(user.id, currentPassword, newPassword)
  }

  @Put()
  @UseGuards(JwtGuard)
  update(@CurrentUser() user: AuthUser, { name, cpf, email }: UpdateUserDto) {
    return this.usersService.update(user.id, {
      name,
      cpf,
      email
    })
  }
}
