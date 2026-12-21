import {
  Body,
  Controller,
  Header,
  HttpCode,
  Ip,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Matches } from 'class-validator';
import { Role } from '@prisma/client';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { StaffOtpVerifyDto } from './dto/staff-email-otp.dto';
import { MobileSessionService } from './mobile-session.service';
import { StaffEmailOtpService } from './staff-email-otp.service';

class MobileRefreshDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  refresh_token!: string;
}

@Controller('auth/mobile')
export class MobileSessionController {
  constructor(
    private readonly auth: AuthService,
    private readonly staff: StaffEmailOtpService,
    private readonly sessions: MobileSessionService,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(@Body() dto: LoginDto) {
    const user = await this.auth.validatePassword(dto);
    if (user.role !== Role.STUDENT && user.role !== Role.PARENT) {
      throw new UnauthorizedException('กรุณาเข้าสู่ระบบด้วยการยืนยันอีเมล');
    }
    return this.sessions.start(user, false);
  }

  @Post('staff/verify')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async verify(@Body() dto: StaffOtpVerifyDto, @Ip() ip: string) {
    return this.sessions.start(await this.staff.verifyAccount(dto, ip), true);
  }

  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  refresh(@Body() dto: MobileRefreshDto) {
    return this.sessions.rotate(dto.refresh_token);
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async logout(@Body() dto: MobileRefreshDto) {
    await this.sessions.revoke(dto.refresh_token);
  }
}
