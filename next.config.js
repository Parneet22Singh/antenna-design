const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['127.0.0.1','192.168.187.1', '192.168.187.1:3000','192.168.1.9','192.168.1.9:3000'],
  turbopack: {
    root: path.resolve(__dirname),
  },
};

module.exports = nextConfig;
