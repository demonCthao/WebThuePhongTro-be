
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
import { viewing_appointments } from '../generated/prisma/client.js';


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

        return {
            pdf,
            tenant: { email: tenant.email, fullName: tenant.full_name },
            landlord: {
                // contact_email là email liên hệ riêng của tin phòng, có thể để trống
                email: room.contact_email?.trim() || null,
                fullName: room.users_rooms_owner_idTousers.full_name,
                contactName: room.contact_name?.trim() || null,
            },
        };
    }

    // ==========================================
    // 5. SEND RENTAL CONTRACT EMAIL
    // ==========================================

    async sendRentalContract(tenantId: bigint, roomId: bigint) {
        try {
            const { pdf, tenant, landlord } =
                await this.generateRentalContractPdf(tenantId, roomId);

            const filename = `Hop-dong-cho-thue-nha-${roomId}.pdf`;

            // Người thuê luôn nhận; chủ phòng chỉ nhận khi có contact_email
            // và email đó khác email người thuê (tránh gửi trùng 2 lần).
            const recipients = [{ email: tenant.email, fullName: tenant.fullName }];
            if (
                landlord.email &&
                landlord.email.toLowerCase() !== tenant.email.toLowerCase()
            ) {
                recipients.push({ email: landlord.email, fullName: landlord.fullName });
            }

            // Gửi riêng từng mail để lỗi ở một bên không làm hỏng bên kia
            const results = await Promise.allSettled(
                recipients.map((r, index) =>
                    this.transporter.sendMail({
                        from: process.env.MAIL_FROM,
                        to: r.email,
                        subject: 'Hợp đồng cho thuê nhà - ThueTro',
                        html: `
                            <p>Xin chào ${index == 0? r.fullName: landlord.contactName},</p>
                            <p>ThueTro gửi bạn hợp đồng cho thuê nhà trong file PDF đính kèm.</p>
                            <p>Trân trọng,<br/>ThueTro</p>
                        `,
                        attachments: [
                            {
                                filename,
                                content: pdf,
                                contentType: 'application/pdf',
                            },
                        ],
                    }),
                ),
            );

            // results[0] là mail của người thuê: bắt buộc phải gửi được
            const tenantResult = results[0];
            if (tenantResult.status === 'rejected') throw tenantResult.reason;
            this.logger.log(`Rental contract sent to tenant: ${tenantResult.value.messageId}`);

            // results[1] (nếu có) là mail của chủ phòng: lỗi thì chỉ ghi log
            let sentToLandlord = false;
            if (results[1]) {
                if (results[1].status === 'fulfilled') {
                    sentToLandlord = true;
                    this.logger.log(`Rental contract sent to landlord: ${results[1].value.messageId}`);
                } else {
                    this.logger.warn(
                        `Không gửi được hợp đồng tới contact_email của phòng ${roomId}: ${results[1].reason?.message}`,
                    );
                }
            }

            return {
                success: true,
                message: 'Gửi hợp đồng thuê phòng thành công',
                sentToLandlord,
            };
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

    async sendViewingAppointmentEmails(
        appointment: viewing_appointments,
        scheduledAt: string, // chuỗi người dùng chọn, ví dụ "2026-12-20T09:00"
    ) {
        try {
            const [room, seeker] = await Promise.all([
                prisma.rooms.findUnique({
                    where: { id: appointment.room_id },
                    select: { title: true, full_address: true, contact_name: true, contact_email: true },
                }),
                prisma.users.findUnique({
                    where: { id: appointment.seeker_id },
                    select: { full_name: true, email: true },
                }),
            ]);

            if (!room || !seeker) return;

            const time = this.formatAppointmentTime(scheduledAt);
            const e = this.escapeHtml;

            const info = `
      <ul>
        <li><b>Phòng:</b> ${e(room.title)}</li>
        <li><b>Địa chỉ:</b> ${e(room.full_address)}</li>
        <li><b>Thời gian xem phòng:</b> ${e(time)}</li>
        ${appointment.contact_phone ? `<li><b>SĐT liên hệ:</b> ${e(appointment.contact_phone)}</li>` : ''}
        ${appointment.seeker_note ? `<li><b>Ghi chú:</b> ${e(appointment.seeker_note)}</li>` : ''}
      </ul>`;

            const mails: { to: string; subject: string; html: string }[] = [];

            // 1) Mail xác nhận cho người đặt lịch (tài khoản hiện tại)
            if (seeker.email) {
                mails.push({
                    to: seeker.email,
                    subject: 'Xác nhận đặt lịch xem phòng - ThueTro',
                    html: `
          <p>Xin chào ${e(seeker.full_name)} và ${e(room.contact_name)},</p>
          <p>Bạn đã đặt lịch xem phòng thành công. Lịch hẹn đang chờ chủ phòng xác nhận.</p>
          ${info}
          <p>Trân trọng,<br/>ThueTro</p>`,
                });
            } else {
                this.logger.warn(`Người đặt lịch ${appointment.seeker_id} chưa có email, bỏ qua mail xác nhận`);
            }

            // 2) Mail báo cho chủ phòng qua contact_email (nếu có, và không trùng mail người đặt)
            const landlordEmail = room.contact_email?.trim();
            if (landlordEmail && landlordEmail.toLowerCase() !== seeker.email?.toLowerCase()) {
                mails.push({
                    to: landlordEmail,
                    subject: 'Có lịch hẹn xem phòng mới - ThueTro',
                    html: `
          <p>Xin chào ${e(room.contact_name)},</p>
          <p>Có khách vừa đặt lịch xem phòng của bạn: <b>${e(seeker.full_name)}</b>.</p>
          ${info}
          <p>Vui lòng đăng nhập ThueTro để xác nhận lịch hẹn.</p>
          <p>Trân trọng,<br/>ThueTro</p>`,
                });
            }

            // Gửi riêng từng mail, lỗi bên nào chỉ ghi log bên đó
            const results = await Promise.allSettled(
                mails.map((m) =>
                    this.transporter.sendMail({ from: process.env.MAIL_FROM, ...m }),
                ),
            );

            results.forEach((r, i) => {
                if (r.status === 'fulfilled') {
                    this.logger.log(`Viewing appointment mail sent to ${mails[i].to}: ${r.value.messageId}`);
                } else {
                    this.logger.error(`Gửi mail lịch hẹn tới ${mails[i].to} thất bại: ${r.reason?.message}`);
                }
            });
        } catch (error: any) {
            this.logger.error('VIEWING APPOINTMENT MAIL ERROR:', error.stack || error.message);
        }
    }

    // "2026-12-20T09:00" -> "09:00 ngày 20/12/2026" (lấy đúng giờ người dùng đã chọn, không lệch múi giờ)
    private formatAppointmentTime(value: string): string {
        const m = value.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
        return m ? `${m[4]}:${m[5]} ngày ${m[3]}/${m[2]}/${m[1]}` : value;
    }

    private escapeHtml = (s: string) =>
        String(s).replace(/[&<>"']/g, (c) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!
        ));
}
