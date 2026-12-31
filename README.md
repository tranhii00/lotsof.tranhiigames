# 🎮 Đấu Trường Mini — Game Online 2–10 Người trên Cloudflare

👉 **Chơi trực tuyến 24/7 (Miễn phí trên Cloudflare Edge):** https://raymondgame.pages.dev

---

## 🕹️ 17 Trò Chơi Đối Kháng Real-time

Phòng chứa tối đa **12 người**. UNO, Đèn Kéo Quân và Sumo Rớt Đài chơi tới **10 người**, các game khác 2 hoặc 2–4 người; dư ghế thì ngồi xem. Luật bàn đông chỉ bật từ 5 người, bàn 2–4 người giữ nguyên.

### ⚡ Hành động & Thể thao (2–4 người)

1. **🏮 Đèn Kéo Quân (3D):** Chạy đua bên trong lồng đèn khổng lồ, rẽ lên vách là vách thành sàn. 3 loại đèn (vuông, lục giác, bát giác), 4 đôi hài, ô nứt, ô băng, thùng gỗ, quạt gió và 5 món đồ. Hai kiểu: **Đua về đích** hoặc **Ai trụ lâu nhất**. Đường đua sinh ngẫu nhiên từ một con số nên mỗi trận một khác. Từ 5 người: xuất phát trên 3 vách, Sét trúng 2 người ngay phía trước (người cuối bảng đánh được cả người dẫn đầu), Lộn Ngược trúng 1 người, điểm 15 xuống 1; từ 6 người đèn lục giác và bát giác rộng thêm một làn. Chia 2–5 đội, đội lệch người thì điểm được quy đổi.
2. **🏹 Rối Gỗ Bắn Cung:** Rối gỗ khớp nối bắn nhau trên chòi, xích đu, lưng rùa, cọn nước... Trúng đâu đau đó: trúng tay thì tay rũ, trúng chân thì sụm, trúng đầu thì ngã ngửa choáng váng; nằm vẫn bắn được, bấm **Đứng lên** để dậy. Mỗi ván một loại tên đặc biệt ngẫu nhiên, ai cũng như ai. Có gió, nước dâng. Chơi tự do, `2v2` hoặc cả nhóm vượt đợt.
3. **🍦 Kem Băng:** Cây kem đi hái trái cây, bấm một nút để dựng hoặc phá cả hàng băng. 3 kiểu: **Vượt ải** cùng nhau (`4` / `8` ải, 5 loại quái, đồng đội chạm vào để cứu), **Hái & Bắt** (một đội hái, một đội bắt, đổi vai mỗi 60 giây, thiếu người thì máy chơi cùng) và **Tranh trái cây** (3 sân, ai hái nhiều nhất thắng). Luật ở `shared/iceRules.js`, `iceWorld.js`, bản đồ và ải ở `iceLevels.js`.
4. **🎱 Bida (3D / nhìn từ trên):** 4 kiểu chơi: **8 bi**, **Bida Bài** (giữ bài bí mật, bi số mấy rơi thì bỏ lá đó), **9 bi** và **3 băng**. Bi lăn, xoáy, dội băng tính theo vật lý thật; máy chủ tính và chốt mọi cú đánh. Bóp lực, chọn điểm chạm trên bi cái, đường ngắm dài / ngắn / tắt.
5. **⚽ Bóng Đá Đầu To:** Đá bóng nhìn ngang với 2 gôn, đánh đầu, sút và 6 skill (Sút Lửa, Đóng Băng, Khổng Lồ, Dịch Chuyển, Nam Châm, Tường Chắn). Đá `1v1`, `2v1` hoặc `2v2`, thiếu người thì máy đá cùng. Hòa thì đá hiệp phụ với gôn to hơn. 3 sân vận động.
6. **🧊 Sumo Rớt Đài (3D):** Thú tròn húc nhau trên đài trơn trượt, sàn rụng dần từ ngoài vào trong, ai trụ lại cuối cùng ghi điểm. Giữ nút HÚC để tụ lực, bấm THỦ đúng lúc thì người húc bị bật ngược, càng dính đòn càng dễ bay, rớt rồi thì ngồi phao ném tuyết. Có 8 đài, 6 vật phẩm, 6 biến cố từ round 2, cách thắng Giữ vương miện, thêm máy cho đủ 4 / 6 / 8 và kiểu Cổ điển như cũ. Chơi một mình: leo tháp 18 tầng hoặc đấu nhanh với máy. Chơi tới `3` / `5` điểm. Từ 5 người tính điểm hạng 5-3-2-1 cộng 1 điểm mỗi lần húc rớt (hoặc chọn luật thường: trụ cuối +1); đài rộng theo số người: 91 ô, từ 5 người 127 ô, từ 8 người 169 ô. Chia 2–5 đội, húc đồng đội chỉ đẩy nhẹ. Phần 3D (Three.js) chỉ tải khi mở game này.
7. **💣 Đặt Bom:** Đặt bom phá thùng nhặt đồ (thêm bom, lửa xa, chạy nhanh, đá bom, khiên), né lửa chữ thập và nổ dây chuyền. Sau 75 giây đá rơi khép dần sân. 3 bản đồ, chơi tới `3` / `5` điểm.
8. **🚀 Xe Tăng Nảy Đạn:** Bắn đạn nảy tường, vòng bo thu hẹp rồi khép hẳn, chơi tự do hoặc `2v2`.
9. **📦 Chuyển Nhà Náo Loạn (3D):** Cả nhóm cùng dọn hết đồ trong nhà lên xe ba gác trước khi hết giờ. Đồ nhẹ một người bê hoặc ném, đồ nặng hai người khiêng; đập cửa kính làm đường tắt, làm vỡ đồ thì hụt 1 sao. 9 căn nhà, mỗi căn một kiểu quấy phá (mèo, gà, chó, xe giao đá, nước ngập, dây phơi, gió khép cửa, cửa một chiều), được hết giờ 3 lần, chấm tối đa 3 sao và giấu 2 nhiệm vụ mật mỗi căn (`shared/movingGoals.js`). Lời của Sếp Tám Thùng ở `src/utils/movingBoss.js`. Luật và chuyển động ở `shared/movingWorld.js`, bản đồ ở `shared/movingHouses.js`, phần phòng ở `worker/games/movingHouse.js`, đoán trước ở `src/utils/movingPredictor.js`, cảnh 3D ở `src/three/movingScene.js`.

