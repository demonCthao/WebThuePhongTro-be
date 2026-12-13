
import {
    Injectable,
    Logger,
    InternalServerErrorException,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';

import * as nodemailer from 'nodemailer';
import PDFDocument from 'pdfkit';
import { join } from 'path';
import { prisma } from '../lib/prisma.js';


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
    
    ) {}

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

    private async generateRentalContractPdf(
        tenantId: bigint,
        roomId: bigint,
    ): Promise<Buffer> {
        const [tenant, room] = await Promise.all([
            prisma.users.findUnique({
                where: { id: tenantId },
                select: {
                    id: true,
                    full_name: true,
                    phone: true,
                    email: true,
                },
            }),

            prisma.rooms.findUnique({
                where: { id: roomId },
                include: {
                    provinces: true,
                    wards: true,
                },
            }),
        ]);

        if (!tenant) {
            throw new NotFoundException(
                'Không tìm thấy người thuê',
            );
        }

        if (!tenant.email) {
            throw new BadRequestException(
                'Người thuê chưa đăng ký email',
            );
        }

        if (!room) {
            throw new NotFoundException(
                'Không tìm thấy phòng thuê',
            );
        }

        const doc = new PDFDocument({
            size: 'A4',
            margins: {
                top: 45,
                bottom: 45,
                left: 50,
                right: 50,
            },
            info: {
                Title: 'Thông tin hợp đồng thuê phòng',
                Author: 'ThueTro',
            },
        });

        doc.registerFont('NotoRegular', this.regularFont);
        doc.registerFont('NotoBold', this.boldFont);

        const chunks: Buffer[] = [];

        return new Promise<Buffer>((resolve, reject) => {
            doc.on('data', (chunk: Buffer) => {
                chunks.push(chunk);
            });

            doc.on('end', () => {
                resolve(Buffer.concat(chunks));
            });

            doc.on('error', reject);

            // HEADER
            doc
                .font('NotoBold')
                .fontSize(19)
                .fillColor('#ff5722')
                .text('THUETRO', {
                    align: 'center',
                });

            doc
                .moveDown(0.3)
                .fontSize(16)
                .fillColor('#222222')
                .text('THÔNG TIN HỢP ĐỒNG THUÊ PHÒNG', {
                    align: 'center',
                });

            doc
                .moveDown(0.3)
                .font('NotoRegular')
                .fontSize(9)
                .fillColor('#777777')
                .text(
                    `Ngày xuất: ${this.formatDate(new Date())}`,
                    { align: 'center' },
                );

            // TENANT
            this.addSection(doc, 'I. THÔNG TIN NGƯỜI THUÊ');

            this.addRow(doc, 'Mã người dùng', `#${tenant.id}`);
            this.addRow(doc, 'Họ và tên', tenant.full_name);
            this.addRow(doc, 'Số điện thoại', tenant.phone);
            this.addRow(doc, 'Email', tenant.email);

            // OWNER
            this.addSection(doc, 'II. THÔNG TIN CHỦ PHÒNG');

            this.addRow(doc, 'Mã chủ phòng', `#${room.owner_id}`);
            this.addRow(doc, 'Họ và tên', room.contact_name);
            this.addRow(doc, 'Số điện thoại', room.contact_phone);
            this.addRow(doc, 'Số Zalo', room.zalo_phone);

            // ROOM
            this.addSection(doc, 'III. THÔNG TIN PHÒNG THUÊ');

            this.addRow(doc, 'Mã phòng', `#${room.id}`);
            this.addRow(doc, 'Tên phòng', room.title);
            this.addRow(doc, 'Diện tích', `${room.area_m2} m²`);

            this.addRow(
                doc,
                'Số người tối đa',
                room.max_people != null
                    ? `${room.max_people} người`
                    : null,
            );

            this.addRow(
                doc,
                'Tỉnh / Thành phố',
                room.provinces?.name,
            );

            this.addRow(
                doc,
                'Phường / Xã',
                room.wards?.name,
            );

            this.addRow(
                doc,
                'Địa chỉ đầy đủ',
                room.full_address,
            );

            if (room.description) {
                doc.moveDown(0.3);

                doc
                    .font('NotoBold')
                    .fontSize(9)
                    .fillColor('#555555')
                    .text('Mô tả phòng');

                doc
                    .font('NotoRegular')
                    .fontSize(9)
                    .fillColor('#222222')
                    .text(room.description, {
                        width: 490,
                        lineGap: 3,
                    });
            }

            // COST
            this.addSection(doc, 'IV. THÔNG TIN CHI PHÍ');

            this.addRow(
                doc,
                'Giá thuê hàng tháng',
                this.formatMoney(room.price_monthly),
            );

            this.addRow(
                doc,
                'Tiền đặt cọc',
                this.formatMoney(room.deposit),
            );

            this.addRow(
                doc,
                'Giá điện',
                this.formatMoney(room.electricity_price),
            );

            this.addRow(
                doc,
                'Giá nước',
                this.formatMoney(room.water_price),
            );

            // AVAILABILITY
            this.addSection(doc, 'V. THỜI GIAN CHO THUÊ');

            this.addRow(
                doc,
                'Ngày bắt đầu cho thuê',
                this.formatDate(room.available_from),
            );

            this.addRow(
                doc,
                'Ngày đăng tin',
                this.formatDate(room.created_at),
            );

            // DISCLAIMER
            this.addSection(doc, 'VI. LƯU Ý');

            doc
                .font('NotoRegular')
                .fontSize(9)
                .fillColor('#666666')
                .text(
                    'Tài liệu này tổng hợp thông tin phòng và tài khoản người dùng trên hệ thống ThueTro. Các điều khoản, thời hạn thuê, tiền cọc thực tế và những thỏa thuận khác cần được hai bên xác nhận riêng trước khi ký hợp đồng chính thức.',
                    {
                        width: 490,
                        align: 'justify',
                        lineGap: 4,
                    },
                );

            // SIGNATURE
            doc.moveDown(2);

            const signatureY = doc.y;

            doc
                .font('NotoBold')
                .fontSize(10)
                .fillColor('#222222')
                .text('NGƯỜI THUÊ', 65, signatureY, {
                    width: 200,
                    align: 'center',
                });

            doc.text('CHỦ PHÒNG', 330, signatureY, {
                width: 200,
                align: 'center',
            });

            doc
                .font('NotoRegular')
                .fontSize(8)
                .fillColor('#888888')
                .text(
                    '(Ký và ghi rõ họ tên)',
                    65,
                    signatureY + 18,
                    {
                        width: 200,
                        align: 'center',
                    },
                );

            doc.text(
                '(Ký và ghi rõ họ tên)',
                330,
                signatureY + 18,
                {
                    width: 200,
                    align: 'center',
                },
            );

            doc.end();
        });
    }

    // ==========================================
    // 5. SEND RENTAL CONTRACT EMAIL
    // ==========================================

    async sendRentalContract(
        tenantId: bigint,
        roomId: bigint,
    ) {
        try {
            this.logger.log('STEP 1: Generating rental contract PDF');

            const pdfBuffer =
                await this.generateRentalContractPdf(
                    tenantId,
                    roomId,
                );

            this.logger.log('STEP 2: PDF generated successfully');

            const tenant = await prisma.users.findUnique({
                where: { id: tenantId },
                select: {
                    email: true,
                    full_name: true,
                },
            });

            if (!tenant?.email) {
                throw new BadRequestException(
                    'Người thuê chưa đăng ký email',
                );
            }

            const response = await this.transporter.sendMail({
                from: process.env.MAIL_FROM,
                to: tenant.email,
                subject: 'Thông tin hợp đồng thuê phòng - ThueTro',
                html: `
                    <div>
                        <h2>Thông tin hợp đồng thuê phòng</h2>
                        <p>Xin chào ${tenant.full_name},</p>
                        <p>
                            Thông tin thuê phòng của bạn đã được
                            tổng hợp thành file PDF đính kèm.
                        </p>
                        <p>Vui lòng kiểm tra file đính kèm.</p>
                        <p>Trân trọng,<br/>ThueTro</p>
                    </div>
                `,
                attachments: [
                    {
                        filename: `Hop-dong-thue-phong-${roomId}.pdf`,
                        content: pdfBuffer,
                        contentType: 'application/pdf',
                    },
                ],
            });

            this.logger.log(
                `STEP 3: Rental contract sent: ${response.messageId}`,
            );

            return {
                success: true,
                message: 'Gửi hợp đồng thuê phòng thành công',
            };
        } catch (error: any) {
            this.logger.error(
                'RENTAL CONTRACT ERROR:',
                error.stack || error.message,
            );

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
