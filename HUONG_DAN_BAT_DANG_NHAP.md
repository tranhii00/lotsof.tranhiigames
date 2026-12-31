# Bật đăng nhập Google cho raymondgame.pages.dev

Chưa làm các bước này thì web vẫn chạy như cũ, chỉ là không hiện nút "Đăng nhập bằng Google".
Làm một lần, khoảng 10 phút. Bạn tự làm vì cần tài khoản Google của bạn.

## 1. Tạo mã đăng nhập ở Google

1. Mở https://console.cloud.google.com, tạo một project mới, đặt tên gì cũng được (ví dụ `dau-truong-mini`).
2. Tìm **Google Auth Platform** rồi bấm **Get started**:
   - App name: `Đấu Trường Mini`
   - User support email và email liên hệ: chọn email của bạn. Google có thể cho người đăng nhập thấy email hỗ trợ này.
   - Audience: **External**
3. Vào mục **Audience**, bấm **Publish app** để trạng thái là **In production**. Để ở Testing thì người lạ có thể không đăng nhập được.
4. Vào mục **Clients**, bấm **Create client**:
   - Application type: **Web application**
   - Authorized redirect URIs, thêm đúng dòng này, sai một chữ là không chạy:

   ```
   https://raymondgame.pages.dev/api/account/google/callback
   ```

5. Google hiện **Client ID** và **Client secret**. Giữ cửa sổ đó để dán ở bước 2.
   Không gửi secret cho ai, không dán vào chat, không lưu vào thư mục code.

Không cần thêm scope nào: game chỉ dùng `openid`, không lấy tên hay email.

## 2. Đưa game lên web một lần

Lần này tạo luôn cơ sở dữ liệu `raymondgame`, riêng với Vault và Checklist.

```powershell
cd "D:\ANTIGRAVITY\GAMES\frontend"
```

```powershell
npm run deploy:all
```

## 3. Cất hai mã vào Cloudflare

Mỗi lệnh sẽ hỏi, bạn dán giá trị vào rồi Enter. Chữ dán vào không hiện ra là bình thường.

```powershell
npx wrangler secret put GOOGLE_CLIENT_ID --name tranhiigame
```

```powershell
npx wrangler secret put GOOGLE_CLIENT_SECRET --name tranhiigame
```

Tải lại trang là nút "Đăng nhập bằng Google" hiện ra dưới ô mã phòng, không phải đưa lên web lần nữa.

## Tắt nhanh khi có chuyện

Nút biến mất, game vẫn chơi bình thường, dữ liệu vẫn còn:

```powershell
npx wrangler secret put ACCOUNTS_OFF --name tranhiigame
```

(nhập `1`). Bật lại:

```powershell
npx wrangler secret delete ACCOUNTS_OFF --name tranhiigame
```

## Trang quản lý của chủ trang

Gõ mã phòng `00` ở ô mã phòng. Ai cũng gõ được, nhưng máy chủ chỉ đưa dữ liệu cho tài khoản có mã nằm trong `ADMIN_PUBS`.

1. Đăng nhập bằng tài khoản của bạn, gõ `00`, bấm **Chép mã**.
2. Chạy lệnh này rồi dán mã vào. Nhiều người quản lý thì cách nhau bằng dấu phẩy.

```powershell
npx wrangler secret put ADMIN_PUBS --name tranhiigame
```

Lịch sử vào ra giữ 30 ngày, chỉ của người đăng nhập. Ở máy chạy thử thì tài khoản thử tên `quanly` là chủ trang.

## Lưu ý

- Chỉ đăng nhập được ở `raymondgame.pages.dev`. Địa chỉ `tranhiigame...workers.dev` không có nút này.
- Đổi Client secret ở Google thì chạy lại lệnh thứ hai ở bước 3. Không ai bị đăng xuất.
- Gói miễn phí của Cloudflare cho ghi 100.000 dòng mỗi ngày, tính chung với Vault và Checklist. Game tự ngừng lưu ở khoảng 40.000 dòng và lưu bù hôm sau.
