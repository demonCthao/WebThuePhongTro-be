import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';

import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { FindAllQuery } from '../common/dto/find-all-query.dto.js';
import { PaginatedResult } from '../common/interfaces/pagination.interface.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { OtpType, SendOtpDto, VerifyOtpDto } from './dto/verify-user.dto.js';
import { RedisService } from './redis.service.js';
import { MailService } from './email.service.js';
import { SmsService } from './sms.service.js';
import { RentalContractPdfService } from './rental-contract-pdf.service.js';

type UsersSafe = Prisma.usersGetPayload<{}>;

export interface FindAllUserQuery extends FindAllQuery {
  name?: string;
  email?: string;
  phone?: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly mailService: MailService,
    private readonly smsService: SmsService,
    private readonly rentalContractPdfService: RentalContractPdfService,
  ) { }

  private otpStorage = new Map<
    string,
    {
      otpHash: string;
      expiresAt: number;
      lastSent: number;
      attempts: number;
    }
  >();
  private readonly OTP_EXPIRES = 300; // 5 phút
  private readonly OTP_COOLDOWN = 60; // 60 giây
  private readonly OTP_MAX_ATTEMPTS = 5;

  private generateOtp() {
    return randomInt(100000, 1000000).toString();
  }

  create(createUserDto: CreateUserDto) {
    return prisma.users.create({
      data: createUserDto as any,
    });
  }

  async findAll({
    name = "",
    email = "",
    phone = "",
    pageIndex = 1,
    pageSize = 10,
  }: FindAllUserQuery = {}): Promise<PaginatedResult<UsersSafe>> {
    const page = Math.max(1, Number(pageIndex) || 1);

    const limit = Math.min(
      100,
      Math.max(1, Number(pageSize) || 10),
    );

    const where = {
      ...(name.trim()
        ? {
          full_name: {
            contains: name.trim(),
          },
        }
        : {}),

      ...(email.trim()
        ? {
          email: {
            contains: email.trim(),
          },
        }
        : {}),

      ...(phone.trim()
        ? {
          phone: {
            contains: phone.trim(),
          },
        }
        : {}),
    };

    const [list, total] = await prisma.$transaction([
      prisma.users.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: {
          id: "desc",
        },
      }),

      prisma.users.count({
        where,
      }),
    ]);

    return {
      list,
      total,
      pageIndex: page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: bigint) {
    const result = await prisma.users.findUnique({
      where: {
        id: id,
      },
    });

    if (!result) {
      throw new NotFoundException('User not found');
    }

    return result;
  }

  async update(
    id: bigint,
    updateUserDto: UpdateUserDto,
  ) {
    await this.findOne(id);

    return prisma.users.update({
      where: {
        id: id,
      },
      data: updateUserDto as any,
    });
  }

  async remove(id: bigint) {
    await this.findOne(id);

    return prisma.users.delete({
      where: {
        id: id,
      },
    });
  }

  async login(loginDto: LoginDto) {
    try {
      console.log('[LOGIN] STEP 1: Start');

      const { username, password } = loginDto;
      const identifier = username.trim();

      const user = await prisma.users.findFirst({
        where: {
          OR: [
            { email: identifier },
            { phone: identifier },
          ],
        },
      });

      console.log('[LOGIN] STEP 2: User:', !!user);

      if (!user) {
        return {
          status: 401,
          message: 'Tài khoản hoặc mật khẩu không đúng'
        }
      }

      const isPasswordValid = await bcrypt.compare(
        password,
        user.password_hash,
      );

      console.log('[LOGIN] STEP 3: Password:', isPasswordValid);

      if (!isPasswordValid) {
        return {
          status: 401,
          message: 'Tài khoản hoặc mật khẩu không đúng'
        }
      }

      const role = await prisma.user_roles.findFirst({
        where: {
          user_id: user.id,
        },
        include: {
          roles: true,
        },
      });

      console.log('[LOGIN] STEP 4: Role:', role);

      const payload = {
        sub: user.id.toString(),
        email: user.email,
        full_name: user.full_name,
        role: role?.roles?.code ?? null,
      };

      const accessToken = await this.jwtService.signAsync(payload);

      console.log('[LOGIN] STEP 5: JWT generated');

      const { password_hash, ...userInfo } = user;

      return {
        success: true,
        message: 'Login successful',
        access_token: accessToken,
        token_type: 'Bearer' as const,
        expires_in: 3600,
        user: {
          ...userInfo,
          id: userInfo.id.toString(),
        },
        status: 200
      };
    } catch (error) {
      console.error('[LOGIN ERROR]', error);
      throw error;
    }
  }

  async register(registerDto: RegisterDto) {
    try {
      console.log('[REGISTER] STEP 1: Start');

      const { full_name, phone, email, password } = registerDto;

      const normalizedEmail = email.trim().toLowerCase();
      const normalizedPhone = phone.trim();

      // STEP 2: Check existing user
      const existingUser = await prisma.users.findFirst({
        where: {
          OR: [
            { email: normalizedEmail },
            { phone: normalizedPhone },
          ],
        },
        select: {
          email: true,
          phone: true,
        },
      });

      console.log('[REGISTER] STEP 2: Existing user:', !!existingUser);

      if (existingUser) {
        if (existingUser.email === normalizedEmail) {
          return {
            success: false,
            message: 'Email đã được sử dụng',
            status: 409,
          };
        }

        if (existingUser.phone === normalizedPhone) {
          return {
            success: false,
            message: 'Số điện thoại đã được sử dụng',
            status: 409,
          };
        }
      }

      // STEP 3: Hash password
      const password_hash = await bcrypt.hash(password, 12);

      console.log('[REGISTER] STEP 3: Password hashed');

      // STEP 4: Create user and assign role
      const user = await prisma.$transaction(async (tx) => {
        // Create user
        const newUser = await tx.users.create({
          data: {
            full_name: full_name.trim(),
            phone: normalizedPhone,
            email: normalizedEmail,
            password_hash,
            status: 'active',
          },
        });

        // Assign role
        await tx.user_roles.create({
          data: {
            user_id: newUser.id,
            role_id: 2,
          },
        });

        // Get user role
        const role = await tx.user_roles.findFirst({
          where: {
            user_id: newUser.id,
          },
          include: {
            roles: {
              select: {
                code: true,
              },
            },
          },
        });

        return {
          ...newUser,
          role: role?.roles?.code ?? null,
        };
      });

      // STEP 5: Generate JWT
      const payload = {
        sub: user.id.toString(),
        email: user.email,
        full_name: user.full_name,
        role: user.role,
      };

      const accessToken = await this.jwtService.signAsync(payload);

      // STEP 6: Remove password_hash
      const {
        password_hash: _passwordHash,
        role: _role,
        ...userInfo
      } = user;

      return {
        success: true,
        message: 'Register successful',
        access_token: accessToken,
        token_type: 'Bearer' as const,
        expires_in: 3600,
        user: {
          ...userInfo,
          id: userInfo.id.toString(),
        },
        status: 200,
      };
    } catch (error) {
      console.error('[REGISTER ERROR]', error);

      // Handle duplicate email or phone
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return {
          success: false,
          message: 'Email hoặc số điện thoại đã được sử dụng',
          status: 409,
        };
      }

      throw error;
    }
  }

  private compareHash(
    inputHash: string,
    storedHash: string,
  ): boolean {
    const input = Buffer.from(inputHash, 'hex');
    const stored = Buffer.from(storedHash, 'hex');

    if (input.length !== stored.length) {
      return false;
    }

    return timingSafeEqual(input, stored);
  }

  private getOtpKey(userId: number, type: OtpType) {
    return `otp:${type}:${userId}`;
  }

  private getCooldownKey(userId: number, type: OtpType) {
    return `otp:cooldown:${type}:${userId}`;
  }

  private getAttemptKey(userId: number, type: OtpType) {
    return `otp:attempts:${type}:${userId}`;
  }

  private hashOtp(
    otp: string,
    userId: number,
    type: OtpType,
  ) {
    return createHmac(
      'sha256',
      process.env.OTP_SECRET!,
    )
      .update(`${userId}:${type}:${otp}`)
      .digest('hex');
  }

  // Gửi OTP
  async sendOtp(id: string, dto: SendOtpDto) {
    const userId = Number(id);

    const user = await prisma.users.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const { type } = dto;
    const isEmail = type === OtpType.EMAIL;

    const destination = isEmail ? user.email : user.phone;

    const verifiedAt = isEmail
      ? user.email_verified_at
      : user.phone_verified_at;

    if (!destination) {
      throw new BadRequestException(
        isEmail ? 'Tài khoản chưa có email' : 'Tài khoản chưa có số điện thoại',
      );
    }

    if (verifiedAt) {
      throw new BadRequestException(
        isEmail ? 'Email đã được xác thực' : 'Số điện thoại đã được xác thực',
      );
    }

    const storageKey = `${userId}:${type}`;

    // Kiểm tra cooldown
    const existingOtp = this.otpStorage.get(storageKey);

    const now = Date.now();

    if (
      existingOtp &&
      now - existingOtp.lastSent < this.OTP_COOLDOWN * 1000
    ) {
      throw new BadRequestException(
        'Vui lòng chờ 60 giây trước khi gửi lại OTP',
      );
    }

    // Tạo OTP
    const otp = randomInt(100000, 1000000).toString();

    const otpHash = this.hashOtp(otp, userId, type);

    // Lưu OTP vào RAM
    this.otpStorage.set(storageKey, {
      otpHash,
      expiresAt: now + this.OTP_EXPIRES * 1000,
      lastSent: now,
      attempts: 0,
    });

    try {
      if (isEmail) {
        await this.mailService.sendVerificationOtp(destination, otp);
      } else {
        await this.smsService.sendVerificationOtp(destination, otp);
      }
    } catch (error) {
      // Chỉ xóa nếu OTP vẫn là OTP của request hiện tại
      if (this.otpStorage.get(storageKey)?.otpHash === otpHash) {
        this.otpStorage.delete(storageKey);
      }

      throw new InternalServerErrorException(
        'Không thể gửi OTP',
      );
    }

    return {
      message: `Mã OTP đã được gửi đến ${isEmail ? 'email' : 'số điện thoại'}`,
      expiresIn: this.OTP_EXPIRES,
    };
  }

  // Xác thực OTP
  async verifyOtp(id: string, dto: VerifyOtpDto) {
    const userId = Number(id);

    const user = await prisma.users.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const { type, otp } = dto;
    const isEmail = type === OtpType.EMAIL;

    const verifiedAt = isEmail
      ? user.email_verified_at
      : user.phone_verified_at;

    if (verifiedAt) {
      throw new BadRequestException(
        isEmail
          ? 'Email đã được xác thực'
          : 'Số điện thoại đã được xác thực',
      );
    }

    const storageKey = `${userId}:${type}`;

    // Lấy OTP đã lưu
    const storedOtp = this.otpStorage.get(storageKey);

    if (!storedOtp) {
      throw new BadRequestException(
        'OTP không tồn tại hoặc đã được sử dụng',
      );
    }

    const now = Date.now();

    // Kiểm tra hết hạn
    if (now > storedOtp.expiresAt) {
      this.otpStorage.delete(storageKey);

      throw new BadRequestException('OTP đã hết hạn');
    }

    // Giới hạn số lần nhập sai
    const MAX_ATTEMPTS = 5;

    if (storedOtp.attempts >= MAX_ATTEMPTS) {
      this.otpStorage.delete(storageKey);

      throw new BadRequestException(
        'Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng gửi lại mã mới',
      );
    }

    // Hash OTP người dùng nhập
    const otpHash = this.hashOtp(otp, userId, type);

    // So sánh hash
    if (otpHash !== storedOtp.otpHash) {
      storedOtp.attempts += 1;

      if (storedOtp.attempts >= MAX_ATTEMPTS) {
        this.otpStorage.delete(storageKey);

        throw new BadRequestException(
          'Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng gửi lại mã mới',
        );
      }

      throw new BadRequestException(
        `OTP không chính xác. Bạn còn ${MAX_ATTEMPTS - storedOtp.attempts} lần thử`,
      );
    }

    // Cập nhật trạng thái xác thực
    await prisma.users.update({
      where: { id: userId },
      data: isEmail
        ? { email_verified_at: new Date() }
        : { phone_verified_at: new Date() },
    });

    // Xóa OTP sau khi xác thực thành công
    this.otpStorage.delete(storageKey);

    const role = await prisma.user_roles.findFirst({
      where: {
        user_id: user.id,
      },
      include: {
        roles: true,
      },
    });

    console.log('[LOGIN] STEP 4: Role:', role);

    const payload = {
      sub: user.id.toString(),
      email: user.email,
      full_name: user.full_name,
      role: role?.roles?.code ?? null,
    };

    const accessToken = await this.jwtService.signAsync(payload);

    console.log('[LOGIN] STEP 5: JWT generated');

    const { password_hash, ...userInfo } = user;

    return {
      success: true,
      message: 'Login successful',
      access_token: accessToken,
      token_type: 'Bearer' as const,
      expires_in: 3600,
      user: {
        ...userInfo,
        id: userInfo.id.toString(),
      },
      status: 200
    };
  }

  async sendRentalContract(
    tenantId: bigint,
    roomId: bigint,
  ) {
    try {
      this.mailService.sendRentalContract(tenantId, roomId)
    } catch (error) {
      throw new InternalServerErrorException(
        'Không thể gửi hợp đồng qua email',
      );
    }
  }

}
