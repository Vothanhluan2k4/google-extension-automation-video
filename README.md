# FlowStudio — Chrome Extension Tự động hóa Video trên Google Flow

Tiện ích mở rộng **Google Chrome Extension (Manifest V3 — Side Panel)** giúp bạn tự động hóa tạo hàng loạt ảnh, tạo nhiều clip video và ghép thành một video hoàn chỉnh trực tiếp trên **`https://flow.google.com/?pli=1`** mà **không cần chạy backend server riêng**.

## Tính năng chính
- **Chạy ngay trong Chrome Side Panel** song song với tab `flow.google.com` đang đăng nhập sẵn tài khoản Google của bạn.
- **Đề xuất cảnh tự động bằng Gemini AI:** nhập **Gemini API Key** (trong tab **Cài đặt** hoặc ngay ở tab **Kịch bản**) và gõ chủ đề/ý tưởng, hệ thống sẽ tự viết *Style Bible* và chia danh sách cảnh (prompt ảnh + prompt video + lời thoại).
- **Chạy Tự Động Trọn Bộ 1 nút bấm (`Tự Động Chạy Trọn Bộ`):** tự động thực hiện liên tiếp **Tạo Ảnh trên Flow → Tạo Video từng Scene (hỗ trợ nối frame cuối) → Ghép Video hoàn chỉnh** và xuất file để tải về.
- **Tách kịch bản thủ công & Review Gate 3 bước:**
  1. **Tạo hàng loạt Ảnh:** tạo keyframe trước cho toàn bộ scene, xem và chỉnh/upload lại từng ảnh nếu chưa ưng.
  2. **Tạo hàng loạt Video:** hỗ trợ chế độ **Nối frame cuối cảnh trước (`chain_last_frame`)** — tự động cắt frame cuối của clip trước đẩy sang làm ảnh đầu cho clip sau để tạo video dài liền mạch vượt giới hạn 10s.
  3. **Ghép Video hoàn chỉnh:** ghép toàn bộ clip + chuyển cảnh (`cut`, `fade`, `dissolve`) + nhạc nền BGM + phụ đề trực tiếp trên trình duyệt và tải xuống máy.
- **Lưu trữ cục bộ bằng IndexedDB** & **Tạm dừng/Tiếp tục an toàn:** nếu tab Flow yêu cầu đăng nhập hoặc xác minh bảo mật, extension tự tạm dừng để bạn thao tác trên trang rồi bấm **Tiếp tục (Resume)**.
- **Quét DOM Flow trực tiếp (`Settings → Quét DOM`):** giúp kiểm tra và cập nhật `selectors` ngay trong extension khi Google Flow đổi giao diện.

---

## Cách Build & Cài đặt vào Chrome

1. Cài đặt dependencies và build extension ra thư mục `dist/`:
   ```powershell
   npm install
   npm run build
   ```
2. Mở Google Chrome và truy cập **`chrome://extensions`**.
3. Bật **Chế độ dành cho nhà phát triển (Developer mode)** ở góc trên bên phải.
4. Bấm **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục:
   ```text
   D:\MY_PROJECT\google-extension-automation-video\dist
   ```
5. Ghim biểu tượng **FlowStudio** trên thanh công cụ Chrome và bấm vào biểu tượng để mở **Side Panel**.

## Kiểm thử E2E Extension trên Chrome thật

```powershell
npm run test:e2e
```
Lệnh này sẽ tự khởi chạy Chrome với `--load-extension=dist`, mở Side Panel, chạy giả lập tạo ảnh -> nối frame -> tạo video -> ghép video hoàn chỉnh và kiểm tra `content.js`.
