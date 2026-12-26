import { ERROR_PAGE } from '../services/statusPage.js';
import { HttpError } from '../utils.js';

export function notFound(req, res, next) {
  next(new HttpError(404, '接口不存在'));
}

export function errorHandler(error, req, res, next) { // eslint-disable-line no-unused-vars
  // 上传中间件（multer）的限制类错误是客户端问题：文件过大、文件过多、字段名不对，应返回 400 与明确提示，而不是 500
  const uploadMessages = {
    LIMIT_FILE_SIZE: '文件大小超过限制，请压缩后重新上传',
    LIMIT_FILE_COUNT: '一次只能上传一个文件',
    LIMIT_UNEXPECTED_FILE: '上传字段不正确，请刷新页面后重试',
    LIMIT_PART_COUNT: '表单字段过多',
  };
  if (error?.name === 'MulterError' && uploadMessages[error.code]) {
    error = new HttpError(400, uploadMessages[error.code]);
  }
  const status = error.status || (error.code === 'ER_DUP_ENTRY' ? 409 : 500);
  // 交给请求日志中间件在 finish 阶段记录堆栈，避免同一请求写两条日志
  res.locals.logError = error;
  if (status >= 500) console.error(`[${req.method} ${req.originalUrl}]`, error);
  // 用户直接打开的页面出错时返回友好的 HTML 提示页，而不是把 JSON 错误体直接甩给访客
  const isPageVisit = (req.method === 'GET' || req.method === 'HEAD')
    && !req.path.startsWith('/api/') && !req.path.startsWith('/uploads');
  if (isPageVisit && status >= 500) {
    return res.status(status).type('html').set('Cache-Control', 'no-store').send(ERROR_PAGE());
  }
  res.status(status).json({
    message: status >= 500 ? '服务器处理失败，请稍后重试' : error.message,
    details: error.details,
  });
}
