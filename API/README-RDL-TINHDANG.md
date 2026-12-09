# Camera — API + giao diện web

Đọc danh sách camera từ bảng `dbo.SWSCamera` (database `Camera`) và phát trực tiếp trên trình duyệt.

## Cấu trúc thư mục

```
CAMERA/
├─ API/                              Backend Node.js (thư mục này)
│  ├─ server.js                      Điểm khởi động: HTTP + WebSocket
│  ├─ src/
│  │  ├─ app.js                      Ghép Express app (middleware, routes, file tĩnh APS)
│  │  ├─ config/index.js             Cấu hình: cổng, database, RTSP, đăng nhập
│  │  ├─ docs/openapi.js             Đặc tả Swagger / OpenAPI
│  │  ├─ db/index.js                 Kết nối SQL Server (dùng chung)
│  │  ├─ services/
│  │  │  ├─ auth.service.js          Đăng nhập bằng dbo.SystemUsers, phiên cookie
│  │  │  ├─ camera.service.js        Đọc / thêm / sửa / xoá dbo.SWSCamera
│  │  │  └─ stream.service.js        ffmpeg RTSP -> JPEG, ảnh chụp nhanh
│  │  ├─ middlewares/             auth (bắt buộc đăng nhập), role (quyền cài đặt)
│  │  ├─ validators/              Kiểm tra dữ liệu camera
│  │  ├─ routes/
│  │  │  ├─ auth.routes.js           POST /api/login, POST /api/logout, GET /api/me
│  │  │  ├─ camera.routes.js         GET /api/cameras, GET /api/cameras/:id/snapshot.jpg
│  │  │  └─ setup.routes.js          /api/setup/* — cài đặt camera
│  │  └─ ws/stream.ws.js             WebSocket /ws/stream?id=<IdRow>&q=sub|main
│  ├─ scripts/                       service.ps1 + run-server.bat (chạy nền)
│  ├─ logs/                          server.log
│  ├─ client-setup/                  add-hosts.bat / remove-hosts.bat (chạy trên máy xem)
│  └─ *.bat                          start / install-autostart / uninstall-autostart / open-firewall
└─ APS/                              Giao diện web (file tĩnh, do API phục vụ)
   ├─ index.html, login.html, setup.html
   ├─ css/style.css
   └─ js/app.js, js/setup.js
```

API phục vụ luôn thư mục `APS` trên cùng cổng, nên cookie đăng nhập và WebSocket không cần CORS.
Đổi vị trí thư mục giao diện bằng biến môi trường `WEB_ROOT`.

## Chạy

```
cd API
npm install      # lần đầu
npm start        # hoặc nhấp đúp start.bat
```

Mở http://localhost (máy khác trong mạng LAN: http://cameraias.com hoặc http://<IP-máy-chủ>). Server chạy cổng 80.

## Tài liệu API (Swagger)

- Swagger UI: http://cameraias.com/api-docs — xem không cần đăng nhập.
- Đặc tả OpenAPI (JSON): http://cameraias.com/api-docs.json — nhập vào Postman được.
- Gọi thử: mở `POST /api/login` → **Try it out** → nhập tài khoản phần mềm cân → **Execute**.
  Đăng nhập thành công thì Swagger **tự Authorize** (giữ cả khi tải lại trang) — các API khác gọi được ngay.
  Chưa đăng nhập thì mọi API trả **401 "Chưa đăng nhập"**.
- Postman / chương trình khác: lấy `token` từ kết quả `POST /api/login`, gửi header
  `Authorization: Bearer <token>` (token hết hạn sau 12 giờ). Trang web vẫn dùng cookie `cam_session`.
- Đặc tả nằm ở `src/docs/openapi.js` — thêm route mới thì cập nhật file này.

## Cách hoạt động

Camera phát RTSP/H.265 mà trình duyệt không phát được trực tiếp, nên server dùng ffmpeg (gói `ffmpeg-static`)
chuyển sang ảnh JPEG và đẩy qua WebSocket. Mỗi camera chỉ chạy một tiến trình ffmpeg dùng chung cho mọi người xem,
tự dừng 5 giây sau khi không còn ai xem.

- Lưới xem dùng luồng phụ `/Streaming/Channels/102` (640×360).
- Nhấp đúp hoặc nút HD dùng luồng chính `/Streaming/Channels/101` (thu nhỏ về 1280px).
- Mật khẩu camera chỉ nằm ở server, không gửi xuống trình duyệt.
- "Tải lại danh sách" đọc lại database: camera đổi IP/tài khoản thì kết nối lại, bị xoá/tắt thì dừng luồng.

## Cấu hình

Sửa `src/config/index.js` hoặc đặt biến môi trường: `PORT`, `WEB_ROOT`, `DB_SERVER`, `DB_PORT`, `DB_USER`,
`DB_PASSWORD`, `DB_NAME`, `RTSP_MAIN_PATH`, `RTSP_SUB_PATH`.

SQL Server được kết nối qua cổng 1433 thay vì tên instance `SQLEXPRESS`, vì dịch vụ SQL Server Browser không chạy.

## Đăng nhập

Dùng tài khoản trong bảng `dbo.SystemUsers` (cột `UserName`, `Pass` = MD5 hex của mật khẩu).
Chỉ tài khoản có `IsUsed = 1` được đăng nhập.

- Phiên đăng nhập 12 giờ; sai 5 lần thì khoá IP đó 5 phút.
- Tắt tài khoản (`IsUsed ≠ 1`) hoặc đổi mật khẩu trong database → các phiên đang mở bị đăng xuất trong vòng 1 phút.

## Chạy làm server trong mạng LAN

1. `open-firewall.bat` — chạy 1 lần (tự xin quyền admin): mở cổng 80 cho dải IP nội bộ
   10.x / 172.16–31.x / 192.168.x.
