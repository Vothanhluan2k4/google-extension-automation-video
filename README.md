# FlowStudio — Tự động hóa tạo ảnh & ghép video với Google Flow

Ứng dụng Web UI cục bộ + Playwright Browser Automation + FFmpeg Video Assembly dành cho **`https://flow.google.com/?pli=1`**.

## Yêu cầu hệ thống
- Node.js v22+
- Google Chrome đã cài trên máy
- `ffmpeg` và `ffprobe` có trong `PATH`

## Cài đặt & Khởi chạy

1. Mở terminal tại `D:\MY_PROJECT\google-extension-automation-video`:
   ```powershell
   npm install
   npm --prefix web install
   ```
2. Chạy ở chế độ phát triển (Backend `:4100` + Web UI `:5173`):
   ```powershell
   npm run dev
   ```
   Sau đó mở trình duyệt vào: `http://localhost:5173`

   Hoặc build bản hoàn chỉnh và chạy trên 1 cổng duy nhất (`http://localhost:4100`):
   ```powershell
   npm run build
   npm start
   ```

## Quy trình sử dụng với Google Flow (`flow.google.com`)

1. Bấm nút **Mở Chrome Flow** trên thanh TopBar để mở cửa sổ Chrome với profile riêng (`data/chrome-profile/`).
2. Đăng nhập tài khoản Google của bạn 1 lần (lần sau tool sẽ tự nhớ phiên đăng nhập).
3. Ở cột bên trái, cấu hình **Tỉ lệ (16:9 / 9:16)**, **Style Bible**, **Ảnh tham chiếu nhân vật**, **Nhạc nền BGM**, và dán kịch bản vào mục **Nhập kịch bản chia nhiều Scene** → bấm **Chia thành các Scene**.
4. Chạy theo quy trình **Review Gate 3 bước**:
   - **Bước 1 — Tạo hàng loạt Ảnh:** sinh ảnh keyframe cho từng scene. Bạn xem trước ngay trên UI và bấm **Tạo lại ảnh** hoặc upload ảnh riêng nếu cần chỉnh.
   - **Bước 2 — Tạo hàng loạt Video:** tự động đẩy prompt + ảnh frame vào Flow để tạo từng clip 8–10s. Với các scene chọn chế độ **Nối frame cuối cảnh trước**, tool tự dùng FFmpeg cắt frame cuối của clip trước đẩy sang cảnh sau.
   - **Bước 3 — Ghép Video hoàn chỉnh:** FFmpeg chuẩn hóa độ phân giải/FPS, ghép toàn bộ clip + chuyển cảnh (`cut`/`fade`/`dissolve`) + trộn nhạc nền + burn-in phụ đề `.srt` thành file `final_video.mp4`.

## Kiểm tra & chỉnh sửa Selector khi Google Flow đổi giao diện

- Bấm biểu tượng **Cài đặt (⚙️)** trên TopBar → **Quét DOM Flow hiện tại** để chụp màn hình và xem toàn bộ `button`, `textarea`, `input` đang hiển thị trên `flow.google.com`.
- Cập nhật trực tiếp file `data/selectors.config.json` ngay trong giao diện Settings mà không cần sửa code.

## Chạy kiểm thử E2E Offline (Mock Simulator + FFmpeg)

```powershell
npm run test:e2e-mock
```
