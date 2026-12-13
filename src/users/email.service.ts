
import {
    Injectable,
    InternalServerErrorException,
    Logger,
} from '@nestjs/common';
import * as nodemailer from 'nodemailer';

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
            this.logger.error('MAIL ERROR:', error.stack || error.message);

            throw new InternalServerErrorException(
                'Không thể gửi email OTP',
            );
        }
    }
}
