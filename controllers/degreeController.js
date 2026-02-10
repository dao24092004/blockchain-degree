const { ethers } = require('ethers');
const crypto = require('crypto');
const fs = require('fs-extra');
const path = require('path');
const puppeteer = require('puppeteer');
const QRCode = require('qrcode');
const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');

// 1. CẤU HÌNH TỪ BIẾN MÔI TRƯỜNG
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const CONTRACT_ADDRESS = process.env.CONTRACT_ADDRESS;
const RPC_URL = process.env.RPC_URL;
const PRIVATE_KEY = process.env.PRIVATE_KEY;

// --- HELPER: CHUẨN HÓA TÊN FILE ---
function removeAccents(str) {
    if (!str) return "unknown";
    return str.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9]/g, '');
}

// --- HELPER: UPLOAD QR (Image) ---
async function uploadQrToCloudinary(buffer, filename) {
    return new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
            {
                resource_type: 'image',
                public_id: filename,
                folder: 'degrees/qr',
                format: 'png'
            },
            (error, result) => {
                if (error) return reject(error);
                resolve(result.secure_url);
            }
        );
        streamifier.createReadStream(buffer).pipe(uploadStream);
    });
}

// --- HELPER: UPLOAD PDF (Image - Để xem trước được) ---
async function uploadPdfToCloudinary(filePath, filename) {
    try {
        const result = await cloudinary.uploader.upload(filePath, {
            resource_type: 'image',     // QUAN TRỌNG: Để xem được trên trình duyệt
            public_id: filename,        // Tên file sạch (không đuôi)
            folder: 'degrees/pdf',
            format: 'pdf',              // Ép kiểu PDF
            overwrite: true
        });
        return result.secure_url;
    } catch (error) {
        console.error("❌ Lỗi upload PDF:", error);
        throw error;
    }
}