### 🃏 Bài & Cờ vui (2–4 người)

* **Cờ Chặn Tường (3D):** cùng ý tưởng với board game Quoridor. Mỗi lượt đi 1 ô hoặc cắm 1 hàng rào tre dài 2 ô, ai tới bờ bên kia trước là thắng; rào không bao giờ được bịt kín đường (dò đường bằng BFS). Kiểu **Chạy sang bờ kia** hoặc **Giành vương miện** ở giữa, bàn `9×9` / `7×7`, búa phá rào, `2v2`, hiện số bước còn lại, xem lại ván từng nước. Luật ở `shared/wallRules.js`, máy chơi ở `shared/wallBot.js`, cảnh 3D ở `src/three/wallScene.js`, nhạc tự soạn bằng `scripts/make-wall-music.mjs`.
* **Hẻm Lắm Bẫy:** mỗi vòng chọn đồ rồi đặt vào hẻm (chỗ đứng, đồ hỗ trợ, bẫy, búa tháo), sau đó cả nhóm chạy đua tới xe bánh mì. Tới trước được nhiều xu, người khác dính bẫy của mình thì được thêm. 3 màn (Mái tôn, Chợ đêm, Công trường), đích `12` / `20` / `30` xu, chết thì thành hồn ma bay chơi. Luật ở `shared/alleyRules.js` và `shared/alleyRun.js`, trận đấu ở `shared/alleyMatch.js`, máy chơi ở `shared/alleyBot.js`, phần phòng ở `worker/games/trapAlley.js`, nhạc tự soạn bằng `scripts/make-alley-music.mjs`.
* **UNO:** luật thường hoặc No Mercy (168 lá), 2–10 người, chơi tự do hoặc chia 2–5 đội. Từ 7 người (No Mercy từ 8) dùng 2 bộ bài. Bàn từ 5 người chọn được chia 5 lá và ôm quá 20 lá là bị loại, ai vắng 2 lượt thì bàn đánh hộ; từ 6 người lượt ngắn và diễn nhanh hơn.
* **Cờ Cá Ngựa:** bản nhanh 2 ngựa hoặc đủ ngựa, có kiểu nhặt phép, chơi tự do hoặc `2v2`.

### ♟️ Cờ (2 người)

