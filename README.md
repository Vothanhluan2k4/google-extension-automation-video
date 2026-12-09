<p align="center">
  <img src="public/icons/logo.svg" width="84" height="84" alt="FlowStudio Logo" />
</p>

# FlowStudio — Chrome Extension Tự động hóa Video trên Google Flow

Tiện ích mở rộng **Google Chrome Extension (Manifest V3 — Side Panel)** giúp bạn tự động hóa tạo hàng loạt ảnh, tạo nhiều clip video có giọng đọc Tiếng Việt và ghép thành một video **`.mp4`** hoàn chỉnh trực tiếp trên **`https://flow.google.com/?pli=1`** mà **không cần deploy hay chạy backend server riêng**.

---

## Giao diện Extension (Side Panel)

| Kịch bản & Gemini AI | Storyboard (Ảnh & Video từng cảnh) | Xuất Video `.mp4` & Nhật ký |
| :---: | :---: | :---: |
| <img src="docs/screenshots/script-tab.png" width="260" alt="Tab Kịch bản & Gemini AI" /> | <img src="docs/screenshots/storyboard-tab.png" width="260" alt="Tab Storyboard 3 cảnh" /> | <img src="docs/screenshots/export-tab.png" width="260" alt="Tab Xuất Video MP4" /> |

---

## Tính năng chính

- **Chạy 100% cục bộ trong Chrome Side Panel:** mở song song với tab `flow.google.com` đang đăng nhập sẵn tài khoản Google của bạn, không cần server ngoài.
- **Đề xuất cảnh tự động bằng Gemini AI:**
  - Nhập **Gemini API Key** (lấy tại `aistudio.google.com/apikey`, chỉ lưu cục bộ trên Chrome).
  - Hỗ trợ mặc định **`gemini-3.5-flash-lite`**, có nút **Tải DS model** theo key thật và tự động thử lại / chuyển model dự phòng khi gặp lỗi `404` hoặc `503`.
  - Chỉ cần nhập **Chủ đề / Ý tưởng video**, Gemini tự sinh *Style Bible* (đồng bộ nhân vật/ánh sáng), prompt ảnh, prompt video và lời thoại Tiếng Việt.
  - **Tự động chèn giọng đọc Tiếng Việt vào Prompt Video:** chọn sẵn 5 chế độ (*Nữ Việt Nam ấm áp*, *Nam Việt Nam trầm ấm*, *Hoạt hình vui tươi*, *Nhân vật tự thoại lip-sync*, hoặc *Không chèn giọng đọc*) để Google Flow (Veo / Omni) tạo video có luôn giọng đọc Tiếng Việt.
- **Chạy Tự Động Trọn Bộ 1 nút bấm (`Tự Động Chạy Trọn Bộ`):**
  - Tự động điền prompt, gửi lệnh bằng click DOM + cơ chế fallback click/Enter cấp trình duyệt (`chrome.debugger`).
  - Tự động bấm **`Luôn phê duyệt trong dự án`** (hoặc **`Phê duyệt`**) khi Google Flow hỏi xác nhận tín dụng.
  - Tự động mở thẻ video hoàn thành trong hộp thoại Flow, tải clip về qua quyền extension (không bị lỗi CORS) và chuyển tiếp sang cảnh tiếp theo.
- **Quy trình Review Gate 3 bước (tùy chọn duyệt tay từng bước):**
  1. **1. Tạo Ảnh:** tạo keyframe trước cho toàn bộ cảnh, xem và chỉnh/upload lại từng ảnh nếu chưa ưng.
  2. **2. Tạo Video:** hỗ trợ chế độ **Ảnh → Video từng cảnh** hoặc **Nối frame cuối cảnh trước (`chain_last_frame`)** để nối dài liền mạch vượt giới hạn ~8–10s.
  3. **3. Ghép Video (`.mp4`):** ghép toàn bộ clip + chuyển cảnh (`cut`, `fade`, `dissolve`) + nhạc nền BGM + phụ đề Tiếng Việt bằng **WebCodecs + `mp4-muxer`** (ưu tiên H.264/AAC, `fastStart: 'in-memory'`) trực tiếp trên trình duyệt và tải xuống file **`.mp4`**.
- **Nhập kịch bản thủ công (nội bộ, không tốn API):** hỗ trợ dán kịch bản dạng `Cảnh 1: ... Thoại: ...`, JSON hoặc CSV để tách nhanh thành các scene.
- **Tạm dừng / Tiếp tục an toàn:** bỏ qua badge reCAPTCHA ẩn chạy nền của Flow, nhưng nếu có trang đăng nhập Google hoặc hộp thoại CAPTCHA hiển thị thật, extension tự tạm dừng để bạn thao tác rồi bấm **Tiếp tục (Resume)**.
- **Quét DOM Flow trực tiếp (`Cài đặt → Quét DOM`):** kiểm tra và chỉnh `selectors` ngay trong extension nếu Google Flow đổi giao diện.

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

> **Lưu ý khi sử dụng:** Không cần deploy hay mở terminal hằng ngày — chỉ cần giữ nguyên thư mục `dist/` trên máy và bật sẵn extension. Sau mỗi lần chạy lại `npm run build`, vào `chrome://extensions` bấm **Tải lại (↻ Reload)** rồi bấm **`F5`** trên tab `flow.google.com`.

---

## Hướng dẫn sử dụng nhanh

1. Mở **`https://flow.google.com/?pli=1`** và đăng nhập tài khoản Google của bạn.
2. Mở Side Panel **FlowStudio** → chọn **Tỉ lệ khung hình** (`9:16 Dọc` hoặc `16:9 Ngang`) và **FPS** (`24` hoặc `30`).
3. Dán **Gemini API Key** (ngay trong tab **Kịch bản** hoặc tab **Cài đặt**).
4. Nhập **Chủ đề / Ý tưởng**, chọn **Số cảnh**, **Kiểu tạo**, **Giọng đọc Tiếng Việt** → bấm **`Đề xuất cảnh bằng Gemini`**.
5. Xem nhanh danh sách cảnh trong tab **Storyboard** → bấm **`Tự Động Chạy Trọn Bộ (Ảnh → Video → Ghép)`**.
6. Khi hoàn tất, sang tab **Xuất Video** và bấm **`Tải về (.mp4)`**.

---

## Vị trí lưu dữ liệu & video

- **Dự án, ảnh keyframe, clip đang làm trong Side Panel:** lưu cục bộ trong **IndexedDB (`flowstudio-ext-db`)** của Chrome; API Key và cấu hình lưu trong **`chrome.storage.local`**.
- **Video `.mp4` sau khi bấm `Tải về (.mp4)`:** lưu thẳng vào thư mục **Downloads** mặc định của Chrome (thường là `C:\Users\<User>\Downloads\`).

---

## Kiểm thử E2E Extension trên Chrome thật

```powershell
npm run test:e2e
```

Lệnh này tự khởi chạy Chromium với `--load-extension=dist`, kiểm tra `manifest.json` & IIFE `dist/content.js`, lưu Gemini API Key, mô phỏng phục hồi lỗi `503`, kiểm tra chèn giọng đọc Tiếng Việt vào prompt, chạy 1-click **Tự Động Chạy Trọn Bộ** xuất file **`.mp4`** hợp lệ (`1280x720`), và kiểm thử `content.js` (không bấm nhầm thẻ gợi ý, click nút `→` qua `BG_TRUSTED_CLICK`, tự động bấm `Luôn phê duyệt trong dự án`, tự mở thẻ video, và phân biệt CAPTCHA ẩn với CAPTCHA hiển thị thật).