2. `install-autostart.bat` — server chạy ẩn ngay và tự chạy lại mỗi khi đăng nhập Windows,
   tự khởi động lại nếu bị lỗi. Log ở `logs\server.log`.
3. `uninstall-autostart.bat` — bỏ tự chạy và dừng server.

Kiểm tra trạng thái / địa chỉ truy cập:
`powershell -ExecutionPolicy Bypass -File scripts\service.ps1 -Action status`

Lưu ý: server chỉ chạy khi tài khoản Windows này đang đăng nhập (máy không được Sleep).

## HTTPS trong mạng LAN

Để mở giao diện bằng `https://cameraias.com` trong mạng LAN:

1. Trên máy chủ, chạy `powershell -ExecutionPolicy Bypass -File scripts\setup-https.ps1` và chấp nhận yêu cầu Administrator. Script tạo chứng chỉ tự ký cho `cameraias.com`, thêm chứng chỉ tin cậy cho tài khoản hiện tại, cập nhật hosts của máy chủ và chỉ mở cổng 443 cho mạng nội bộ.
2. Khởi động lại server bằng `powershell -ExecutionPolicy Bypass -File scripts\service.ps1 -Action stop` rồi `... -Action start`. HTTP trên cổng 80 vẫn hoạt động; HTTPS dùng cổng 443.
3. Sao chép `client-setup\cameraias.cer` cùng thư mục `client-setup` sang các máy xem, rồi chạy `client-setup\add-hosts.bat` với quyền Administrator trên từng máy. Chứng chỉ tự ký cần được cài tin cậy trên từng máy xem.

Chứng chỉ tự ký chỉ phù hợp với mạng nội bộ; không dùng để cung cấp website HTTPS công khai trên Internet.

## Xem trên điện thoại / máy tính bảng

Giao diện tự đổi theo kích thước màn hình:

| Thiết bị | Bố cục mặc định |
|---|---|
| Máy tính (≥ 1024px) | Danh sách camera bên trái, lưới 1/4/9/16 ô (tự chọn theo số camera) |
| Máy tính bảng (600–1023px) | Danh sách camera trong menu ☰; ≤ 4 camera: lưới 4 ô, nhiều hơn: **Danh sách** 2 cột |
| Điện thoại (< 600px) | **Danh sách** cuộn dọc 1 cột (xoay ngang: 2 cột); các mục góc phải gom vào menu ⋮ |

- Nút **Danh sách** (≡) trên thanh công cụ dùng được ở mọi thiết bị. Ở chế độ này chỉ camera đang hiện trên màn hình
  mới phát — tiết kiệm 3G/4G và pin; cuộn tới camera nào thì camera đó tự phát.
- Màn hình cảm ứng: chạm vào camera (chế độ danh sách) hoặc chạm 2 lần (chế độ lưới) để xem lớn bằng HD;
  điện thoại xoay ngang khi đang xem lớn thì ẩn thanh trên/dưới để hình chiếm toàn màn hình. Nút ⛶ trên khung hình
  để phóng to / thu nhỏ.
- iPhone/Android: "Thêm vào màn hình chính" để mở như ứng dụng (có biểu tượng riêng — `APS/manifest.webmanifest`, `APS/icons/`).
- Trang cài đặt trên điện thoại: bảng chuyển thành thẻ, form mở toàn màn hình.

## Cài đặt camera (setup.html)

Trang http://cameraias.com/setup.html — link **"Cài đặt camera"** trên thanh trên cùng, chỉ hiện với nhóm được phép
(mặc định `GROUPADMIN`; đổi bằng biến `SETUP_GROUPS`, ví dụ `GROUPADMIN,KSNB`). Nhóm khác gọi API sẽ nhận 403.

- Danh sách camera: tìm kiếm, lọc theo vị trí / trạng thái, nút **Kiểm tra** từng camera (hiện ảnh chụp).
- **Thêm**: `Id` tự cấp = Id lớn nhất + 1. **Sửa**: không đổi được `Id` (khoá chính phần mềm cân dùng);
  để trống mật khẩu = giữ mật khẩu cũ. **Xoá**: xoá hẳn — muốn ẩn thì bỏ chọn "Đang hoạt động" (Status = 0).
- **Kiểm tra kết nối** ngay trên form trước khi lưu: báo rõ sai IP / sai mật khẩu / sai đường dẫn RTSP.
- Ghi `AddWho` / `EditWho` = người đăng nhập. Không cho 2 camera trùng IP.
- Lưu xong, trang xem camera và các luồng đang phát cập nhật ngay.
- Mật khẩu camera không bao giờ gửi xuống trình duyệt.

## Tên miền cameraias.com

Trang xem camera dùng tên `http://cameraias.com` trong mạng LAN (tên này chỉ có hiệu lực nội bộ,
không đăng ký trên Internet). Mỗi máy muốn vào bằng tên này cần chạy **một lần**:

- `client-setup\add-hosts.bat` — tự xin quyền admin, thêm `172.16.27.19 cameraias.com` (và `www.`) vào file hosts.
  Chạy lại nhiều lần không bị trùng.
- `client-setup\remove-hosts.bat` — gỡ ra.

Lần đầu nên gõ đầy đủ `http://cameraias.com` để trình duyệt không tự chuyển sang https.

**IP máy chủ phải cố định.** Máy chủ đang nhận IP 172.16.27.19 qua DHCP — nếu IP đổi, các máy xem sẽ không vào được.
Nhờ IT đặt DHCP reservation (giữ IP theo địa chỉ MAC) cho máy này. Nếu IP đã đổi: sửa `SERVER_IP`
ở đầu `add-hosts.bat` rồi chạy lại trên các máy xem.
