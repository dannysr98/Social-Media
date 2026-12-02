/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server build, used by the Dockerfile for Google Cloud Run.
  output: "standalone",
};
export default nextConfig;
