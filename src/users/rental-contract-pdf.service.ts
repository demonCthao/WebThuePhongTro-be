
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { join } from 'path';
import { prisma } from '../lib/prisma.js';

@Injectable()
export class RentalContractPdfService {
  constructor() {}

  private readonly regularFont = join(
    process.cwd(),
    'assets/fonts/NotoSans-Regular.ttf',
  );

  private readonly boldFont = join(
    process.cwd(),
    'assets/fonts/NotoSans-Bold.ttf',
  );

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

    doc
      .moveDown(0.3)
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

    doc
      .font('NotoBold')
      .fontSize(9)
      .fillColor('#555555')
      .text(label, 55, doc.y, {
        width: 155,
        continued: false,
      });

    const currentY = doc.y - 11;

    doc
      .font('NotoRegular')
      .fontSize(9)
      .fillColor('#222222')
      .text(textValue, 215, currentY, {
        width: 325,
      });

    doc.moveDown(0.35);
  }

  async generate(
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
      throw new NotFoundException('Không tìm thấy người thuê');
    }

    if (!room) {
      throw new NotFoundException('Không tìm thấy phòng thuê');
    }

    const doc = new PDFDocument({
      size: 'A4',
      margins: {
        top: 45,
        bottom: 45,
        left: 50,
        right: 50,
      },
      bufferPages: true,
      info: {
        Title: 'Hợp đồng thuê phòng',
        Author: 'ThueTro',
        Subject: 'Thông tin thuê phòng',
      },
    });

    doc.registerFont('NotoRegular', this.regularFont);
    doc.registerFont('NotoBold', this.boldFont);

    const chunks: Buffer[] = [];

    return new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));

      doc.on('end', () => {
        resolve(Buffer.concat(chunks));
      });

      doc.on('error', reject);

      // HEADER
      doc
        .font('NotoBold')
        .fontSize(19)
        .fillColor('#ff5722')
        .text('THUETRO', { align: 'center' });

      doc
        .moveDown(0.3)
        .fontSize(17)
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

      doc.moveDown(0.8);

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
      this.addRow(doc, 'Tỉnh / Thành phố', room.provinces?.name);
      this.addRow(doc, 'Phường / Xã', room.wards?.name);
      this.addRow(doc, 'Địa chỉ', room.full_address);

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

      // SIGNATURES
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
        .text('(Ký và ghi rõ họ tên)', 65, signatureY + 18, {
          width: 200,
          align: 'center',
        });

      doc.text('(Ký và ghi rõ họ tên)', 330, signatureY + 18, {
        width: 200,
        align: 'center',
      });

      doc.end();
    });
  }
}
