// /api/setup/* — cài đặt camera (thêm/sửa/xoá dbo.SWSCamera, kiểm tra kết nối)
const express = require('express');
const config = require('../config');
const cameraService = require('../services/camera.service');
const streamService = require('../services/stream.service');
const { validateCamera } = require('../validators/camera.validator');
const { requireSetupRole } = require('../middlewares/role.middleware');

const router = express.Router();
router.use(requireSetupRole);

const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value: Number(value), label }));

function parseIdRow(req, res) {
  const id = req.params.id;
  if (!/^\d+$/.test(id)) {
    res.status(400).json({ error: 'id không hợp lệ' });
    return null;
  }
  return id;
}

function handleDbError(res, err) {
  console.error('Lỗi database (cài đặt camera):', err.message);
  res.status(500).json({ error: 'Lỗi database: ' + err.message });
}

router.get('/options', (req, res) => {
  res.json({
    camTypes: toOptions(config.labels.camType),
    viewTypes: toOptions(config.labels.viewType),
    rtsp: config.rtsp,
  });
});

router.get('/cameras', async (req, res) => {
  try {
    res.json(await cameraService.listForSetup());
  } catch (err) {
    handleDbError(res, err);
  }
});

router.post('/cameras', async (req, res) => {
  const { value, errors } = validateCamera(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Dữ liệu chưa hợp lệ', fields: errors });
  try {
    const owner = await cameraService.findIpOwner(value.IpAddress);
    if (owner) return res.status(409).json({ error: `IP này đã dùng cho camera "${owner}"`, fields: { ip: 'IP đã tồn tại' } });
    const cam = await cameraService.createCamera(value, req.user.username);
    console.log(`Thêm camera ${cam.name} (${cam.ip}) bởi ${req.user.username}`);
    res.status(201).json(cam);
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/cameras/:id', async (req, res) => {
  const id = parseIdRow(req, res);
  if (!id) return;
  const { value, errors } = validateCamera(req.body, { partialPassword: true });
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Dữ liệu chưa hợp lệ', fields: errors });
  try {
    const owner = await cameraService.findIpOwner(value.IpAddress, id);
    if (owner) return res.status(409).json({ error: `IP này đã dùng cho camera "${owner}"`, fields: { ip: 'IP đã tồn tại' } });
    const cam = await cameraService.updateCamera(id, value, req.user.username);
    if (!cam) return res.status(404).json({ error: 'Không tìm thấy camera' });
    console.log(`Sửa camera ${cam.name} (${cam.ip}) bởi ${req.user.username}`);
    res.json(cam);
  } catch (err) {
    handleDbError(res, err);
  }
});

router.delete('/cameras/:id', async (req, res) => {
  const id = parseIdRow(req, res);
  if (!id) return;
  try {
    const cam = await cameraService.getForSetup(id);
    if (!cam || !(await cameraService.deleteCamera(id))) return res.status(404).json({ error: 'Không tìm thấy camera' });
    console.log(`Xoá camera ${cam.name} (${cam.ip}, Id ${cam.code}) bởi ${req.user.username}`);
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err);
  }
});

// Kiểm tra kết nối với thông tin đang nhập trên form (chưa cần lưu).
// Có id + bỏ trống mật khẩu: dùng mật khẩu đang lưu của camera đó.
router.post('/cameras/test', async (req, res) => {
  const body = req.body || {};
  const { value, errors } = validateCamera(
    { ...body, name: body.name || 'test', camType: body.camType ?? 1, viewType: body.viewType ?? 1 },
    { partialPassword: true }
  );
  delete errors.name;
  delete errors.camType;
  delete errors.viewType;
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Dữ liệu chưa hợp lệ', fields: errors });
  try {
    if (!value.Password && body.id) {
      const saved = await cameraService.getRaw(body.id);
      if (saved) value.Password = saved.Password || '';
    }
    res.json(await streamService.testConnection(value));
  } catch (err) {
    handleDbError(res, err);
  }
});

// Kiểm tra kết nối camera đã lưu
router.post('/cameras/:id/test', async (req, res) => {
  const id = parseIdRow(req, res);
  if (!id) return;
  try {
    const cam = await cameraService.getRaw(id);
    if (!cam) return res.status(404).json({ error: 'Không tìm thấy camera' });
    res.json(await streamService.testConnection(cam));
  } catch (err) {
    handleDbError(res, err);
  }
});

module.exports = router;
