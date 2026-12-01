const https = require('https');

const sendEmail = ({ to, subject, text, html }) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    const error = new Error('Administrator email verification is not configured.');
    error.code = 'EMAIL_PROVIDER_NOT_CONFIGURED';
    return Promise.reject(error);
  }

  const payload = JSON.stringify({
    from,
    to: [to],
    subject,
    text,
    ...(html ? { html } : {}),
  });

  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        hostname: 'api.resend.com',
        path: '/emails',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: 10000,
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            const error = new Error('Email provider rejected the verification message.');
            error.code = 'EMAIL_DELIVERY_FAILED';
            return reject(error);
          }
          try {
            resolve(body ? JSON.parse(body) : {});
          } catch {
            resolve({});
          }
        });
      }
    );

    request.on('timeout', () => request.destroy(new Error('Email provider request timed out.')));
    request.on('error', (error) => reject(error));
    request.end(payload);
  });
};

module.exports = { sendEmail };
