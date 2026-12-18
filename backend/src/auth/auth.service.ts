import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: dto.identifier.trim(), mode: 'insensitive' } },
          { email: { equals: dto.identifier.trim(), mode: 'insensitive' } },
        ],
      },
      include: {
        companies: {
          include: {
            company: {
              select: { id: true, name: true, isActive: true },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials or inactive user');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (dto.loginType === 'ADMIN' && user.role !== 'ADMIN') {
      throw new ForbiddenException('Admin access is required for Admin login');
    }

    const companies = user.companies
      .map((uc) => uc.company)
      .filter((c) => c.isActive);

    const payload = {
      sub: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    };

    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        companies,
      },
    };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        companies: {
          include: {
            company: {
              select: { id: true, name: true, isActive: true },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      companies: user.companies
        .map((uc) => uc.company)
        .filter((c) => c.isActive),
    };
  }
}
