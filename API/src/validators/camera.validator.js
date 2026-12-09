// Kiểm tra dữ liệu camera gửi lên từ trang cài đặt
const config = require('../config');

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const HOSTNAME = /^(?=.{1,50}$)[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/;

function str(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

// Trả về { value, errors }. value dùng tên cột của dbo.SWSCamera.
// requirePassword=false: để trống mật khẩu nghĩa là giữ nguyên mật khẩu cũ.
function validateCamera(body = {}, { partialPassword = false } = {}) {
  const errors = {};
  const name = str(body.name);
  const description = str(body.description);
  const ip = str(body.ip);
  const username = str(body.username);
  const password = body.password === undefined || body.password === null ? '' : String(body.password);
  const port = body.port === undefined || body.port === '' ? 554 : Number(body.port);
  const camType = Number(body.camType);
  const viewType = Number(body.viewType);

  if (!name) errors.name = 'Nhập tên camera';
  else if (name.length > 50) errors.name = 'Tối đa 50 ký tự';
  if (description.length > 250) errors.description = 'Tối đa 250 ký tự';
  if (!ip) errors.ip = 'Nhập địa chỉ IP';
  else if (!IPV4.test(ip) && !(/[a-z]/i.test(ip) && HOSTNAME.test(ip))) errors.ip = 'Địa chỉ IP không hợp lệ';
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.port = 'Cổng từ 1 đến 65535';
  if (username.length > 50) errors.username = 'Tối đa 50 ký tự';
  if (password.length > 50) errors.password = 'Tối đa 50 ký tự';
  if (!partialPassword && username && !password) errors.password = 'Nhập mật khẩu camera';
  if (!(camType in config.labels.camType)) errors.camType = 'Chọn loại camera';
  if (!(viewType in config.labels.viewType)) errors.viewType = 'Chọn vị trí';

  return {
    errors,
    value: {
      CAMLocation: name,
      Description: description,
      IpAddress: ip,
      Port: port,
      Username: username,
      Password: password, // '' = không đổi (khi sửa)
      CAMType: camType,
      ViewType: viewType,
      Status: body.active === false || body.active === 0 || body.active === '0' ? 0 : 1,
    },
  };
}

module.exports = { validateCamera };