9. **✕◯ Cờ Caro (15×15):** Hỗ trợ luật **chặn kín 2 đầu không tính thắng** (có thể bật/tắt), tùy chỉnh thời gian lượt, luân phiên người đi trước, và chế độ **2 chạm xác nhận** cho điện thoại.
10. **⚫⚪ Cờ Lật Othello (8×8):** Lật quân đối thủ, nhiều quân hơn khi hết nước đi thì thắng.
11. **🦁 Cờ Thú (Đấu Thú Kỳ):** Voi > Sư Tử > Hổ > Báo > Chó > Sói > Mèo > Chuột, riêng Chuột ăn được Voi. Bàn 7×9 có sông, bẫy và hang; Sư Tử và Hổ nhảy qua sông; vào hang đối thủ là thắng. `20` / `30` / `60` giây mỗi lượt. Luật ở `shared/jungleRules.js`, máy chơi ở `shared/jungleAI.js`.

### 🔤 Tiếng Anh (2 người)

12. **🧩 Đua Xếp Câu (Sentence Scramble):** 1.000 câu tiếng Anh chuẩn hóa, đua xếp đúng `5` / `7` / `10` câu trước đối thủ, hỗ trợ phím tắt `Backspace` / `Enter` / `Escape`.
13. **🔗 Nối Từ Tiếng Anh (Word Chain):** Từ điển offline **369.652 từ (DWYL)** chia 26 gói trên Cloudflare Assets, tùy chỉnh `10s/15s/20s`, `3/5 HP` và Chế độ Khó.
14. **🔤 Tạo Từ Tiếng Anh (Make a Word):** Bí mật đặt chữ ĐẦU & CUỐI, thanh đếm ngược Skip 2 vùng, tự gợi ý từ hợp lệ khi kết thúc vòng bỏ qua.

### 🧍 Chơi một mình (phòng vẫn mở, bạn vào lúc nào cũng được)

Bấm **Mở phòng** rồi chọn trong mục **Chơi ngay một mình**. Đang chơi mà có bạn vào hoặc chọn game thì có báo trên màn hình, bấm một cái là qua chơi chung. Mất mạng vẫn chơi tiếp được; có mạng lại thì phòng tự có mã.