// --- HELPER: TẠO PDF BUFFER (Puppeteer) ---
async function createPDFBuffer(data) {
    console.log("   🔄 [Puppeteer] Đang xử lý Template...");
    const templatePath = path.resolve(__dirname, '../templates/template.html');
    const signaturePath = path.resolve(__dirname, '../assets/signature.jpg');

    let html = await fs.readFile(templatePath, 'utf8');

    // Xử lý chữ ký
    let signatureHtml = "";
    try {
        if (await fs.pathExists(signaturePath)) {
            const signBuffer = await fs.readFile(signaturePath);
            const signBase64 = `data:image/jpeg;base64,${signBuffer.toString('base64')}`;
            signatureHtml = `<img src="${signBase64}" class="signature-img" />`;
        }
    } catch (e) { console.error("   ⚠️ Lỗi đọc chữ ký:", e.message); }

    // Thay thế dữ liệu vào Template
    html = html.replace(/{{DEGREE_NAME}}/g, data.degreeName || "BẰNG TỐT NGHIỆP")
        .replace(/{{STUDENT_NAME}}/g, data.studentName || "")
        .replace(/{{DOB}}/g, data.dob || "")
        .replace(/{{CLASSIFICATION}}/g, data.classification || "")
        .replace(/{{MAJOR}}/g, data.major || "")
        .replace(/{{YEAR}}/g, data.graduationYear || "")
        .replace(/{{SERIAL_NUMBER}}/g, data.serialNumber || "")
        .replace(/{{REG_NO}}/g, data.studentId || "")
        .replace(/{{SIGNATURE_IMG}}/g, signatureHtml)
        .replace(/{{DAY}}/g, new Date().getDate())
        .replace(/{{MONTH}}/g, new Date().getMonth() + 1)
        .replace(/{{YEAR_NOW}}/g, new Date().getFullYear());

    // Khởi chạy Chrome để in PDF
    const browser = await puppeteer.launch({
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
        headless: "new"
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({ format: 'A4', landscape: true, printBackground: true });
    await browser.close();

    return pdfBuffer;
}

// ================= API CHÍNH =================
exports.generatePDF = async (req, res) => {
    let tempFilePath = null;
    try {
        // 👉 CẬP NHẬT Ở ĐÂY: Nhận thêm verificationLink từ Java
        const { serialNumber, verificationLink } = req.body;

        const cleanSN = removeAccents(serialNumber);
        const timestamp = Date.now();

        console.log(`\n📥 [API] Node.js nhận yêu cầu cho SN: ${cleanSN}`);

        // 1. XỬ LÝ QR CODE
        console.log("   🔹 1. Tạo QR Code...");

        // 👉 LOGIC MỚI: Ưu tiên link từ Java gửi sang. 
        // Nếu Java không gửi (null) thì mới fallback về localhost (để test)
        const targetUrl = verificationLink || `http://localhost:5173/verify/${serialNumber}`;
        console.log("      🔗 Link QR trỏ về:", targetUrl);

        const qrBuffer = await QRCode.toBuffer(targetUrl, { width: 300, margin: 2 });
        const qrFilename = `qr_${cleanSN}_${timestamp}`;
        const qrCodeUrl = await uploadQrToCloudinary(qrBuffer, qrFilename);
        console.log("      ✅ QR Cloud URL:", qrCodeUrl);

        // 2. XỬ LÝ PDF (Tạo PDF có chứa QR vừa tạo xong - nếu cần, hoặc in PDF như cũ)
        console.log("   🔹 2. Tạo PDF...");

        // Truyền req.body vào hàm tạo PDF
        const pdfBuffer = await createPDFBuffer(req.body);
        const documentHash = "0x" + crypto.createHash('sha256').update(pdfBuffer).digest('hex');

        // B1: Lưu file tạm (Bắt buộc để tránh lỗi Stream)
        const pdfFilename = `degree_${cleanSN}_${timestamp}.pdf`;
        tempFilePath = path.resolve(__dirname, `../temp_${pdfFilename}`);
        await fs.writeFile(tempFilePath, pdfBuffer);
        console.log(`      💾 Đã lưu file tạm: ${pdfFilename}`);

        // B2: Upload lên Cloudinary
        // Tên public_id KHÔNG CÓ đuôi .pdf (để tránh lặp tên)
        const publicId = `degree_${cleanSN}_${timestamp}`;
        const pdfUrl = await uploadPdfToCloudinary(tempFilePath, publicId);
        console.log("      ☁️ PDF Cloud URL:", pdfUrl);

        // 3. TRẢ VỀ KẾT QUẢ CHO JAVA
        res.json({
            success: true,
            documentHash: documentHash,
            pdfUrl: pdfUrl,
            qrCodeUrl: qrCodeUrl,
            pdfBase64: null
        });

    } catch (e) {
        console.error("🔥 Lỗi Node.js:", e);
        res.status(500).json({ success: false, error: e.message });
    } finally {
        // Dọn dẹp file tạm
        if (tempFilePath && fs.existsSync(tempFilePath)) {
            await fs.unlink(tempFilePath);
            console.log("   🧹 Đã dọn dẹp file tạm.");
        }
    }
};

// ... (Các hàm Blockchain giữ nguyên không đổi) ...
exports.commitChain = async (req, res) => {
    try {
        const { documentHash } = req.body;
        const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
        const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
        const contract = new ethers.Contract(CONTRACT_ADDRESS, ["function issue(bytes32) public", "function isIssued(bytes32) view returns (bool)"], wallet);

        if (await contract.isIssued(documentHash)) {
            return res.json({ success: true, message: "Already issued", transactionHash: null });
        }
        const nonce = await provider.getTransactionCount(wallet.address, "latest");
        const tx = await contract.issue(documentHash, { nonce: nonce });
        await tx.wait();
        res.json({ success: true, transactionHash: tx.hash });
    } catch (e) { res.status(500).json({ success: false, error: e.message }); }
};

exports.verifyFile = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false });
        const hash = "0x" + crypto.createHash('sha256').update(req.file.buffer).digest('hex');
        const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
        const contract = new ethers.Contract(CONTRACT_ADDRESS, ["function isIssued(bytes32) view returns (bool)"], provider);
        const isValid = await contract.isIssued(hash);
        res.json({ success: true, isValid, documentHash: hash });
    } catch (e) { res.status(500).json({ success: false, error: e.message }); }
};

exports.getBlockchainInfo = async (req, res) => {
    try {
        const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
        const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
        const balance = await wallet.getBalance();
        const network = await provider.getNetwork();
        res.json({
            address: wallet.address,
            balance: ethers.utils.formatEther(balance),
            network: network.name
        });
    } catch (e) { res.status(500).json({ error: e.message }); }
};