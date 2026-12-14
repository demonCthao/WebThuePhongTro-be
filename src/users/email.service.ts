
import {
    Injectable,
    Logger,
    InternalServerErrorException,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';

import * as nodemailer from 'nodemailer';
import * as path from 'path';
import { join } from 'path';
import { prisma } from '../lib/prisma.js';
import { buildRentalContractPdf } from './rental-contract.pdf.js';


@Injectable()
export class MailService {
    private readonly logger = new Logger(MailService.name);

    private readonly transporter = nodemailer.createTransport({
        host: process.env.MAIL_HOST,
        port: Number(process.env.MAIL_PORT),
        secure: process.env.MAIL_SECURE === 'true',
        auth: {
            user: process.env.MAIL_USER,
            pass: process.env.MAIL_PASSWORD,
        },
    });

    private readonly regularFont = join(
        process.cwd(),
        'src/assets/fonts/NotoSans-Regular.ttf',
    );

    private readonly boldFont = join(
        process.cwd(),
        'src/assets/fonts/NotoSans-Bold.ttf',
    );

    constructor(

    ) { }

    // ==========================================
    // 1. SEND OTP
    // ==========================================

    async sendVerificationOtp(email: string, otp: string) {
        try {
            this.logger.log('STEP 1: Starting SMTP connection');

            await this.transporter.verify();

            this.logger.log('STEP 2: SMTP connection successful');

            const response = await this.transporter.sendMail({
                from: process.env.MAIL_FROM,
                to: email,
                subject: 'Xác thực địa chỉ email',
                html: `
                    <div>
                        <h2>Xác thực email</h2>
                        <p>Mã OTP của bạn là:</p>
                        <h1>${otp}</h1>
                        <p>Mã có hiệu lực trong 5 phút.</p>
                    </div>
                `,
            });

            this.logger.log(
                `STEP 3: Email sent successfully: ${response.messageId}`,
            );

            return { success: true };
        } catch (error: any) {
            this.logger.error(
                'MAIL ERROR:',
                error.stack || error.message,
            );

            throw new InternalServerErrorException(
                'Không thể gửi email OTP',
            );
        }
    }

    // ==========================================
    // 2. FORMAT DATA
    // ==========================================

    private formatMoney(value: unknown): string {
        if (value === null || value === undefined) {
            return 'Chưa có thông tin';
        }

        return `${Number(value).toLocaleString('vi-VN')} VNĐ`;
    }

    private formatDate(value: Date | null): string {
        if (!value) return 'Chưa xác định';

        return new Intl.DateTimeFormat('vi-VN', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Asia/Ho_Chi_Minh',
        }).format(value);
    }

    // ==========================================
    // 3. PDF HELPERS
    // ==========================================

    private addSection(
        doc: PDFKit.PDFDocument,
        title: string,
    ) {
        doc.moveDown(0.8);

        doc
            .font('NotoBold')
            .fontSize(13)
            .fillColor('#ff5722')
            .text(title);

        doc.moveDown(0.3);

        doc
            .strokeColor('#eeeeee')
            .lineWidth(1)
            .moveTo(50, doc.y)
            .lineTo(545, doc.y)
            .stroke();

        doc.moveDown(0.5);
    }

    private addRow(
        doc: PDFKit.PDFDocument,
        label: string,
        value: unknown,
    ) {
        const textValue =
            value === null || value === undefined || value === ''
                ? 'Chưa có thông tin'
                : String(value);

        const startY = doc.y;

        doc
            .font('NotoBold')
            .fontSize(9)
            .fillColor('#555555')
            .text(label, 55, startY, {
                width: 150,
            });

        doc
            .font('NotoRegular')
            .fontSize(9)
            .fillColor('#222222')
            .text(textValue, 215, startY, {
                width: 325,
            });

        const endY = Math.max(
            doc.y,
            startY + 12,
        );

        doc.y = endY + 7;
    }

    // ==========================================
    // 4. GENERATE RENTAL CONTRACT PDF
    // ==========================================

    // Dán vào service (thay cho generateRentalContractPdf và sendRentalContract cũ).
    // Thêm ở đầu file:
    //   import * as path from 'path';
    //   import { buildRentalContractPdf } from './rental-contract.pdf';

    private async generateRentalContractPdf(
        tenantId: bigint,
        roomId: bigint,
    ) {
        const [tenant, room] = await Promise.all([
            prisma.users.findUnique({
                where: { id: tenantId },
                select: { full_name: true, email: true },
            }),
            prisma.rooms.findUnique({
                where: { id: roomId },
                include: {
                    // Bên A lấy theo tài khoản chủ phòng
                    users_rooms_owner_idTousers: {
                        select: { full_name: true },
                    },
                },
            }),
        ]);

        if (!tenant) throw new NotFoundException('Không tìm thấy người thuê');
        if (!tenant.email) throw new BadRequestException('Người thuê chưa đăng ký email');
        if (!room) throw new NotFoundException('Không tìm thấy phòng thuê');

        const font = (name: string) => path.join(process.cwd(), 'src', 'assets', 'fonts', name);

        const pdf = await buildRentalContractPdf(
            {
                landlord: { fullName: room.users_rooms_owner_idTousers.full_name },
                tenant: { fullName: tenant.full_name },
                houseNumber: room.street_address,
                address: room.full_address,
                indoorArea: Number(room.area_m2).toLocaleString('vi-VN'),
                price: `${Number(room.price_monthly).toLocaleString('vi-VN')} đồng/tháng`,
                startDate: room.available_from,
            },
            {
                regular: font('NotoSerif-Regular.ttf'),
                bold: font('NotoSerif-Bold.ttf'),
                italic: font('NotoSerif-Italic.ttf'),
                boldItalic: font('NotoSerif-BoldItalic.ttf'),
            },
        );

        return { pdf, email: tenant.email, fullName: tenant.full_name };
    }

    // ==========================================
    // 5. SEND RENTAL CONTRACT EMAIL
    // ==========================================

    async sendRentalContract(tenantId: bigint, roomId: bigint) {
        try {
            const { pdf, email, fullName } =
                await this.generateRentalContractPdf(tenantId, roomId);

            const response = await this.transporter.sendMail({
                from: process.env.MAIL_FROM,
                to: email,
                subject: 'Hợp đồng cho thuê nhà - ThueTro',
                html: `
                    <p>Xin chào ${fullName},</p>
                    <p>ThueTro gửi bạn hợp đồng cho thuê nhà trong file PDF đính kèm.</p>
                    <p>Trân trọng,<br/>ThueTro</p>
                `,
                attachments: [
                    {
                        filename: `Hop-dong-cho-thue-nha-${roomId}.pdf`,
                        content: pdf,
                        contentType: 'application/pdf',
                    },
                ],
            });

            this.logger.log(`Rental contract sent: ${response.messageId}`);

            return { success: true, message: 'Gửi hợp đồng thuê phòng thành công' };
        } catch (error: any) {
            this.logger.error('RENTAL CONTRACT ERROR:', error.stack || error.message);

            if (
                error instanceof NotFoundException ||
                error instanceof BadRequestException
            ) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Không thể tạo hoặc gửi hợp đồng thuê phòng',
            );
        }
    }
}