* **🔢 2048:** mở trong phòng hoặc thẳng link `/#2048`. Vuốt, kéo chuột, phím mũi tên hoặc `WASD`; tự lưu ván đang chơi và kỷ lục trên máy. Mở trang rồi thì mất mạng vẫn chơi tiếp được. Luật, màu ô và nhịp chuyển động theo [bản gốc của Gabriele Cirulli](https://github.com/gabrielecirulli/2048) (giấy phép MIT), mã viết lại. Luật ở `src/utils/rules2048.js`.
* **🍦 Kem Băng:** link `/#kem`. Vượt 8 ải (nhớ ải đã mở trên máy) hoặc Hái & Bắt 2 đấu 2 với máy. Chạy đúng mã của máy chủ ngay trong trình duyệt (`src/utils/localIce.js`).
* **🏮 Đèn Kéo Quân:** `/#denkeoquan`. Đua 12 đường với 3 máy (khó dần) hoặc chạy vô tận.
* **🦁 Cờ Thú:** `/#cothu`. 8 đối thủ từ Chuột Nhắt tới Voi Thần, 7 bài học ngắn, hoặc 2 người một máy. Có gợi ý, đi lại, tự lưu ván dở.
* **🏹 Rối Gỗ Bắn Cung:** `/#bancung`. Vượt ải, có trùm.
* **🎋 Cờ Chặn Tường:** `/#chantuong`. 8 đối thủ từ dễ tới rất khó (máy nghĩ trong Web Worker), tự bày ván với 1–3 máy hoặc hai người một máy, 4 bài học ngắn, 24 thế **Xây mê cung** (sinh bằng `scripts/make-mazes.mjs`). Tự lưu ván dở.
* **Hẻm Lắm Bẫy:** `/#hem`. Đua với 1–3 máy (hiền hoặc lanh), hoặc 2 người chung bàn phím.
* **📦 Chuyển Nhà Náo Loạn:** `/#chuyennha`. Dọn từng căn lấy sao, lưu trên máy. Chạy đúng mã của máy chủ trong trình duyệt (`src/utils/localMoving.js`).

### ✨ Tính năng phòng chơi Online

* **Intro mở màn** khoảng 8 giây ở lần đầu vào trang (chạm để bắt đầu, chạm nữa để bỏ qua; muốn xem lại thì mở `/#intro`). Vẽ bằng Canvas trong `src/canvas/introScene.js`.
* **Nhạc nền riêng của trang**, tự soạn và tự tạo bằng `node scripts/make-music.mjs` (cần ffmpeg): `nhac-intro.mp3` nối liền vào `nhac-nen.mp3`, bài này lặp không có chỗ ngắt.
* **Chủ phòng** chọn game, mời người khác ra, đưa chủ phòng cho người khác, khóa phòng, xếp đội. Chủ phòng rời đi thì người kế lên thay.
* **Trò chuyện bằng giọng nói:** nút mic và loa ở phòng và trong mọi trận, người xem cũng dùng được. Tiếng đi thẳng giữa các máy (WebRTC, `src/utils/voice.js`), máy chủ chỉ giúp nối; vài mạng chặn kiểu nối này thì không nghe được nhau.
* **Phòng đông (từ 7 người):** tối đa 6 mic mở cùng lúc, người chơi được ưu tiên; người xem bấm giơ tay, chủ phòng cho nói.
* **Kênh Đội:** trận có chia đội thì mic, loa và chat chọn được Đội hoặc Cả phòng (`shared/voiceRules.js`). Tiếng bị cắt ngay trên máy người nói, tin riêng máy chủ chỉ gửi cho đồng đội, xong trận thì tự về Cả phòng. Có tắt tiếng, chỉnh âm lượng từng người, phím M và giữ phím ` để nói.
* **Khách xin game:** bấm vào thẻ game là chủ phòng thấy tên mình trên thẻ đó; chủ phòng bốc thăm được giữa các game được xin, hoặc bốc đại một game. Trận có chia đội thì chủ phòng xáo đội được.
* **Tài khoản mới:** đăng nhập lần đầu thì phải đặt tên và chọn nhân vật rồi mới vào sảnh (có link mời thì vào phòng bạn). Lần sau xem intro rồi vào thẳng sảnh (`HomeScreen.jsx`): tạo phòng, nhập mã, bạn bè đang online, phòng gần đây, mọi game. Khách vẫn ở cửa vào (`FrontDoor.jsx`). Đổi tên, nhân vật trong Hồ sơ.
* **Bạn bè:** chỉ người đã đăng nhập, hai bên cùng đồng ý (bấm vào ghế của người đó trong phòng rồi bấm Kết bạn). Bạn bè chỉ thấy mình đang online, ẩn được. Mời thẳng vào phòng, người nhận thấy dòng báo ở đầu trang, đang trong trận thì báo sau trận.
* **Lên kèo / Hẹn ván sau:** hẹn giờ, game và rủ tối đa 11 bạn, mỗi người bấm Đi hoặc Bận. Trang đang mở nhắc trước 10 phút và lúc tới giờ, người vào trước mở phòng thì cả nhóm được gọi. Trang đóng thì không nhắc được, nên có nút Thêm vào lịch và Gửi Zalo, Mess. Tất cả nằm trong một Durable Object (`worker/FriendsHub.js`), không ghi vào D1.
* **Một màn phòng duy nhất** (`RoomScreen`): ghế ngồi, link mời và chọn game ở cùng một chỗ, một mình hay đủ bạn đều vậy. Chọn game trước rồi gửi link thì bạn tới thẳng game đó.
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

# Soạn lại nhạc Cờ Thú (cần ffmpeg)
node frontend/scripts/make-jungle-music.mjs
```

### Kiến trúc

Toàn bộ mã nguồn nằm trong `frontend/`:

| Thư mục | Nội dung |
| --- | --- |
| `src/` | Giao diện React 18 + Vite 7, CSS Modules, Web Audio API |
| `src/canvas/` | Cảnh 2D, nhân vật và hiệu ứng của Bóng Đá Đầu To, Đặt Bom và Rối Gỗ Bắn Cung (Canvas) |
| `src/three/` | Cảnh 3D của Bida, Sumo Rớt Đài, Đèn Kéo Quân và Cờ Chặn Tường (Three.js) |
| `worker/` | Cloudflare Worker, phòng chơi `GameRoom` và bạn bè, kèo `FriendsHub` (SQLite Durable Object + WebSocket) |
| `worker/games/` | Engine của từng game, chạy phía server |
| `shared/` | Protocol, luật chơi và vật lý dùng chung giữa Worker và Client |
| `public/dict/` | Từ điển tiếng Anh chia theo chữ cái đầu |
| `tests/` | Unit tests |
