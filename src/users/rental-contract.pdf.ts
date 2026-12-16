import PDFDocument = require('pdfkit');

export interface PartyInfo {
    fullName?: string | null;
    idNumber?: string | null;
    phone?: string | null;
    idIssuedDate?: Date | null;
    idIssuedPlace?: string | null;
    address?: string | null;
}

export interface RentalContractData {
    signedDate?: Date | null;
    signedPlace?: string | null;
    landlord: PartyInfo;
    tenant: PartyInfo;
    houseNumber?: string | null;
    address?: string | null;
    indoorArea?: string | null;
    outdoorArea?: string | null;
    price?: string | null;
    years?: number | null;
    startDate?: Date | null;
    endDate?: Date | null;
    paymentMonths?: number | null;
    paymentDay?: number | null;
}

export interface ContractFonts {
    regular: string;
    bold: string;
    italic: string;
    boldItalic: string;
}

// Trả về giá trị, nếu chưa có dữ liệu thì chừa dòng chấm để điền tay
const fill = (value: string | number | null | undefined, dots = 30) =>
    value === null || value === undefined || value === ''
        ? '.'.repeat(dots)
        : String(value);

// Dùng getUTC* để cột @db.Date không bị lệch ngày theo múi giờ
const date = (d: Date | null | undefined, dots = 20) =>
    d
        ? `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
        : '.'.repeat(dots);

export function buildRentalContractPdf(
    data: RentalContractData,
    fonts: ContractFonts,
): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'A4',
            margins: { top: 50, bottom: 50, left: 72, right: 56 },
            info: { Title: 'Hợp đồng cho thuê nhà', Author: 'ThueTro' },
        });
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        doc.registerFont('R', fonts.regular);
        doc.registerFont('B', fonts.bold);
        doc.registerFont('I', fonts.italic);
        doc.registerFont('BI', fonts.boldItalic);

        const SIZE = 12;
        const line = (text: string, font = 'R') =>
            doc.font(font).fontSize(SIZE).text(text, { lineGap: 4 });
        const para = (text: string) =>
            doc.font('R').fontSize(SIZE).text(text, { lineGap: 4, align: 'justify', indent: 28 });
        const center = (text: string, size = SIZE) =>
            doc.font('B').fontSize(size).text(text, { align: 'center', lineGap: 4 });

        const party = (heading: string, p: PartyInfo) => {
            line(heading, 'B');
            line(`Ông (bà): ${fill(p.fullName, 90)}`);
            line(`CMND số: ${fill(p.idNumber, 24)} Ngày cấp: ${date(p.idIssuedDate, 18)} Nơi cấp: ${fill(p.idIssuedPlace, 24)}`);
            line(`Địa chỉ: ${fill(p.address, 90)}`);
            line(`Số điện thoại: ${fill(p.phone, 30)}`);
        };

        // QUỐC HIỆU, TIÊU ĐỀ
        center('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 13);
        center('Độc lập - Tự do - Hạnh phúc', 13);
        doc.moveDown(0.8);
        center('HỢP ĐỒNG CHO THUÊ NHÀ', 15);
        doc.moveDown(0.8);

        const s = data.signedDate;
        line(
            s
                ? `Hôm nay, ngày ${s.getDate()} tháng ${s.getMonth() + 1} năm ${s.getFullYear()}.`
                : 'Hôm nay, ngày … tháng … năm 20….',
            'BI',
        );
        line(`Tại địa điểm: ${fill(data.signedPlace, 80)}`, 'BI');
        line('Chúng tôi gồm có:', 'BI');

        party('I. Bên A (Bên cho thuê nhà):', data.landlord);
        party('II. Bên B (Bên thuê nhà).', data.tenant);

        line('Hai bên cùng thỏa thuận thuê nhà với nội dung sau:');
        line(`Nhà ở số: ${fill(data.houseNumber, 24)} Địa chỉ: ${fill(data.address, 50)}`);
        line(`Diện tích sử dụng: Bên trong: ${fill(data.indoorArea, 50)} m².`);
        line(`Bên ngoài: ${fill(data.outdoorArea, 50)} m².`);
        line(`Giá cho thuê là: ${fill(data.price, 80)}`);
        line(`Thời hạn là: ${fill(data.years, 12)} năm tính từ ngày ${date(data.startDate)} ký hợp đồng đến ngày ${date(data.endDate)}.`);
        line(`Phương thức thanh toán bằng tiền mặt ${fill(data.paymentMonths, 10)} tháng một lần trả vào ngày ${fill(data.paymentDay, 15)} hàng tháng.`);

        para('Các chi phí sử dụng điện, nước, điện thoại và các dịch vụ khác do bên B thanh toán cho bên cung cấp điện, nước và các cơ quan quản lý dịch vụ. Nếu muốn cải tạo, nâng cấp phải được sự đồng ý của bên A. Và có trách nhiệm sửa chữa phần hư hỏng, bồi thường thiệt hại do lỗi của mình gây ra. Trường hợp chưa hết hợp đồng nhà, một trong hai bên phá hợp đồng thì phải bồi thường cho bên còn lại một tháng tiền nhà.');
        para('Bên B có trách nhiệm chấp hành các quy định về vệ sinh môi trường và an ninh trật tự trong khu vực cư trú.');
        para('Bên B phải có trách nhiệm đăng ký tạm vắng, tạm trú, không chứa chấp tệ nạn xã hội. Nếu bên B sai thì hoàn toàn chịu trách nhiệm trước pháp luật.');
        para('Sau khi hai bên đã đọc và hiểu rõ về quyền và nghĩa vụ của mình thì hợp đồng này được lập thành 02 bản. Mỗi bên giữ 01 bản và có giá trị như nhau.');

        // CHỮ KÝ: không đủ chỗ thì sang trang mới
        if (doc.y + 120 > doc.page.height - doc.page.margins.bottom) doc.addPage();
        else doc.moveDown(1);

        const left = doc.page.margins.left;
        const width = (doc.page.width - left - doc.page.margins.right) / 2;
        const y = doc.y;
        ['Bên cho thuê nhà', 'Bên thuê nhà'].forEach((title, i) => {
            const x = left + i * width;
            doc.font('B').fontSize(SIZE).text(title, x, y, { width, align: 'center' });
            doc.font('I').text('(Ký, ghi rõ họ tên)', x, y + 20, { width, align: 'center' });
        });

        doc.end();
    });
}
