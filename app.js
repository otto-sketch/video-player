const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const COS = require('cos-nodejs-sdk-v5');

const app = express();
const PORT = process.env.PORT || 9000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const cos = new COS({
  SecretId: process.env.COS_SECRET_ID,
  SecretKey: process.env.COS_SECRET_KEY
});

const COS_BUCKET = 'video-bucket-wzh-1388319070';
const COS_REGION = 'ap-beijing';

const storage = multer.memoryStorage();

const upload = multer({
  storage: storage,
  fileFilter: function (req, file, cb) {
    if (file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('只允许上传视频文件'), false);
    }
  },
  limits: {
    fileSize: 50 * 1024 * 1024
  }
});

let videos = [];

async function uploadToCOS(fileBuffer, filename) {
  return new Promise((resolve, reject) => {
    cos.putObject({
      Bucket: COS_BUCKET,
      Region: COS_REGION,
      Key: `videos/${filename}`,
      Body: fileBuffer,
      ContentLength: fileBuffer.length
    }, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

async function deleteFromCOS(filename) {
  return new Promise((resolve, reject) => {
    cos.deleteObject({
      Bucket: COS_BUCKET,
      Region: COS_REGION,
      Key: `videos/${filename}`
    }, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

function getCOSUrl(filename) {
  return `https://${COS_BUCKET}.cos.${COS_REGION}.myqcloud.com/videos/${filename}`;
}

app.get('/api/videos', (req, res) => {
  res.json({
    success: true,
    count: videos.length,
    videos: videos
  });
});

app.post('/api/upload', upload.single('video'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: '没有选择文件'
      });
    }

    const fileExtension = path.extname(req.file.originalname);
    const uniqueFilename = uuidv4() + fileExtension;

    await uploadToCOS(req.file.buffer, uniqueFilename);

    const newVideo = {
      id: uuidv4(),
      filename: uniqueFilename,
      originalName: req.file.originalname,
      title: req.body.title || req.file.originalname.replace(/\.[^/.]+$/, ""),
      size: req.file.size,
      mimeType: req.file.mimetype,
      uploadDate: new Date().toISOString(),
      url: getCOSUrl(uniqueFilename)
    };

    videos.push(newVideo);

    console.log('视频上传成功:', newVideo.originalName);

    res.json({
      success: true,
      message: '视频上传成功',
      video: newVideo
    });

  } catch (error) {
    console.error('上传错误:', error);
    res.status(500).json({
      success: false,
      message: '上传失败: ' + error.message
    });
  }
});

app.delete('/api/videos/:id', async (req, res) => {
  const videoId = req.params.id;
  const videoIndex = videos.findIndex(v => v.id === videoId);

  if (videoIndex === -1) {
    return res.status(404).json({
      success: false,
      message: '视频未找到'
    });
  }

  const video = videos[videoIndex];

  try {
    await deleteFromCOS(video.filename);
    console.log('从COS删除文件:', video.filename);
  } catch (error) {
    console.error('删除COS文件错误:', error);
  }

  videos.splice(videoIndex, 1);

  res.json({
    success: true,
    message: '视频删除成功'
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    service: '腾讯云视频服务器(COS)',
    version: '1.0.0',
    bucket: COS_BUCKET
  });
});

app.get('/', (req, res) => {
  res.json({
    message: '视频服务器 API 正在运行（使用COS持久化存储）',
    bucket: COS_BUCKET,
    endpoints: {
      'GET /api/health': '健康检查',
      'GET /api/videos': '获取视频列表',
      'POST /api/upload': '上传视频',
      'DELETE /api/videos/:id': '删除视频'
    }
  });
});

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: '文件太大，请选择小于50MB的文件'
      });
    }
  }
  
  console.error('服务器错误:', error);
  res.status(500).json({
    success: false,
    message: '服务器内部错误'
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('腾讯云视频服务器启动成功（COS持久化）');
  console.log('存储桶:', COS_BUCKET);
  console.log('运行端口:', PORT);
});

module.exports = app;