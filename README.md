# 🎮 Đấu Trường Mini — Game Online 2–4 Người trên Cloudflare

👉 **Chơi trực tuyến 24/7 (Miễn phí trên Cloudflare Edge):** https://raymondgame.pages.dev

---

## 🕹️ 11 Trò Chơi Đối Kháng Real-time

### ⚡ Hành động & Thể thao (2–4 người)

1. **🎱 Bida (3D / nhìn từ trên):** 4 kiểu chơi: **8 bi**, **Bida Bài** (giữ bài bí mật, bi số mấy rơi thì bỏ lá đó), **9 bi** và **3 băng**. Bi lăn, xoáy, dội băng tính theo vật lý thật; máy chủ tính và chốt mọi cú đánh. Bóp lực, chọn điểm chạm trên bi cái, đường ngắm dài / ngắn / tắt.
2. **⚽ Bóng Đá Đầu To:** Đá bóng nhìn ngang với 2 gôn, đánh đầu, sút và 6 skill (Sút Lửa, Đóng Băng, Khổng Lồ, Dịch Chuyển, Nam Châm, Tường Chắn). Đá `1v1`, `2v1` hoặc `2v2`, thiếu người thì máy đá cùng. Hòa thì đá hiệp phụ với gôn to hơn. 3 sân vận động.
3. **🧊 Sumo Rớt Đài (3D):** Thú tròn húc nhau trên đài băng trơn trượt, sàn rụng dần từ ngoài vào trong, ai trụ lại cuối cùng ghi điểm. Chơi tới `3` / `5` điểm. Phần 3D (Three.js) chỉ tải khi mở game này.
4. **💣 Đặt Bom:** Đặt bom phá thùng nhặt đồ (thêm bom, lửa xa, chạy nhanh, đá bom, khiên), né lửa chữ thập và nổ dây chuyền. Sau 75 giây đá rơi khép dần sân. 3 bản đồ, chơi tới `3` / `5` điểm.
5. **🚀 Xe Tăng Nảy Đạn:** Bắn đạn nảy tường, vòng bo thu hẹp rồi khép hẳn, chơi tự do hoặc `2v2`.
6. **🍦 Kem Băng:** Cây kem đi hái trái cây, bấm một nút để dựng hoặc phá cả hàng băng. 3 kiểu: **Vượt ải** cùng nhau (`4` / `8` ải, 5 loại quái, đồng đội chạm vào để cứu), **Hái & Bắt** (một đội hái, một đội bắt, đổi vai mỗi 60 giây, thiếu người thì máy chơi cùng) và **Tranh trái cây** (3 sân, ai hái nhiều nhất thắng). Luật ở `shared/iceRules.js`, `iceWorld.js`, bản đồ và ải ở `iceLevels.js`.

### ♟️ Cờ (2 người)

7. **✕◯ Cờ Caro (15×15):** Hỗ trợ luật **chặn kín 2 đầu không tính thắng** (có thể bật/tắt), tùy chỉnh thời gian lượt, luân phiên người đi trước, và chế độ **2 chạm xác nhận** cho điện thoại.
8. **⚫⚪ Cờ Lật Othello (8×8):** Lật quân đối thủ, nhiều quân hơn khi hết nước đi thì thắng.

### 🔤 Tiếng Anh (2 người)

9. **🧩 Đua Xếp Câu (Sentence Scramble):** 1.000 câu tiếng Anh chuẩn hóa, đua xếp đúng `5` / `7` / `10` câu trước đối thủ, hỗ trợ phím tắt `Backspace` / `Enter` / `Escape`.
10. **🔗 Nối Từ Tiếng Anh (Word Chain):** Từ điển offline **369.652 từ (DWYL)** chia 26 gói trên Cloudflare Assets, tùy chỉnh `10s/15s/20s`, `3/5 HP` và Chế độ Khó.
11. **🔤 Tạo Từ Tiếng Anh (Make a Word):** Bí mật đặt chữ ĐẦU & CUỐI, thanh đếm ngược Skip 2 vùng, tự gợi ý từ hợp lệ khi kết thúc vòng bỏ qua.

### 🧍 Chơi một mình (không cần phòng)

* **🔢 2048:** mở từ mục **Chơi một mình** ở trang chủ hoặc thẳng link `/#2048`. Vuốt, kéo chuột, phím mũi tên hoặc `WASD`; tự lưu ván đang chơi và kỷ lục trên máy. Mở trang rồi thì mất mạng vẫn chơi tiếp được. Luật, màu ô và nhịp chuyển động theo [bản gốc của Gabriele Cirulli](https://github.com/gabrielecirulli/2048) (giấy phép MIT), mã viết lại. Luật ở `src/utils/rules2048.js`.
* **🍦 Kem Băng:** link `/#kem`. Vượt 8 ải (nhớ ải đã mở trên máy) hoặc Hái & Bắt 2 đấu 2 với máy. Chạy đúng mã của máy chủ ngay trong trình duyệt (`src/utils/localIce.js`).

### ✨ Tính năng phòng chơi Online

* **Tự động kết nối lại (Reconnect 25s):** Bấm F5 hoặc rớt mạng ngắn sẽ tự khôi phục đúng trạng thái ván đấu đang chơi.
* **Mời bạn bè siêu nhanh:** Copy Mã phòng / Copy Link / Chia sẻ nhanh / Quét mã QR.
* **Nhớ tên và nhân vật** trên từng máy; trong một phòng không ai bị trùng nhân vật.
* **Chat + Biểu cảm nhanh (`😂 🔥 👏 😱 💀 ❤️`)** có mặt ở Sảnh chờ và mọi trò chơi.
* **Tỉ số phiên chơi** cộng dồn qua nhiều ván & nút **Đầu hàng** không đóng phòng.
* **Chơi được trên điện thoại:** các game hành động có joystick và nút bấm cảm ứng.

---

## 🛠️ Phát triển & Deploy (Cloudflare Workers + Durable Objects)

Cần Node.js 22 trở lên. Chạy tại thư mục gốc của dự án:

```powershell
# Cài thư viện (lần đầu)
npm install --prefix frontend

# Chạy local với Cloudflare Workers & Durable Objects
npm run dev

# Chạy bộ Unit Tests (Vitest)
npm test

# Build & Deploy lên Cloudflare Workers + Pages (Gói Free)
npm run deploy

# Vẽ lại hình thẻ game, ảnh link mời và biểu tượng (cần Playwright, chạy khi npm run dev đang mở)
node frontend/scripts/make-covers.mjs
```

### Kiến trúc

Toàn bộ mã nguồn nằm trong `frontend/`:

| Thư mục | Nội dung |
| --- | --- |
| `src/` | Giao diện React 18 + Vite 7, CSS Modules, Web Audio API |
| `src/canvas/` | Cảnh 2D, nhân vật và hiệu ứng của Bóng Đá Đầu To và Đặt Bom (Canvas) |
| `src/three/` | Cảnh 3D của Bida và Sumo Rớt Đài (Three.js) |
| `worker/` | Cloudflare Worker, phòng chơi `GameRoom` (SQLite Durable Object + WebSocket) |
| `worker/games/` | Engine của từng game, chạy phía server |
| `shared/` | Protocol, luật chơi và vật lý dùng chung giữa Worker và Client |
| `public/dict/` | Từ điển tiếng Anh chia theo chữ cái đầu |
| `tests/` | Unit tests |
