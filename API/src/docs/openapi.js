// Đặc tả OpenAPI 3 cho Swagger UI (/api-docs)
const config = require('../config');

const errorResponse = (description) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

const jsonRes = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const jsonBody = (ref) => ({ required: true, content: { 'application/json': { schema: { $ref: ref } } } });
const forbidden = () => errorResponse('Không có quyền cài đặt camera');
const invalid = (description = 'Dữ liệu chưa hợp lệ') =>
  jsonRes(description, { $ref: '#/components/schemas/ValidationError' });

function setupPaths() {
  const tags = ['Cài đặt camera'];
  const common = { 401: errorResponse('Chưa đăng nhập'), 403: forbidden() };
  const idParam = [{ $ref: '#/components/parameters/CameraId' }];
  return {
    '/api/setup/options': {
      get: {
        tags,
        summary: 'Danh mục loại camera / vị trí',
        responses: { 200: jsonRes('Danh mục', { $ref: '#/components/schemas/SetupOptions' }), ...common },
      },
    },
    '/api/setup/cameras': {
      get: {
        tags,
        summary: 'Danh sách camera (đầy đủ, không có mật khẩu)',
        responses: {
          200: jsonRes('Danh sách', { type: 'array', items: { $ref: '#/components/schemas/SetupCamera' } }),
          ...common,
        },
      },
      post: {
        tags,
        summary: 'Thêm camera',
        description: '`Id` được cấp tự động (Id lớn nhất + 1). Ghi `AddWho`/`EditWho` = người đăng nhập.',
        requestBody: jsonBody('#/components/schemas/CameraInput'),
        responses: {
          201: jsonRes('Đã thêm', { $ref: '#/components/schemas/SetupCamera' }),
          400: invalid(),
          409: invalid('IP đã dùng cho camera khác'),
          ...common,
        },
      },
    },
    '/api/setup/cameras/{id}': {
      put: {
        tags,
        summary: 'Sửa camera',
        description:
          'Không đổi được `Id` (khoá chính phần mềm cân dùng). `password` rỗng = giữ mật khẩu cũ. ' +
          'Các luồng đang xem tự kết nối lại nếu IP / tài khoản thay đổi.',
        parameters: idParam,
        requestBody: jsonBody('#/components/schemas/CameraInput'),
        responses: {
          200: jsonRes('Đã lưu', { $ref: '#/components/schemas/SetupCamera' }),
          400: invalid(),
          404: errorResponse('Không tìm thấy camera'),
          409: invalid('IP đã dùng cho camera khác'),
          ...common,
        },
      },
      delete: {
        tags,
        summary: 'Xoá camera',
        description: 'Xoá hẳn khỏi dbo.SWSCamera. Muốn ẩn thì sửa `active=false`.',
        parameters: idParam,
        responses: {
          200: jsonRes('Đã xoá', { $ref: '#/components/schemas/Ok' }),
          404: errorResponse('Không tìm thấy camera'),
          ...common,
        },
      },
    },
    '/api/setup/cameras/test': {
      post: {
        tags,
        summary: 'Kiểm tra kết nối (thông tin chưa lưu)',
        description:
          'Thử mở RTSP và chụp 1 ảnh. Có `id` và bỏ trống `password` thì dùng mật khẩu đang lưu của camera đó.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['ip'],
                properties: {
                  id: { type: 'string', description: 'IdRow (tuỳ chọn)' },
                  ip: { type: 'string', example: '172.16.23.50' },
                  port: { type: 'integer', example: 554 },
                  username: { type: 'string', example: 'admin' },
                  password: { type: 'string', format: 'password' },
                },
              },
            },
          },
        },
        responses: {
          200: jsonRes('Kết quả (ok=false kèm error nếu không kết nối được)', {
            $ref: '#/components/schemas/TestResult',
          }),
          400: invalid(),
          ...common,
        },
      },
    },
    '/api/setup/cameras/{id}/test': {
      post: {
        tags,
        summary: 'Kiểm tra kết nối camera đã lưu',
        parameters: idParam,
        responses: {
          200: jsonRes('Kết quả', { $ref: '#/components/schemas/TestResult' }),
          404: errorResponse('Không tìm thấy camera'),
          ...common,
        },
      },
    },
  };
}

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'Camera API',
    version: require('../../package.json').version,
    description: [
      'API xem camera trạm cân. Dữ liệu camera lấy từ `dbo.SWSCamera`, tài khoản từ `dbo.SystemUsers`.',
      '',
      '### Cách dùng',
      '1. Mở **POST /api/login** → **Try it out** → nhập `username` / `password` (tài khoản phần mềm cân) → **Execute**.',
      '2. Đăng nhập thành công thì trang này **tự Authorize** (ổ khoá chuyển sang đóng) — các API khác gọi được ngay.',
      '3. Gọi từ Postman / chương trình khác: lấy `token` trong kết quả đăng nhập, gửi header',
      '   `Authorization: Bearer <token>` (hoặc dán token vào nút **Authorize → bearerAuth**).',
      '',
      'Nếu gặp **401 "Chưa đăng nhập"**: chưa làm bước 1, hoặc phiên đã hết hạn (12 giờ).',
      '',
      '**Xem video (WebSocket, không hiển thị được trong Swagger):**',
      '`ws://<máy-chủ>' + (config.port === 80 ? '' : ':' + config.port) + '/ws/stream?id=<id camera>&q=sub|main` — cần cookie đăng nhập.',
      '',
      '- Tin nhắn nhị phân: một khung hình JPEG.',
      '- Tin nhắn văn bản: `{"type":"status","state":"connecting|live|error","message":"..."}`.',
      '- Mã đóng `4401`: chưa đăng nhập / hết phiên; `4000`: camera bị xoá hoặc tắt trong database.',
      '- `q=sub`: luồng phụ 640px ~10 fps; `q=main`: luồng chính 1280px ~12 fps.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'Máy chủ hiện tại' }],
  tags: [
    { name: 'Đăng nhập', description: 'Phiên đăng nhập bằng tài khoản dbo.SystemUsers' },
    { name: 'Camera', description: 'Danh sách camera và ảnh chụp nhanh' },
    {
      name: 'Cài đặt camera',
      description: 'Thêm / sửa / xoá dbo.SWSCamera. Chỉ nhóm ' + config.setup.adminGroups.join(', ') + ' (khác: 403).',
    },
  ],
  // Một trong hai: header Bearer hoặc cookie
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  paths: {
    '/api/login': {
      post: {
        tags: ['Đăng nhập'],
        summary: 'Đăng nhập',
        description:
          'Kiểm tra `UserName` / mật khẩu (MD5) trong `dbo.SystemUsers`, chỉ tài khoản `IsUsed = 1`. ' +
          'Thành công thì trả về `token` (dùng cho header `Authorization: Bearer`) và đặt cookie `cam_session` ' +
          '(HttpOnly, 12 giờ). Sai 5 lần liên tiếp thì khoá IP 5 phút.',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['username', 'password'],
                properties: {
                  username: { type: 'string', example: 'Admin' },
                  password: { type: 'string', format: 'password', example: 'nhập mật khẩu' },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Đăng nhập thành công',
            headers: {
              'Set-Cookie': { description: 'cam_session=...; HttpOnly; SameSite=Lax', schema: { type: 'string' } },
            },
            content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginResult' } } },
          },
          401: errorResponse('Sai tài khoản/mật khẩu, tài khoản bị khoá, hoặc IP đang bị khoá tạm'),
          500: errorResponse('Không kết nối được database'),
        },
      },
    },
    '/api/logout': {
      post: {
        tags: ['Đăng nhập'],
        summary: 'Đăng xuất',
        description: 'Xoá cookie `cam_session`.',
        security: [],
        responses: {
          200: {
            description: 'Đã đăng xuất',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Ok' } } },
          },
        },
      },
    },
    '/api/me': {
      get: {
        tags: ['Đăng nhập'],
        summary: 'Người dùng hiện tại',
        responses: {
          200: {
            description: 'Thông tin phiên đăng nhập',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
          },
          401: errorResponse('Chưa đăng nhập'),
        },
      },
    },
    '/api/cameras': {
      get: {
        tags: ['Camera'],
        summary: 'Danh sách camera',
        description:
          'Đọc `dbo.SWSCamera` (cache 30 giây). Không trả về tài khoản/mật khẩu camera. ' +
          'Với `refresh=1`: đọc lại database ngay và áp dụng cho các luồng đang phát ' +
          '(đổi IP/tài khoản → kết nối lại; bị xoá/tắt → dừng luồng).',
        parameters: [
          {
            name: 'refresh',
            in: 'query',
            description: '`1` = bỏ qua cache, đọc lại database',
            schema: { type: 'string', enum: ['1'] },
          },
        ],
        responses: {
          200: {
            description: 'Danh sách camera',
            content: {
              'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Camera' } } },
            },
          },
          401: errorResponse('Chưa đăng nhập'),
          500: errorResponse('Không đọc được database'),
        },
      },
    },
    ...setupPaths(),
    '/api/cameras/{id}/snapshot.jpg': {
      get: {
        tags: ['Camera'],
        summary: 'Ảnh chụp nhanh',
        description:
          'Ảnh JPEG 640px. Lấy khung hình mới nhất nếu camera đang được xem, ' +
          'nếu không thì chụp từ camera (cache 30 giây, có thể mất vài giây).',
        parameters: [
          { name: 'id', in: 'path', required: true, description: '`id` của camera (IdRow)', schema: { type: 'string' }, example: '7' },
          {
            name: 'fresh',
            in: 'query',
            description: '`1` = bỏ qua cache, chụp ảnh mới',
            schema: { type: 'string', enum: ['1'] },
          },
        ],
        responses: {
          200: { description: 'Ảnh JPEG', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } },
          401: errorResponse('Chưa đăng nhập'),
          404: { description: 'Không tìm thấy camera', content: { 'text/plain': { schema: { type: 'string' } } } },
          502: {
            description: 'Không kết nối được camera',
            content: { 'text/plain': { schema: { type: 'string' } } },
          },
        },
      },
    },
  },
  components: {
    parameters: {
      CameraId: {
        name: 'id',
        in: 'path',
        required: true,
        description: '`id` của camera (IdRow)',
        schema: { type: 'string' },
        example: '7',
      },
    },
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Token lấy từ kết quả POST /api/login (tự điền khi đăng nhập trong trang này)',
      },
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'cam_session',
        description: 'Cookie được đặt tự động sau khi gọi POST /api/login',
      },
    },
    schemas: {
      Ok: { type: 'object', properties: { ok: { type: 'boolean', example: true } } },
      LoginResult: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: true },
          username: { type: 'string', example: 'Admin' },
          token: { type: 'string', description: 'Dùng cho header Authorization: Bearer <token>' },
          expiresIn: { type: 'integer', description: 'Số giây token còn hiệu lực', example: 43200 },
        },
      },
      Error: { type: 'object', properties: { error: { type: 'string', example: 'Chưa đăng nhập' } } },
      User: {
        type: 'object',
        properties: {
          username: { type: 'string', example: 'Vo.Son' },
          group: { type: 'string', example: 'GROUPSCALE' },
          canSetup: { type: 'boolean', description: 'Được vào trang cài đặt camera', example: false },
        },
      },
      CameraInput: {
        type: 'object',
        required: ['name', 'ip', 'camType', 'viewType'],
        properties: {
          name: { type: 'string', maxLength: 50, description: 'CAMLocation', example: 'LPN_Front_In' },
          description: { type: 'string', maxLength: 250, example: 'Camera nhận dạng biển số cân vào trước' },
          ip: { type: 'string', maxLength: 50, example: '172.16.23.60' },
          port: { type: 'integer', default: 554 },
          username: { type: 'string', maxLength: 50, example: 'admin' },
          password: { type: 'string', format: 'password', maxLength: 50, description: 'Khi sửa: rỗng = giữ nguyên' },
          camType: { type: 'integer', enum: Object.keys(config.labels.camType).map(Number), example: 1 },
          viewType: { type: 'integer', enum: Object.keys(config.labels.viewType).map(Number), example: 1 },
          active: { type: 'boolean', default: true, description: 'Status = 1' },
        },
      },
      SetupCamera: {
        allOf: [
          { $ref: '#/components/schemas/Camera' },
          {
            type: 'object',
            properties: {
              port: { type: 'integer', example: 554 },
              username: { type: 'string', example: 'admin' },
              hasPassword: { type: 'boolean', example: true },
              addWho: { type: 'string' },
              addDate: { type: 'string', format: 'date-time' },
              editWho: { type: 'string' },
              editDate: { type: 'string', format: 'date-time' },
            },
          },
        ],
      },
      SetupOptions: {
        type: 'object',
        properties: {
          camTypes: { type: 'array', items: { $ref: '#/components/schemas/Option' } },
          viewTypes: { type: 'array', items: { $ref: '#/components/schemas/Option' } },
          rtsp: { type: 'object', properties: { main: { type: 'string' }, sub: { type: 'string' } } },
        },
      },
      Option: { type: 'object', properties: { value: { type: 'integer' }, label: { type: 'string' } } },
      TestResult: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          ms: { type: 'integer', description: 'Thời gian (ms) khi thành công' },
          image: { type: 'string', description: 'Ảnh JPEG dạng data URL khi thành công' },
          error: { type: 'string', example: 'Sai tài khoản hoặc mật khẩu camera' },
        },
      },
      ValidationError: {
        type: 'object',
        properties: {
          error: { type: 'string', example: 'Dữ liệu chưa hợp lệ' },
          fields: {
            type: 'object',
            additionalProperties: { type: 'string' },
            example: { ip: 'Địa chỉ IP không hợp lệ' },
          },
        },
      },
      Camera: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'SWSCamera.IdRow', example: '7' },
          code: { type: 'integer', description: 'SWSCamera.Id', example: 6 },
          name: { type: 'string', description: 'SWSCamera.CAMLocation', example: 'OV_Out' },
          description: { type: 'string', example: 'Camera toàn cảnh ra' },
          ip: { type: 'string', example: '172.16.23.50' },
          camType: { type: 'integer', example: 3 },
          camTypeName: { type: 'string', example: 'Toàn cảnh' },
          viewType: { type: 'integer', example: 2 },
          viewTypeName: { type: 'string', example: 'Cổng ra' },
          active: { type: 'boolean', description: 'Status = 1', example: true },
        },
      },
    },
  },
};
