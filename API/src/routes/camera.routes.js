// /api/cameras, /api/cameras/:id/snapshot.jpg
const express = require('express');
const cameraService = require('../services/camera.service');
const streamService = require('../services/stream.service');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const list = await cameraService.loadCameras(req.query.refresh === '1');
    res.json(list.map(cameraService.toPublic));
  } catch (err) {
    console.error('Lỗi đọc database:', err.message);
    res.status(500).json({ error: 'Không đọc được danh sách camera: ' + err.message });
  }
});

router.get('/:id/snapshot.jpg', async (req, res) => {
  try {
    const img = await streamService.getSnapshot(req.params.id, req.query.fresh === '1');
    if (!img) return res.status(404).send('Không tìm thấy camera');
    res.type('jpeg').set('Cache-Control', 'no-store').send(img);
  } catch (err) {
    res.status(502).send(err.message);
  }
});

module.exports = router;
