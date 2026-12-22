import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(search?: string) {
    const trimmed = search?.trim();
    const users = await this.prisma.user.findMany({
      where: trimmed
        ? {
            OR: [
              { username: { contains: trimmed, mode: 'insensitive' } },
              { email: { contains: trimmed, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        companies: {
          include: {
            company: { select: { id: true, name: true } },
          },
        },
      },
    });

    return users.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      role: u.role,
      isActive: u.isActive,
      companies: u.companies.map((uc) => uc.company),
      createdAt: u.createdAt,
    }));
  }

  async create(dto: CreateUserDto) {
    const username = dto.username.trim();
    const email = dto.email.trim().toLowerCase();

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { email: { equals: email, mode: 'insensitive' } },
        ],
      },
    });
    if (existing) {
      throw new ConflictException('Username or email already exists');
    }

    const [passwordHash, transactionPasswordHash] = await Promise.all([
      bcrypt.hash(dto.password, 10),
      bcrypt.hash(dto.transactionPassword, 10),
    ]);

    const user = await this.prisma.user.create({
      data: {
        username,
        email,
        passwordHash,
        transactionPasswordHash,
        role: dto.role as UserRole,
        isActive: dto.isActive ?? true,
        companies: {
          create: dto.companyIds.map((companyId) => ({ companyId })),
        },
      },
      include: {
        companies: {
          include: {
            company: { select: { id: true, name: true } },
          },
        },
      },
    });

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      companies: user.companies.map((uc) => uc.company),
    };
  }

  async update(id: string, dto: UpdateUserDto) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    const nextUsername = dto.username?.trim();
    const nextEmail = dto.email?.trim().toLowerCase();
    if (nextUsername || nextEmail) {
      const conflict = await this.prisma.user.findFirst({
        where: {
          id: { not: id },
          OR: [
            ...(nextUsername
              ? [{ username: { equals: nextUsername, mode: 'insensitive' as const } }]
              : []),
            ...(nextEmail
              ? [{ email: { equals: nextEmail, mode: 'insensitive' as const } }]
              : []),
          ],
        },
      });
      if (conflict) {
        throw new ConflictException('Username or email already exists');
      }
    }

    const passwordHash = dto.password
      ? await bcrypt.hash(dto.password, 10)
      : undefined;
    const transactionPasswordHash = dto.transactionPassword
      ? await bcrypt.hash(dto.transactionPassword, 10)
      : undefined;

    const user = await this.prisma.$transaction(async (tx) => {
      if (dto.companyIds) {
        await tx.userCompany.deleteMany({ where: { userId: id } });
        await tx.userCompany.createMany({
          data: dto.companyIds.map((companyId) => ({ userId: id, companyId })),
        });
      }

      return tx.user.update({
        where: { id },
        data: {
          ...(dto.username !== undefined
            ? { username: dto.username.trim() }
            : {}),
          ...(dto.email !== undefined
            ? { email: dto.email.trim().toLowerCase() }
            : {}),
          ...(dto.role !== undefined ? { role: dto.role as UserRole } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(passwordHash ? { passwordHash } : {}),
          ...(transactionPasswordHash ? { transactionPasswordHash } : {}),
        },
        include: {
          companies: {
            include: {
              company: { select: { id: true, name: true } },
            },
          },
        },
      });
    });

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      companies: user.companies.map((uc) => uc.company),
    };
  }
}
