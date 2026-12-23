/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@church-connect/ui', '@church-connect/api-client', '@church-connect/design-system'],
};

module.exports = nextConfig;
